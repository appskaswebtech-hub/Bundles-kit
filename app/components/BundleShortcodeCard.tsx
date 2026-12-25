import { useEffect, useState } from "react";
import { useFetcher, useNavigate } from "@remix-run/react";
import {
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  Icon,
  InlineStack,
  List,
  Modal,
  Text,
  TextField,
} from "@shopify/polaris";
import { LockFilledIcon } from "@shopify/polaris-icons";
import { useAppBridge } from "@shopify/app-bridge-react";
import { MAX_SHORTCODE_PRODUCTS, savedProductIds } from "../utils/shortcodeProducts";

type ShortcodeProduct = { id: string; handle: string; title: string };

type Props = {
  bundleId: string;
  isAdvanced: boolean;
  // Bundle must be ACTIVE and widget shown for the shortcode to render on the storefront.
  isLive: boolean;
  // As saved: the shortcode shows the saved bundle, not unsaved changes.
  productSelectionType: string;
  selectedProductIds: string | null;
  // Only used by "All products" bundles, which have no product list to show.
  initialProduct: ShortcodeProduct | null;
};

export function BundleShortcodeCard({
  bundleId,
  isAdvanced,
  isLive,
  productSelectionType,
  selectedProductIds,
  initialProduct,
}: Props) {
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const fetcher = useFetcher<{ shortcodeSaved?: boolean; error?: string }>();

  const [open, setOpen] = useState(false);
  const [product, setProduct] = useState<ShortcodeProduct | null>(initialProduct);
  const [pending, setPending] = useState<ShortcodeProduct | null>(null);

  const shortcode = `[bundlekit id="${bundleId}"]`;
  const isSubmitting = fetcher.state !== "idle";

  const needsProduct = productSelectionType === "ALL_PRODUCTS";
  const productCount = savedProductIds(selectedProductIds).length;
  const canCopy = needsProduct ? Boolean(product) : productCount > 0;
  const firstStep = needsProduct ? 2 : 1;
  const shownProducts =
    productCount > MAX_SHORTCODE_PRODUCTS
      ? `It shows the first ${MAX_SHORTCODE_PRODUCTS} products of this bundle.`
      : productCount === 1
        ? "It shows the product of this bundle."
        : `It shows all ${productCount} products of this bundle.`;

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data) return;
    if (fetcher.data.shortcodeSaved) {
      setProduct(pending);
      shopify.toast.show(pending ? "Shortcode product saved" : "Shortcode product removed", {
        duration: 3000,
      });
    } else if (fetcher.data.error) {
      shopify.toast.show(fetcher.data.error, { isError: true, duration: 4000 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  const saveProduct = (next: ShortcodeProduct | null) => {
    setPending(next);
    fetcher.submit(
      {
        intent: "saveShortcode",
        shortcodeProductId: next?.id ?? "",
        shortcodeProductHandle: next?.handle ?? "",
        shortcodeProductTitle: next?.title ?? "",
      },
      { method: "post" },
    );
  };

  const pickProduct = async () => {
    try {
      const selected: any = await shopify.resourcePicker({
        type: "product",
        multiple: false,
        selectionIds: product ? [{ id: `gid://shopify/Product/${product.id}` }] : [],
      });
      const p = selected?.[0];
      if (!p) return;
      saveProduct({ id: String(p.id).split("/").pop()!, handle: p.handle, title: p.title });
    } catch (err) {
      console.error("[Shortcode] Picker error:", err);
    }
  };

  const copyShortcode = async () => {
    try {
      await navigator.clipboard.writeText(shortcode);
    } catch {
      // Clipboard API can be blocked inside the admin iframe — fall back to execCommand.
      const ta = document.createElement("textarea");
      ta.value = shortcode;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    shopify.toast.show("Shortcode copied", { duration: 2000 });
  };

  return (
    <>
      <Card>
        <BlockStack gap="300">
          <InlineStack align="space-between" blockAlign="center">
            <Text as="h2" variant="headingMd">
              Bundle shortcode (advanced)
            </Text>
            {!isAdvanced && (
              <span>
                <Icon source={LockFilledIcon} tone="success" />
              </span>
            )}
          </InlineStack>

          <Text as="p" variant="bodyMd" tone="subdued">
            By default, bundles will display on your product pages. But with bundle shortcodes, you
            can also display them on any other page in your shop, for example:
          </Text>
          <List type="bullet">
            <List.Item>homepage</List.Item>
            <List.Item>blog post,</List.Item>
            <List.Item>or any other page</List.Item>
          </List>

          <InlineStack>
            <Button disabled={!isAdvanced} onClick={() => setOpen(true)}>
              Get shortcode
            </Button>
          </InlineStack>

          {!isAdvanced && (
            <InlineStack align="end">
              <Button variant="plain" onClick={() => navigate("/app/billing")}>
                Available on our Advanced plan
              </Button>
            </InlineStack>
          )}
        </BlockStack>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title="Bundle shortcode">
        <Modal.Section>
          <BlockStack gap="400">
            {!isLive && (
              <Banner tone="warning">
                <p>
                  This bundle is not active or its widget is hidden, so the shortcode won't
                  display anything on your store until you activate it and save.
                </p>
              </Banner>
            )}

            {!needsProduct && productCount === 0 && (
              <Banner tone="warning">
                <p>Select products for this bundle and save it first. Then copy your shortcode here.</p>
              </Banner>
            )}

            {needsProduct && <BlockStack gap="200">
              <Text as="h3" variant="headingSm">
                1. Choose a product
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                This bundle is for all products, so choose the one to show on the page.
              </Text>
              {product ? (
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="p" variant="bodyMd" fontWeight="semibold">
                    {product.title || product.handle}
                  </Text>
                  <InlineStack gap="200">
                    <Button onClick={pickProduct} loading={isSubmitting}>
                      Change
                    </Button>
                    <Button
                      tone="critical"
                      variant="plain"
                      disabled={isSubmitting}
                      onClick={() => saveProduct(null)}
                    >
                      Remove
                    </Button>
                  </InlineStack>
                </InlineStack>
              ) : (
                <InlineStack>
                  <Button variant="primary" onClick={pickProduct} loading={isSubmitting}>
                    Select product
                  </Button>
                </InlineStack>
              )}
            </BlockStack>}

            {canCopy && (
              <BlockStack gap="200">
                <Text as="h3" variant="headingSm">
                  {firstStep}. Copy your shortcode
                </Text>
                {!needsProduct && (
                  <Text as="p" variant="bodySm" tone="subdued">{shownProducts}</Text>
                )}
                <InlineStack gap="200" blockAlign="end" wrap={false}>
                  <Box width="100%">
                    <TextField
                      label="Shortcode"
                      labelHidden
                      value={shortcode}
                      readOnly
                      autoComplete="off"
                      monospaced
                      selectTextOnFocus
                    />
                  </Box>
                  <Button onClick={copyShortcode}>Copy</Button>
                </InlineStack>
              </BlockStack>
            )}

            <BlockStack gap="200">
              <Text as="h3" variant="headingSm">
                {canCopy ? firstStep + 1 : firstStep}. Add it to your store
              </Text>
              <List type="bullet">
                <List.Item>
                  <b>Any template (for example, the homepage):</b> in the theme editor, add the{" "}
                  <b>Bundle shortcode widget</b> app block and paste the shortcode into its settings.
                </List.Item>
                <List.Item>
                  <b>Pages, blog posts, Custom Liquid or Rich text:</b> in the theme editor, open{" "}
                  <b>App embeds</b> and turn on <b>Bundle shortcode</b>, then paste the shortcode into
                  the content.
                </List.Item>
              </List>
            </BlockStack>
          </BlockStack>
        </Modal.Section>
      </Modal>
    </>
  );
}
