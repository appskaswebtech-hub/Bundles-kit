import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { useLoaderData, useActionData, useNavigate, useSubmit } from "@remix-run/react";
import { useEffect, useState } from "react";
import {
  Page,
  Layout,
  Text,
  Card,
  BlockStack,
  Box,
  InlineStack,
  InlineGrid,
  Button,
  Badge,
  Banner,
  EmptyState,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { syncBundleConfigToDiscount } from "../utils/syncDiscount.server";
import { canAddBundle } from "../utils/planUtils";
import { Prisma } from "@prisma/client";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const access = await canAddBundle(session.shop);
  return json({ access });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const bundleType = formData.get("bundleType") as string;

  const access = await canAddBundle(shop);
  if (!access.canAdd) {
    return json(
      {
        error: `You've reached the ${access.planLabel} plan limit of ${access.limit} bundle${access.limit === 1 ? "" : "s"}. Upgrade your plan to create more bundles.`,
      },
      { status: 403 },
    );
  }

  if (bundleType === "STANDALONE_BUNDLE") {
    const bundle = await db.bundle.create({
      data: {
        shop,
        name: "Standalone bundle",
        title: "Build your own bundle",
        bundleType,
        status: "ACTIVE",
        showWidget: false,
        standaloneBundleProduct: {
          create: { shop },
        },
      },
    });

    return redirect(`/app/bundles/standalone/${bundle.id}`);
  }

  if (bundleType === "CLASSIC_BUNDLE") {
    const bundle = await db.bundle.create({
      data: {
        shop,
        name: "Classic bundle",
        title: "Get a discount!",
        bundleType,
        status: "ACTIVE",
        showWidget: true,
        classicBundleSettings: {
          create: { shop },
        },
      },
    });

    return redirect(`/app/bundles/classic/${bundle.id}`);
  }

  if (bundleType === "MIX_MATCH" || bundleType === "TIERED_MIX_MATCH") {
    const isTiered = bundleType === "TIERED_MIX_MATCH";
    const bundle = await db.bundle.create({
      data: {
        shop,
        name: isTiered ? "Tiered mix & match" : "Mix & match",
        title: isTiered ? "Pick more, save more!" : "Build your own bundle!",
        bundleType,
        status: "ACTIVE",
        showWidget: true,
        mixMatchSettings: {
          create: { shop, minItems: isTiered ? 1 : 3, discountValue: isTiered ? 0 : 10 },
        },
        ...(isTiered && {
          mixMatchTiers: {
            create: [
              { shop, quantity: 2, discountType: "PERCENTAGE", discountValue: 10, sortOrder: 0 },
              { shop, quantity: 3, discountType: "PERCENTAGE", discountValue: 15, sortOrder: 1 },
              { shop, quantity: 5, discountType: "PERCENTAGE", discountValue: 25, sortOrder: 2 },
            ],
          },
        }),
      },
    });

    return redirect(`/app/bundles/mixmatch/${bundle.id}`);
  }

  let bundleName = "";
  if (bundleType == 'VOLUME_DISCOUNT'){
    bundleName = "Volume discount";
  }
  else if(bundleType == 'QUANTITY_BREAKS'){
     bundleName = "Quantity breaks";
};

let quantityBreaksData: Prisma.QuantityBreakCreateWithoutBundleInput[] = [];

if (bundleName === "Quantity breaks") {
  quantityBreaksData = [
    {
      shop,
      type: "FIXED_QUANTITY",
      quantity: 1,
      discountType: "PERCENTAGE",
      discountValue: 0,
      savingsText: "",
      description: "Buy 1",
      sortOrder: 0,
    },
    {
      shop,
      type: "FIXED_QUANTITY",
      quantity: 2,
      discountType: "PERCENTAGE",
      discountValue: 10,
      savingsText: "Save {{discount_value}}{{discount_unit}}",
      description: "Buy {{quantity}} and get a discount!",
      sortOrder: 1,
    },
  ];
} else if (bundleName === "Volume discount") {
  quantityBreaksData = [
    {
      shop,
      type: "FIXED_QUANTITY",
      quantity: 2,
      discountType: "PERCENTAGE",
      discountValue: 10,
      savingsText: "Save {{discount_value}}{{discount_unit}}",
      description: "Buy {{quantity}} and get a discount!",
      sortOrder: 1,
    },
  ];
}
  const bundle = await db.bundle.create({
    data: {
      shop,
      name: bundleName,
      title: "BUY IN BULK AND GET A DISCOUNT!",
      bundleType,
      status: "ACTIVE",
      quantityBreaks: {
        create: quantityBreaksData,},
      discountCombination: {
        create: {
          shop,
          productDiscounts: true,
          orderDiscounts: true,
          shippingDiscounts: true,
        },
      },
      widgetSettings: {
        create: {
          shop,
          colors: JSON.stringify({
            primary: "#5C6AC4",
            secondary: "#47C1BF",
            accent: "#00848E",
          }),
        },
      },
    },
  });

  // ✅ Sync config to discount function after create
  await syncBundleConfigToDiscount(admin, shop);

if (bundleType === "VOLUME_DISCOUNT") {
  return redirect(`/app/volume/bundles/${bundle.id}`);
}

else if (bundleType === "QUANTITY_BREAKS") {
  return redirect(`/app/bundles/${bundle.id}`);
}

else {
  return redirect(`/app/bundles/${bundle.id}`);
}
};

const BUNDLE_TYPES = [
  // Classic Discount type
   {
    type: "CLASSIC_BUNDLE",
    label: "Classic bundle",
    badge: "Popular", 
    badgeTone: "info" as const,
    description: "Offer tiered discounts based on quantity purchased",
    preview: {
      title: "Buy in bulk and get a discount!",
      subtitle: "To more you buy, the more you save!",
      breaks: [
        { label: "Buy 2 and get a discount!", price: "$126.00", original: "$140.00", saving: "Save 10%!" },
        { label: "Buy 4 and get a discount!", price: "$70.00", original: "$140.00", saving: "Save 50%!" },
      ],
    },
  },
  {
    type: "QUANTITY_BREAKS",
    label: "Quantity breaks",
    badge: "NEW!",
    badgeTone: "info" as const,
    description: "Offer tiered discounts based on quantity purchased",
    preview: {
      title: "Buy in bulk and get a discount!",
      breaks: [
        { label: "Buy 1", price: "$10.00", original: null, saving: null },
        { label: "Buy 2 and get a discount!", price: "$18.00", original: "$20.00", saving: "Save 10%!" },
        { label: "Buy 3 and get a discount!", price: "$25.50", original: "$30.00", saving: "Save 15%!" },
      ],
    },
  },
// Volume discount type
 {
    type: "VOLUME_DISCOUNT",
    label: "Volume discount",
    badge: "",
    badgeTone: "info" as const,
    description: "Offer tiered discounts based on quantity purchased",
    preview: {
      title: "Buy in bulk and get a discount!",
      subtitle: "To more you buy, the more you save!",
      breaks: [
        { label: "Buy 2 and get a discount!", price: "$126.00", original: "$140.00", saving: "Save 10%!" },
        { label: "Buy 4 and get a discount!", price: "$70.00", original: "$140.00", saving: "Save 50%!" },
      ],
    },
  },

  // Standalone product bundle
  {
    type: "STANDALONE_BUNDLE",
    label: "Standalone product bundle",
    badge: "NEW!",
    badgeTone: "info" as const,
    description: "Combine multiple products into one bundle sold on its own page",
  },

  // Mix & match bundles
  {
    type: "MIX_MATCH",
    label: "Mix & match",
    badge: "NEW!",
    badgeTone: "info" as const,
    description: "Customers pick any N products from a list and get a discount",
  },
  {
    type: "TIERED_MIX_MATCH",
    label: "Tiered mix & match",
    badge: "NEW!",
    badgeTone: "info" as const,
    description: "The more products customers pick, the bigger the discount",
  },

];




export default function BundlesNew() {
  const navigate = useNavigate();
  const submit = useSubmit();
  const { access } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (actionData?.error) setSelected(null);
  }, [actionData]);

  const handleSelect = (bundleType: string) => {
    setSelected(bundleType);
    const formData = new FormData();
    formData.set("bundleType", bundleType);
    submit(formData, { method: "post" });
  };

  if (!access.canAdd) {
    return (
      <Page
        title="Select the bundle type which suits you best"
        backAction={{ content: "Back", onAction: () => navigate("/app/bundles") }}
      >
        <Card>
          <EmptyState
            heading={`You've reached your ${access.planLabel} plan limit`}
            action={{ content: "Upgrade plan", onAction: () => navigate("/app/billing") }}
            image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
          >
            <p>
              Your current plan allows {access.limit} bundle
              {access.limit === 1 ? "" : "s"}, and you already have{" "}
              {access.current}. Upgrade to create more bundles.
            </p>
          </EmptyState>
        </Card>
      </Page>
    );
  }

  return (
    <Page
      title="Select the bundle type which suits you best"
      backAction={{ content: "Back", onAction: () => navigate("/app/bundles") }}
    >
      {actionData?.error && (
        <Box paddingBlockEnd="400">
          <Banner tone="warning" title={actionData.error} />
        </Box>
      )}
      <InlineGrid columns={3} gap="400">
        {BUNDLE_TYPES.map((bt) => (
          <Card key={bt.type}>
            <BlockStack gap="400">
              <InlineStack align="center" gap="200">
                <Text as="h2" variant="headingLg" alignment="center">
                  {bt.label}
                </Text>
                {bt.badge && <Badge tone={bt.badgeTone}>{bt.badge}</Badge>}
              </InlineStack>

              <Box
                padding="400"
                borderWidth="025"
                borderColor="border"
                borderRadius="200"
                background="bg-surface-secondary"
              >
                {bt.type === "MIX_MATCH" || bt.type === "TIERED_MIX_MATCH" ? (
                  <img
                    src={bt.type === "MIX_MATCH" ? "/img/mixmatch.png" : "/img/Teir and mixmatch.png"}
                    alt={`${bt.label} preview`}
                    style={{ width: "100%", display: "block", borderRadius: "8px" }}
                  />
                ) : bt.type === "STANDALONE_BUNDLE" ? (
                  // <Box padding="800">
                  //   <Text as="p" alignment="center" tone="subdued">
                  //     Pick products, set a bundle price, sell it on its own page.
                  //   </Text>
                  // </Box>
                   <img
                     src={
                           "/img/Standalone bundle.png"
                        }
                    alt={`${bt.label} preview`}
                    style={{ width: "100%", display: "block", borderRadius: "8px" }}
                  />
                ) : (
                  <img
                     src={
                          bt.type === "QUANTITY_BREAKS"
                            ? "/img/Quantity break.png"
                            : bt.type === "CLASSIC_BUNDLE"
                            ? "/img/Classic bundle.png"
                            : "/img/Volume discount.png"
                        }
                    alt={`${bt.label} preview`}
                    style={{ width: "100%", display: "block", borderRadius: "8px" }}
                  />
                )}
              </Box>

              <Button
                variant="primary"
                size="large"
                fullWidth
                loading={selected === bt.type}
                onClick={() => handleSelect(bt.type)}
              >
                Select
              </Button>
            </BlockStack>
          </Card>
        ))}
      </InlineGrid>  
    </Page>
  );
}
