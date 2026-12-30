import { useNavigate } from "@remix-run/react";
import { BlockStack, Button, InlineStack, Text } from "@shopify/polaris";

/** Shown in place of settings the shop's plan doesn't include. */
export function UpgradeNote({ text, plan }: { text: string; plan: "Pro" | "Advanced" }) {
  const navigate = useNavigate();
  return (
    <BlockStack gap="300">
      <Text as="p" tone="subdued">{text}</Text>
      <InlineStack>
        <Button variant="primary" onClick={() => navigate("/app/billing")}>{`Upgrade to ${plan}`}</Button>
      </InlineStack>
    </BlockStack>
  );
}
