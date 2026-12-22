import { Text, BlockStack } from "@shopify/polaris";
import { calcMixMatchTotal, type MixMatchTierInput } from "../utils/bundlePricing";

interface MixMatchPreviewItem {
  productId: string;
  title: string;
  image: string | null;
  price: number;
}

interface MixMatchWidgetPreviewProps {
  bundleType: string;
  title: string;
  description: string;
  items: MixMatchPreviewItem[];
  minItems: number;
  maxItems: number | null;
  discountType: string;
  discountValue: number;
  tiers: MixMatchTierInput[];
  progressText: string;
  completeText: string;
  ctaButtonText: string;
  textUnderCta: string;
}

function formatMoney(amount: number) {
  return "$" + amount.toFixed(2);
}

export function MixMatchWidgetPreview({
  bundleType,
  title,
  description,
  items,
  minItems,
  maxItems,
  discountType,
  discountValue,
  tiers,
  progressText,
  completeText,
  ctaButtonText,
  textUnderCta,
}: MixMatchWidgetPreviewProps) {
  if (items.length === 0) {
    return (
      <div
        style={{
          border: "1px solid #e1e3e5",
          borderRadius: "12px",
          padding: "32px 16px",
          textAlign: "center",
        }}
      >
        <Text as="p" tone="subdued">
          Select products to see the widget preview.
        </Text>
      </div>
    );
  }

  const isTiered = bundleType === "TIERED_MIX_MATCH";
  const sortedTiers = [...tiers].filter((t) => t.quantity > 0).sort((a, b) => a.quantity - b.quantity);
  // The quantity the customer needs to unlock the first discount.
  const target = isTiered ? sortedTiers[0]?.quantity || 2 : minItems || 2;

  // Simulate a customer who has picked one item less than the target, so the
  // preview shows the progress message rather than an already-complete bundle.
  const simulatedCount = Math.max(1, Math.min(target - 1, items.length));
  const selected = items.slice(0, simulatedCount);
  const rules = { minItems, maxItems, discountType, discountValue };
  const { subtotal, final, unlocked } = calcMixMatchTotal(
    selected.map((i) => i.price),
    bundleType,
    rules,
    tiers,
  );
  const remaining = Math.max(0, target - simulatedCount);
  const message = unlocked
    ? completeText
    : progressText.replace(/\{\{remaining\}\}/g, String(remaining));

  return (
    <div
      style={{
        border: "1px solid #e1e3e5",
        borderRadius: "12px",
        padding: "20px 16px",
        background: "#fff",
      }}
    >
      <BlockStack gap="200">
        <Text as="h2" variant="headingMd" alignment="center" fontWeight="bold">
          {title || "Mix & match and save!"}
        </Text>
        {description && (
          <Text as="p" variant="bodySm" alignment="center" tone="subdued">
            {description}
          </Text>
        )}

        {isTiered && sortedTiers.length > 0 && (
          <div style={{ display: "flex", gap: "6px", justifyContent: "center", flexWrap: "wrap" }}>
            {sortedTiers.map((t, idx) => (
              <div
                key={idx}
                style={{
                  border: "1px solid #1f8f4e",
                  borderRadius: "16px",
                  padding: "2px 10px",
                  fontSize: "12px",
                  color: "#1f8f4e",
                }}
              >
                Buy {t.quantity}: {t.discountType === "PERCENTAGE" ? `${t.discountValue}%` : formatMoney(t.discountValue)} off
              </div>
            ))}
          </div>
        )}

        <div style={{ height: "6px", background: "#eee", borderRadius: "3px", overflow: "hidden" }}>
          <div
            style={{
              width: `${Math.min(100, (simulatedCount / target) * 100)}%`,
              height: "100%",
              background: "#1f8f4e",
            }}
          />
        </div>
        <Text as="p" variant="bodySm" alignment="center">
          {message}
        </Text>

        {/* All products, compact; scrolls once it outgrows ~2 rows. */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))",
            gap: "6px",
            marginTop: "4px",
            maxHeight: "300px",
            overflowY: "auto",
            paddingRight: "2px",
          }}
        >
          {items.map((item, idx) => {
            const isSelected = idx < simulatedCount;
            return (
              <div
                key={item.productId}
                style={{
                  border: `2px solid ${isSelected ? "#1f8f4e" : "#e1e3e5"}`,
                  borderRadius: "8px",
                  padding: "6px",
                  textAlign: "center",
                  minWidth: 0,
                }}
              >
                <div
                  style={{
                    width: "100%",
                    aspectRatio: "1",
                    borderRadius: "6px",
                    overflow: "hidden",
                    background: "#f4f4f5",
                    marginBottom: "4px",
                  }}
                >
                  {item.image ? (
                    <img
                      src={item.image}
                      alt={item.title}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : null}
                </div>
                <Text as="p" variant="bodySm" fontWeight="semibold" truncate>
                  {item.title}
                </Text>
                <Text as="p" variant="bodySm" tone="subdued">
                  {formatMoney(item.price)}
                </Text>
                <div
                  style={{
                    marginTop: "4px",
                    borderRadius: "16px",
                    padding: "3px",
                    fontSize: "11px",
                    fontWeight: 600,
                    background: isSelected ? "#1f8f4e" : "#f1f1f1",
                    color: isSelected ? "#fff" : "#333",
                  }}
                >
                  {isSelected ? "Added ✓" : "Add"}
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ textAlign: "center" }}>
          <Text as="span" fontWeight="semibold">
            Total:
          </Text>
          {subtotal > final && (
            <Text as="span" tone="subdued">
              {" "}
              <s>{formatMoney(subtotal)}</s>
            </Text>
          )}
          <Text as="span" fontWeight="semibold">
            {" "}
            {formatMoney(final)}
          </Text>
        </div>

        <div
          style={{
            marginTop: "8px",
            background: unlocked ? "#1f8f4e" : "#9bbfa9",
            color: "#fff",
            borderRadius: "24px",
            padding: "12px",
            textAlign: "center",
            fontWeight: 600,
          }}
        >
          {ctaButtonText || "Add bundle to cart"}
        </div>

        {textUnderCta && (
          <Text as="p" variant="bodySm" alignment="center" tone="subdued">
            {textUnderCta}
          </Text>
        )}
      </BlockStack>
    </div>
  );
}
