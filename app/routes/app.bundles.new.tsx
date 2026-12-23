import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import { useState } from "react";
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
  EmptyState,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { canAddBundle } from "../utils/planUtils";
import { getNewBundlePath } from "../utils/bundleRoutes";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const access = await canAddBundle(session.shop);
  return json({ access });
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
  const { access } = useLoaderData<typeof loader>();
  const [selected, setSelected] = useState<string | null>(null);

  const handleSelect = (bundleType: string) => {
    setSelected(bundleType);
    // Nothing is created here — the bundle is created when it is first saved.
    navigate(getNewBundlePath(bundleType));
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
