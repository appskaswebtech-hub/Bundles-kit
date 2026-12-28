import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useActionData, useLoaderData, useNavigation, useSubmit } from "@remix-run/react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { Badge, Banner, BlockStack, Button, Checkbox, Layout, Page, Text } from "@shopify/polaris";
import { useEffect, useState } from "react";
import { ClassicBundleWidgetPreview } from "../components/ClassicBundleWidgetPreview";
import { MixMatchWidgetPreview } from "../components/MixMatchWidgetPreview";
import { ColorField, settingsCss, SettingsSection } from "../components/WidgetSettingsUI";
import { authenticate } from "../shopify.server";
import { cleanColor, COLOR_MESSAGE, isColor } from "../utils/color";
import { getShopPlanFromDB } from "../utils/planUtils";
import { getShopCurrency } from "../utils/shopCurrency.server";
import { useThemeWidget } from "../utils/themeWidget";
import {
  COLOR_PAGES,
  DEFAULT_WIDGET_COLORS,
  WIDGET_COLOR_FIELDS,
  WIDGET_COLOR_LABELS,
  type WidgetColors,
} from "../utils/widgetColors";
import { getWidgetColors, saveWidgetColors, showsBranding } from "../utils/widgetColors.server";

// Colors and branding of the Classic, Mix & match and Tiered store widgets.

const isAdvancedPlan = async (shop: string) => (await getShopPlanFromDB(shop)).key === "advanced";

const findPage = (type: string | undefined) =>
  type && Object.hasOwn(COLOR_PAGES, type) ? COLOR_PAGES[type] : null;

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const page = findPage(params.type);
  if (!page) throw new Response("Not found", { status: 404 });

  return json({
    type: params.type as string,
    colors: (await getWidgetColors(session.shop, page.bundleType)) ?? DEFAULT_WIDGET_COLORS,
    // Below Advanced the store always shows the branding.
    brandingRemoved: !(await showsBranding(session.shop, page.bundleType)),
    isAdvanced: await isAdvancedPlan(session.shop),
    shop: session.shop,
    shopCurrency: await getShopCurrency(admin, session.shop),
  });
};

export const action = async ({ params, request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const page = findPage(params.type);
  if (!page) throw new Response("Not found", { status: 404 });

  const formData = await request.formData();
  const colors = { ...DEFAULT_WIDGET_COLORS };
  for (const field of WIDGET_COLOR_FIELDS) {
    colors[field] = cleanColor(formData.get(field));
    if (!isColor(colors[field])) return json({ success: false, error: COLOR_MESSAGE }, { status: 400 });
  }

  try {
    const brandingRemoved = (await isAdvancedPlan(session.shop))
      ? formData.get("brandingRemoved") === "true"
      : undefined;
    await saveWidgetColors(session.shop, page.widgetType, colors, brandingRemoved);
  } catch (err) {
    console.error("[Colors] Save failed:", err);
    return json({ success: false, error: "Could not save. Please try again." }, { status: 500 });
  }
  return json({ success: true, error: null });
};

const SAMPLE_ITEMS = [
  { productId: "1", title: "First product", image: null, price: 40, quantity: 1 },
  { productId: "2", title: "Second product", image: null, price: 60, quantity: 1 },
  { productId: "3", title: "Third product", image: null, price: 50, quantity: 1 },
];

export default function WidgetColorSettings() {
  const { type } = useLoaderData<typeof loader>();
  // Its own state for each bundle type.
  return <ColorSettings key={type} />;
}

function ColorSettings() {
  const { type, colors: saved, isAdvanced, shop, shopCurrency, ...data } = useLoaderData<typeof loader>();
  const page = COLOR_PAGES[type];
  const themeWidget = useThemeWidget(page.bundleType);
  const actionData = useActionData<typeof action>();
  const submit = useSubmit();
  const isSaving = useNavigation().state === "submitting";
  const shopify = useAppBridge();
  const [colors, setColors] = useState<WidgetColors>(saved);
  const [brandingRemoved, setBrandingRemoved] = useState(data.brandingRemoved);

  useEffect(() => {
    if (!actionData) return;
    if (actionData.success) shopify.toast.show("Settings saved successfully!");
    else if (actionData.error) shopify.toast.show(actionData.error, { isError: true });
  }, [actionData, shopify]);

  const handleSave = () => {
    if (!WIDGET_COLOR_FIELDS.every((field) => isColor(colors[field]))) {
      document
        .querySelector(".qb-colors [aria-invalid=true]")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    submit({ ...colors, brandingRemoved: String(brandingRemoved) }, { method: "post" });
  };

  // While a code is being typed, the preview keeps that color's default.
  const previewColors = { ...colors };
  for (const field of WIDGET_COLOR_FIELDS) {
    previewColors[field] = isColor(colors[field]) ? cleanColor(colors[field]) : DEFAULT_WIDGET_COLORS[field];
  }

  const handleReset = () => {
    setColors(DEFAULT_WIDGET_COLORS);
    setBrandingRemoved(false);
  };

  return (
    <Page
      title={page.title}
      backAction={{ content: "Settings", url: "/app/settings" }}
      primaryAction={{ content: "Save settings", loading: isSaving, onAction: handleSave }}
      secondaryActions={[{ content: "Reset to defaults", onAction: handleReset }]}
    >
      <style dangerouslySetInnerHTML={{ __html: settingsCss }} />
      <div className="qb">
        <Layout>
          <Layout.Section>
            <BlockStack gap="500">
              <SettingsSection icon="palette" title="Widget Colors">
                <Text variant="bodySm" as="p" tone="subdued">
                  Customize colors to match your store theme. Changes apply to all {page.name} widgets.
                </Text>
                <div className="qb-colors">
                  {WIDGET_COLOR_FIELDS.map((field) => (
                    <ColorField
                      key={field}
                      label={WIDGET_COLOR_LABELS[field]}
                      value={colors[field]}
                      onChange={(value) => setColors((prev) => ({ ...prev, [field]: value }))}
                    />
                  ))}
                </div>
              </SettingsSection>

              <SettingsSection
                icon="shield"
                title="Branding"
                aside={
                  <Badge tone={isAdvanced ? "success" : "warning"}>
                    {isAdvanced ? "Advanced" : "Advanced plan"}
                  </Badge>
                }
              >
                {!isAdvanced && (
                  <Banner tone="warning">
                    <Text as="p" variant="bodyMd">
                      Remove &quot;Powered by Bundle kit &amp; Quantity Breaks&quot; branding by upgrading to Advanced or
                      emailing <strong>apps.kaswebtech@gmail.com</strong>.
                    </Text>
                  </Banner>
                )}
                <div className="qb-locked-soft" style={{ opacity: isAdvanced ? 1 : 0.5 }}>
                  <Checkbox
                    label="Remove 'Powered by Bundle kit & Quantity Breaks' branding"
                    helpText="Hide the BundleKit branding text from your widget."
                    checked={brandingRemoved}
                    disabled={!isAdvanced}
                    onChange={setBrandingRemoved}
                  />
                </div>
                {!isAdvanced && (
                  <Button url="/app/billing" variant="primary" tone="success" fullWidth>
                    Upgrade to Remove Branding
                  </Button>
                )}
              </SettingsSection>

              <SettingsSection icon="code" title="Show it in your store">
                <Text variant="bodyMd" as="p">
                  Opens your theme editor with the widget already added. Move it where you want it
                  on the product page and press Save.
                </Text>
                <Button
                  url={themeWidget?.url ?? `https://${shop}/admin/themes/current/editor?template=product`}
                  target="_blank"
                  variant="primary"
                >
                  Open Theme Editor →
                </Button>
              </SettingsSection>
            </BlockStack>
          </Layout.Section>

          <Layout.Section variant="oneThird">
            <div className="qb-preview">
              <SettingsSection icon="eye" title="Live Preview">
                <div className="qb-preview-box">
                  {page.bundleType === "CLASSIC_BUNDLE" ? (
                    <ClassicBundleWidgetPreview
                      title="Get a discount!"
                      description=""
                      items={SAMPLE_ITEMS.slice(0, 2)}
                      discountType="PERCENTAGE"
                      discountValue={20}
                      ctaButtonText="Add to cart"
                      textUnderCta="Discounts will be applied at checkout."
                      currency={shopCurrency}
                      colors={previewColors}
                      showBranding={!brandingRemoved}
                    />
                  ) : (
                    <MixMatchWidgetPreview
                      bundleType={page.bundleType}
                      title="Mix & match and save!"
                      description=""
                      items={SAMPLE_ITEMS}
                      minItems={2}
                      maxItems={null}
                      discountType="PERCENTAGE"
                      discountValue={10}
                      tiers={[
                        { quantity: 2, discountType: "PERCENTAGE", discountValue: 10 },
                        { quantity: 3, discountType: "PERCENTAGE", discountValue: 15 },
                      ]}
                      progressText="Add {{remaining}} more to get the discount"
                      completeText="Discount unlocked!"
                      totalPriceTemplate=""
                      ctaButtonText="Add bundle to cart"
                      textUnderCta="Discounts will be applied at checkout."
                      currency={shopCurrency}
                      colors={previewColors}
                      showBranding={!brandingRemoved}
                      complete
                    />
                  )}
                </div>
              </SettingsSection>
            </div>
          </Layout.Section>
        </Layout>
      </div>
    </Page>
  );
}
