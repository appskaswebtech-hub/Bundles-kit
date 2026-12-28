import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  useLoaderData,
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
import {
  getSmartSubscriptionSettings,
  saveSmartSubscriptionSettings,
} from "../utils/checkSmartSubscription.server";

// ─── TYPES ────────────────────────────────────────────────────────────────────

type SelectedSetting = "subscriptions" | "integrations";

// ─── LOADER ───────────────────────────────────────────────────────────────────

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  return json(await getSmartSubscriptionSettings(session.shop));
};

// ─── ACTION ───────────────────────────────────────────────────────────────────

const API_KEY_REQUIRED = "API key is required when this integration is enabled.";

type SaveResult = { success: boolean; apiKeyError?: string; error?: string };

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const settings = {
    smartIntegration: formData.get("smartIntegration") === "true",
    enableVolumeDiscounts: formData.get("enableVolumeDiscounts") === "true",
    apiKey: String(formData.get("smartSubApiKey") ?? "").trim(),
  };

  if (settings.smartIntegration && !settings.apiKey) {
    return json<SaveResult>({ success: false, apiKeyError: API_KEY_REQUIRED }, { status: 400 });
  }

  try {
    await saveSmartSubscriptionSettings(session.shop, settings);
  } catch (err) {
    console.error("[Settings] General save failed:", err);
    return json<SaveResult>(
      { success: false, error: "Settings could not be saved. Please try again." },
      { status: 500 },
    );
  }
  return json<SaveResult>({ success: true });
};

// ─── COMPONENT ────────────────────────────────────────────────────────────────

export default function Settings() {
  const saved = useLoaderData<typeof loader>();
  const fetcher = useFetcher<SaveResult>();
  const isSaving = fetcher.state !== "idle";

  const [selectedSetting,     setSelectedSetting]     = useState<SelectedSetting>("subscriptions");
  const [smartIntegration,    setSmartIntegration]    = useState(saved.smartIntegration);
  const [enableVolumeDiscounts, setEnableVolumeDiscounts] = useState(saved.enableVolumeDiscounts);
  const [smartSubApiKey,      setSmartSubApiKey]      = useState(saved.apiKey);
  const [apiKeyError,         setApiKeyError]         = useState<string | undefined>();
  const [showApiKey,          setShowApiKey]          = useState(false);
  const [toast,               setToast]               = useState<{ message: string; error?: boolean } | null>(null);

  useEffect(() => {
    const result = fetcher.data;
    if (!result) return;
    if (result.success) setToast({ message: "Settings saved" });
    else if (result.apiKeyError) setApiKeyError(result.apiKeyError);
    else setToast({ message: result.error ?? "Settings could not be saved. Please try again.", error: true });
  }, [fetcher.data]);

  const titleName = selectedSetting === "subscriptions" ? "Subscriptions" : "Integrations";

  const handleSave = () => {
    if (smartIntegration && !smartSubApiKey.trim()) {
      setApiKeyError(API_KEY_REQUIRED);
      return;
    }
    setApiKeyError(undefined);
    fetcher.submit(
      {
        smartIntegration: String(smartIntegration),
        enableVolumeDiscounts: String(enableVolumeDiscounts),
        smartSubApiKey,
      },
      { method: "post" },
    );
  };

  return (
    <Frame>
      {toast && (
        <Toast content={toast.message} error={toast.error} onDismiss={() => setToast(null)} />
      )}

      <Page
        title={titleName}
        backAction={{ content: "Settings", url: "/app/settings" }}
        primaryAction={
          selectedSetting === "subscriptions"
            ? { content: "Save", loading: isSaving, onAction: handleSave }
            : undefined
        }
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

