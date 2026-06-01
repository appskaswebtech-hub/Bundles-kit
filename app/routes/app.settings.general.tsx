//v1

import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useActionData } from "@remix-run/react";
import { authenticate } from "../shopify.server";
import { useState } from "react";
import {
  Page, Layout, Card, BlockStack, Text, Button,
  Banner, Badge, Divider, InlineStack, Box,
} from "@shopify/polaris";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  // Build the app embed URL with the extension handle
  const appEmbedUrl = `https://${shop}/admin/themes/current/editor?context=apps`;
  return json({ shop, appEmbedUrl });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  await authenticate.admin(request);
  return json({ success: true, message: "Settings saved." });
};

export default function GeneralSettings() {
  const { shop, appEmbedUrl } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const [brandingRemoved, setBrandingRemoved] = useState(false);

  const handleOpenThemeEditor = () => {
    // Open in top frame to avoid iframe restrictions
    if (window.top) {
      window.top.location.href = appEmbedUrl;
    } else {
      window.open(appEmbedUrl, "_blank");
    }
  };

  return (
    <Page
      title="General Settings"
      subtitle="Manage branding and app embed settings"
      backAction={{ content: "Settings", url: "/app/settings" }}
    >
      <Layout>
        {(actionData as any)?.success && (
          <Layout.Section>
            <Banner tone="success"><p>{(actionData as any).message}</p></Banner>
          </Layout.Section>
        )}

        {/* App Embed */}
        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <BlockStack gap="100">
                  <Text as="h2" variant="headingMd">App Embed</Text>
                  <Text as="p" tone="subdued">
                    Enable the Bundle Kit app embed in your theme to display bundles on your storefront.
                  </Text>
                </BlockStack>
                <Badge tone="info">Required</Badge>
              </InlineStack>
              <Divider />
              <BlockStack gap="300">
                <Text as="p" variant="bodySm">
                  The app embed must be activated in your theme editor for Bundle Kit to work.
                  Click below to open your theme editor — then toggle Bundle Kit on and save.
                </Text>
                <div style={{
                  background: "#F9FAFB", border: "1px solid #E5E7EB",
                  borderRadius: 8, padding: "16px 20px",
                  display: "flex", alignItems: "center",
                  justifyContent: "space-between", gap: 12, flexWrap: "wrap",
                }}>
                  <BlockStack gap="100">
                    <Text as="p" variant="bodyMd" fontWeight="semibold">Theme Editor</Text>
                    <Text as="p" variant="bodySm" tone="subdued">
                      Opens your current theme's app embed settings
                    </Text>
                  </BlockStack>
                  <Button variant="primary" onClick={handleOpenThemeEditor}>
                    Open Theme Editor →
                  </Button>
                </div>
                <Text as="p" variant="bodySm" tone="subdued">
                  Your store: <strong>{shop}</strong>
                </Text>
              </BlockStack>
              <Divider />
              <BlockStack gap="200">
                <Text as="h3" variant="headingSm" fontWeight="semibold">How to enable:</Text>
                {[
                  'Click "Open Theme Editor →" above',
                  'In the left sidebar, find "App embeds"',
                  "Toggle Bundle Kit on",
                  "Click Save in the top right",
                ].map((step, i) => (
                  <InlineStack key={i} gap="200" blockAlign="center">
                    <div style={{
                      minWidth: 24, height: 24, borderRadius: "50%",
                      background: "#5C6AC4", color: "#fff",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: 12, fontWeight: 700, flexShrink: 0,
                    }}>
                      {i + 1}
                    </div>
                    <Text as="p" variant="bodySm">{step}</Text>
                  </InlineStack>
                ))}
              </BlockStack>
            </BlockStack>
          </Card>
        </Layout.Section>

        {/* Brand Removal */}
        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <BlockStack gap="100">
                  <Text as="h2" variant="headingMd">Brand Removal</Text>
                  <Text as="p" tone="subdued">
                    Remove "Powered by Bundle Kit" branding from your storefront widgets.
                  </Text>
                </BlockStack>
                <Badge tone="warning">Pro Feature</Badge>
              </InlineStack>
              <Divider />
              <div style={{
                background: "#F9FAFB", border: "1px solid #E5E7EB",
                borderRadius: 8, padding: "16px 20px",
                display: "flex", alignItems: "center",
                justifyContent: "space-between", gap: 12, flexWrap: "wrap",
              }}>
                <BlockStack gap="100">
                  <Text as="p" variant="bodyMd" fontWeight="semibold">
                    Remove "Powered by Bundle Kit"
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    {brandingRemoved
                      ? "Branding is currently hidden on your storefront."
                      : "Branding is currently visible on your storefront."}
                  </Text>
                </BlockStack>
                <div
                  onClick={() => setBrandingRemoved(p => !p)}
                  style={{
                    width: 48, height: 26, borderRadius: 13,
                    background: brandingRemoved ? "#5C6AC4" : "#D1D5DB",
                    cursor: "pointer", position: "relative",
                    transition: "background 0.2s ease", flexShrink: 0,
                  }}
                >
                  <div style={{
                    width: 20, height: 20, borderRadius: "50%",
                    background: "#fff", position: "absolute",
                    top: 3, transition: "left 0.2s ease",
                    left: brandingRemoved ? 24 : 4,
                    boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
                  }} />
                </div>
              </div>
              <Banner tone="warning">
                <Text as="p" variant="bodySm">
                  Brand removal is available on the Pro plan.{" "}
                  <strong>Upgrade your plan</strong> to enable this feature.
                </Text>
              </Banner>
              <Box paddingBlockStart="100">
                <Button variant="primary" tone="success">Upgrade to Pro</Button>
              </Box>
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}