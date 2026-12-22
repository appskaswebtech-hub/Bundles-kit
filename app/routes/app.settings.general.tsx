import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  useLoaderData,
  useSubmit,
  useNavigation,
  useActionData,
  useFetcher,
} from "@remix-run/react";
import { useState, useEffect } from "react";
import {
  Page,
  Layout,
  Text,
  Card,
  BlockStack,
  InlineStack,
  Divider,
  Button,
  Checkbox,
  TextField,
  Toast,
  Frame,
  Link,
} from "@shopify/polaris";
import { ViewIcon, HideIcon } from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { SMART_SUB_GLOBAL_BUNDLE_ID } from "../utils/checkSmartSubscription.server";

// ─── TYPES ────────────────────────────────────────────────────────────────────

type SelectedSetting = "subscriptions" | "integrations";

// ─── LOADER ───────────────────────────────────────────────────────────────────

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  // Shop record fetch karo ya banao
  let shopRecord = await db.shop.findUnique({
    where: { shopDomain: session.shop },
    include: { settings: true },
  });

  if (!shopRecord) {
    shopRecord = await db.shop.create({
      data: {
        shopDomain: session.shop,
        planName: "free",
      },
      include: { settings: true },
    });
  }

  // Integration settings fetch karo
  const integrationSettings = await db.shopSetting.findUnique({
    where: {
      shopId_widgetType: {
        shopId: shopRecord.id,
        widgetType: "integration",
      },
    },
  });

  // Smart Subscriptions API key (shop-wide, stored under a placeholder bundle_id)
  const smartSubSettings = await db.bundleSubscriptionSettings.findUnique({
    where: { bundle_id: SMART_SUB_GLOBAL_BUNDLE_ID },
  });

  return json({
    shopId:               shopRecord.id,
    planName:             shopRecord.planName,
    smartIntegration:     integrationSettings?.smartIntegration     ?? true,
    enableVolumeDiscounts: integrationSettings?.enableVolumeDiscounts ?? false,
    smartSubApiKey:       smartSubSettings?.smartsubapikey ?? "",
  });
};

// ─── ACTION ───────────────────────────────────────────────────────────────────

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData    = await request.formData();
  const intent      = formData.get("intent");

  if (intent === "saveApiKey") {
    const smartIntegration = formData.get("smartIntegration") === "true";
    const apiKey            = String(formData.get("smartSubApiKey") ?? "").trim();

    if (smartIntegration && apiKey === "") {
      return json(
        { success: false as const, error: "API key is required when this integration is enabled." },
        { status: 400 },
      );
    }

    await db.bundleSubscriptionSettings.upsert({
      where: { bundle_id: SMART_SUB_GLOBAL_BUNDLE_ID },
      update: { smartsubapikey: apiKey },
      create: { bundle_id: SMART_SUB_GLOBAL_BUNDLE_ID, smartsubapikey: apiKey },
    });

    return json({ success: true as const });
  }

  const smartIntegration      = formData.get("smartIntegration")      === "true";
  const enableVolumeDiscounts = formData.get("enableVolumeDiscounts") === "true";

  // Fetch the shop record
  let shopRecord = await db.shop.findUnique({
    where: { shopDomain: session.shop },
  });

  if (!shopRecord) {
    shopRecord = await db.shop.create({
      data: {
        shopDomain: session.shop,
        planName:   "free",
      },
    });
  }

  // Integration settings save karo
  await db.shopSetting.upsert({
    where: {
      shopId_widgetType: {
        shopId:     shopRecord.id,
        widgetType: "integration",
      },
    },
    update: {
      smartIntegration,
      enableVolumeDiscounts,
    },
    create: {
      shopId:               shopRecord.id,
      widgetType:           "integration",
      smartIntegration,
      enableVolumeDiscounts,
    },
  });

  return json({ success: true as const });
};

// ─── COMPONENT ────────────────────────────────────────────────────────────────

export default function Settings() {
  const { smartIntegration: initSmart, enableVolumeDiscounts: initVolume, smartSubApiKey: initSmartSubApiKey } =
    useLoaderData<typeof loader>();

  const actionData  = useActionData<typeof action>();
  const submit      = useSubmit();
  const navigation  = useNavigation();
  const isSaving    = navigation.state === "submitting";
  const apiKeyFetcher = useFetcher<typeof action>();
  const isSavingApiKey = apiKeyFetcher.state === "submitting";

  const [selectedSetting,     setSelectedSetting]     = useState<SelectedSetting>("subscriptions");
  const [smartIntegration,    setSmartIntegration]    = useState(initSmart);
  const [enableVolumeDiscounts, setEnableVolumeDiscounts] = useState(initVolume);
  const [toastActive,         setToastActive]         = useState(false);
  const [smartSubApiKey,      setSmartSubApiKey]      = useState(initSmartSubApiKey);
  const [apiKeyError,         setApiKeyError]         = useState<string | undefined>();
  const [apiKeyToastActive,   setApiKeyToastActive]   = useState(false);
  const [showApiKey,          setShowApiKey]          = useState(false);

  useEffect(() => {
    if (!apiKeyFetcher.data) return;
    if (apiKeyFetcher.data.success) {
      setApiKeyToastActive(true);
    } else if (apiKeyFetcher.data.error) {
      setApiKeyError(apiKeyFetcher.data.error);
    }
  }, [apiKeyFetcher.data]);

  const handleSaveApiKey = () => {
    if (smartIntegration && smartSubApiKey.trim() === "") {
      setApiKeyError("API key is required when this integration is enabled.");
      return;
    }
    setApiKeyError(undefined);

    const fd = new FormData();
    fd.append("intent",          "saveApiKey");
    fd.append("smartIntegration", String(smartIntegration));
    fd.append("smartSubApiKey",   smartSubApiKey);
    apiKeyFetcher.submit(fd, { method: "post" });
  };

  const titleName = selectedSetting === "subscriptions" ? "Subscriptions" : "Integrations";

  const handleSave = () => {
    alert();
    return;
    const fd = new FormData();
    fd.append("smartIntegration",      String(smartIntegration));
    fd.append("enableVolumeDiscounts", String(enableVolumeDiscounts));
    submit(fd, { method: "post" });
    setToastActive(true);
  };

  return (
    <Frame>
      {toastActive && actionData?.success && (
        <Toast
          content="Settings saved successfully!"
          onDismiss={() => setToastActive(false)}
        />
      )}

      {apiKeyToastActive && (
        <Toast
          content="API key saved successfully!"
          onDismiss={() => setApiKeyToastActive(false)}
        />
      )}

      <Page
        title={titleName}
        backAction={{ content: "Settings", url: "/app/settings1" }}
        primaryAction={{
          content: "Save",
          loading: isSaving,
          onAction: handleSave,
        }}
      >
        <Layout>

          {/* ── LEFT SIDEBAR ── */}
          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="100">
                <Text variant="headingMd" as="h2">Settings</Text>
                <Divider />
                <Button
                  variant="plain"
                  textAlign="left"
                  pressed={selectedSetting === "subscriptions"}
                  onClick={() => setSelectedSetting("subscriptions")}
                >
                  Subscriptions
                </Button>
                <Button
                  variant="plain"
                  textAlign="left"
                  pressed={selectedSetting === "integrations"}
                  onClick={() => setSelectedSetting("integrations")}
                >
                  Integrations
                </Button>
              </BlockStack>
            </Card>
          </Layout.Section>

          {/* ── RIGHT CONTENT ── */}
          <Layout.Section>
            <div style={{ position: "sticky", top: "20px" }}>
              <Card>

                {/* Integrations Panel */}
                {selectedSetting === "integrations" && (
                  <div style={{ padding: "16px" }}>
                    <InlineStack gap="400" align="start" blockAlign="start">
                      <img
                        src="https://cdn.shopify.com/app-store/listing_images/72e2c177c84e8fb0b9f4ee027fa0cafa/icon/COey0-rHs5QDEAE=.png"
                        alt="Smart Subscriptions"
                        width={72}
                        height={72}
                        style={{ borderRadius: "8px", objectFit: "cover" }}
                      />
                      <BlockStack gap="200">
                        <Link url="https://apps.shopify.com/kas-subscription" target="_blank">
                          <Text as="h3" variant="headingMd">Smart Subscriptions</Text>
                        </Link>
                        <Text as="p" variant="bodySm" tone="subdued">⭐⭐⭐⭐⭐</Text>
                        <Text as="p" variant="bodyMd" tone="subdued">
                          Smart Subscriptions app is uniquely integrated with Bundle Kit —
                          Product Bundles app, which allows you to boost your revenue with
                          subscription bundles in your shop. Click install now to create
                          your first subscription rule and promote it in your shop.
                        </Text>
                        <div>
                          <Button
                            variant="primary"
                            url="https://apps.shopify.com/kas-subscription"
                            target="_blank"
                          >
                            Install now
                          </Button>
                        </div>
                      </BlockStack>
                    </InlineStack>
                  </div>
                )}

                {/* Subscriptions Panel */}
                {selectedSetting === "subscriptions" && (
                  <BlockStack gap="400">
                    <Text variant="headingMd" as="h2">Subscriptions</Text>
                    <Checkbox
                      label="Smart Subscriptions app integration"
                      checked={smartIntegration}
                      onChange={setSmartIntegration}
                      helpText="Enable this integration to show subscription widgets on products in bundle widgets. You must also have the Smart Subscriptions app installed."
                    />
                    {smartIntegration && (
                      <BlockStack gap="200">
                        <TextField
                          label="Smart Subscriptions API key"
                          type={showApiKey ? "text" : "password"}
                          autoComplete="off"
                          value={smartSubApiKey}
                          onChange={(value) => {
                            setSmartSubApiKey(value);
                            setApiKeyError(undefined);
                          }}
                          error={apiKeyError}
                          helpText="Required when the Smart Subscriptions integration is enabled."
                          connectedRight={
                            <Button
                              icon={showApiKey ? HideIcon : ViewIcon}
                              onClick={() => setShowApiKey((prev) => !prev)}
                              accessibilityLabel={showApiKey ? "Hide API key" : "View API key"}
                            />
                          }
                        />
                        <InlineStack align="start">
                          <Button onClick={handleSaveApiKey} loading={isSavingApiKey}>Save</Button>
                        </InlineStack>
                      </BlockStack>
                    )}
                    {smartIntegration && (
                      <Checkbox
                        label="Enable subscription widgets in volume discounts"
                        checked={enableVolumeDiscounts}
                        onChange={setEnableVolumeDiscounts}
                        helpText="Turn this on to also show the subscription widgets in the volume discount widgets."
                      />
                    )}
                  </BlockStack>
                )}

              </Card>
            </div>
          </Layout.Section>

        </Layout>
      </Page>
    </Frame>
  );
}

