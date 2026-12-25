import { BlockStack, Card, Link, Text } from "@shopify/polaris";
import { useThemeWidget } from "../utils/themeWidget";

/** Under a bundle's preview: how to make the widget appear in the store. */
export function AddToThemeCard({ bundleType }: { bundleType: string }) {
  const widget = useThemeWidget(bundleType);
  if (!widget) return null;
  return (
    <Card>
      <BlockStack gap="200">
        <Text as="h2" variant="headingSm">Can&apos;t see it in your store?</Text>
        <Text as="p" tone="subdued">Add the {widget.name} widget to your theme once.</Text>
        <Link url={widget.url} target="_blank" removeUnderline>Add to my theme</Link>
      </BlockStack>
    </Card>
  );
}
