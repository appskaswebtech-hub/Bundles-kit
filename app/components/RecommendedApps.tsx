import { useEffect, useState } from "react";
import {
  Card,
  BlockStack,
  InlineStack,
  InlineGrid,
  Text,
  Button,
  Link,
  Icon,
  Box,
} from "@shopify/polaris";
import {
  XIcon,
  StarFilledIcon,
  ExternalIcon,
} from "@shopify/polaris-icons";

type RecommendedApp = {
  id: string;
  name: string;
  description: string;
  icon: string; // square image URL
  url: string; // Shopify App Store link
  rating: string; // e.g. "4.9"
  pricing: string; // e.g. "Free plan available"
};

// TODO: replace with your real apps
const RECOMMENDED_APPS: RecommendedApp[] = [
  {
    id: "trust_reviews_kas",
    name: "Trust Reviews",
    description: "Collect reviews, photos & videos to build store trust.",
    icon: "/recomd-app-logo/Trust Reviews app.webp",
    url: "https://apps.shopify.com/trust-reviews",
    rating: "5.0",
    pricing: "Free plan available",
  },
  {
    id: "post_purchase_feedback_tool_kas",
    name: "POST PURCHASE FEEDBACK TOOL",
    description: "Create custom checkout surveys with conditional logic question.",
    icon: "/recomd-app-logo/Post Purchase Feedback Tool app.webp",
    url: "https://apps.shopify.com/feedback-tool",
    rating: "5.0",
    pricing: "Free plan available",
  },
  {
    id: "smart_upsellify_pro",
    name: "Smart Upsellify Pro",
    description: "Turn Every Order into a Bigger Sale.",
    icon: "/recomd-app-logo/Smart Upsellify Pro app.webp",
    url: "https://apps.shopify.com/upsellify-4",
    rating: "5.0",
    pricing: "Free plan available",
  },
  {
    id: "smart_subscriptions",
    name: "Smart Subscriptions",
    description: "Turn one-time buyers into loyal subscribers today.",
    icon: "/recomd-app-logo/Smart Subscriptions app.webp",
    url: "https://apps.shopify.com/kas-subscription",
    rating: "5.0",
    pricing: "Free plan available",
  },
   {
    id: "wishkeeper",
    name: "Wishkeeper",
    description: " Wishlist for customers and guests to save and buy later.",
    icon: "/recomd-app-logo/Wishkeeper app.webp",
    url: "https://apps.shopify.com/wishkeeper",
    rating: "5.0",
    pricing: "Free plan available",
  },
   {
    id: "smart_savings",
    name: "SmartSavings",
    description: "Add discounts to attract new customers and get loyal customers.",
    icon: "/recomd-app-logo/SmartSavings app.avif",
    url: "https://apps.shopify.com/smartsavings",
    rating: "0.0",
    pricing: "Free trial available",
  },
   {
    id: "order_notify_whatsapp",
    name: "OrderNotify WhatsApp",
    description: "Send automatic WhatsApp order confirmations to customers.",
    icon: "/recomd-app-logo/OrderNotify WhatsApp app.png",
    url: "https://apps.shopify.com/orderping-2",
    rating: "0.0",
    pricing: "Free plan available",
  },
   {
    id: "insta_gallery",
    name: "Insta‑Gallery",
    description: "A custom photo and video gallery for your storefront.",
    icon: "/recomd-app-logo/Insta Gallery app.avif",
    url: "https://apps.shopify.com/instagallery",
    rating: "0.0",
    pricing: "Free plan available",
  }
];

const STORAGE_KEY = "bundlekit_recommended_apps_dismissed";

export function RecommendedApps() {
  // start with `true` so server and browser render the same HTML first
  const [visible, setVisible] = useState(true);

  // after page loads in browser, check if user closed this section before
  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === "1") {
        setVisible(false);
      }
    } catch {
      // localStorage blocked: ignore, section will just stay visible
    }
  }, []);

  const handleDismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // ignore
    }
  };

  if (!visible) return null;

  return (
    <Box paddingBlockStart="600">
    <Card>
      <BlockStack gap="400">
        {/* Header: title on left, close button on right */}
        <InlineStack align="space-between" blockAlign="center">
          <Text as="h2" variant="headingMd">
            Recommended apps
          </Text>
          <Button
            variant="tertiary"
            icon={XIcon}
            accessibilityLabel="Dismiss recommended apps"
            onClick={handleDismiss}
          />
        </InlineStack>

        {/* 2-column grid (1 column on small mobile screens) */}
        <InlineGrid columns={{ xs: 1, sm: 2 }} gap="400">
          {RECOMMENDED_APPS.map((app) => (
            <InlineStack
              key={app.id}
              gap="300"
              blockAlign="start"
              wrap={false}
            >
              {/* App icon */}
              <img
                src={app.icon}
                alt={app.name}
                width={40}
                height={40}
                style={{
                  borderRadius: 8,
                  objectFit: "cover",
                  flexShrink: 0,
                }}
              />

              <BlockStack gap="100">
                {/* Name link + external icon */}
                <InlineStack gap="100" blockAlign="center" wrap={false}>
                  <Link url={app.url} target="_blank" removeUnderline>
                    <Text as="span" variant="bodyMd" fontWeight="semibold">
                      {app.name}
                    </Text>
                  </Link>
                  <Box width="16px">
                    <Icon source={ExternalIcon} tone="subdued" />
                  </Box>
                </InlineStack>

                {/* Description */}
                <Text as="p" variant="bodySm" tone="subdued">
                  {app.description}
                </Text>

                {/* Rating + pricing */}
                <InlineStack gap="100" blockAlign="center" wrap={false}>
                  <Box width="16px">
                    <Icon source={StarFilledIcon} tone="caution" />
                  </Box>
                  <Text as="span" variant="bodySm">
                    ({app.rating})
                  </Text>
                  <Text as="span" variant="bodySm" tone="subdued">
                    • {app.pricing}
                  </Text>
                </InlineStack>
              </BlockStack>
            </InlineStack>
          ))}
        </InlineGrid>
      </BlockStack>
    </Card>
    </Box>
  );
}