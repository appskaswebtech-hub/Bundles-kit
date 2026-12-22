import { Text, BlockStack, InlineStack } from "@shopify/polaris";
import { calcBundleTotal } from "../utils/bundlePricing";

interface ClassicBundleItem {
  productId: string;
  title: string;
  image: string | null;
  price: number;
  quantity: number;
}

interface ClassicBundleWidgetPreviewProps {
  title: string;
  description: string;
  items: ClassicBundleItem[];
  discountType: string;
  discountValue: number;
  totalPriceTemplate: string;
  ctaButtonText: string;
  textUnderCta: string;
}

function formatMoney(amount: number) {
  return "$" + amount.toFixed(2);
}

function resolveTotalTemplate(template: string, original: string, discounted: string) {
  return template
    .replace(/\{\{original_price\}\}/g, original)
    .replace(/\{\{discounted_price\}\}/g, discounted)
    .replace(/\{original_price\}/g, original)
    .replace(/\{discounted_price\}/g, discounted);
}

export function ClassicBundleWidgetPreview({
  title,
  description,
  items,
  discountType,
  discountValue,
  totalPriceTemplate,
  ctaButtonText,
  textUnderCta,
}: ClassicBundleWidgetPreviewProps) {
  const { subtotal, final } = calcBundleTotal(
    items.map((i) => ({ price: i.price, defaultQuantity: i.quantity })),
    discountType,
    discountValue,
  );
  // Same discount ratio applied to every item, so per-item prices always add up to the total.
  const ratio = subtotal > 0 ? final / subtotal : 1;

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
          Select at least two products to see the widget preview.
        </Text>
      </div>
    );
  }

  // const totalLine = 
  //   final < subtotal - 0.005
  //     ? resolveTotalTemplate(totalPriceTemplate, formatMoney(subtotal), formatMoney(final))
  //     : `Total: ${formatMoney(final)}`;

   const totalLine =  formatMoney(subtotal);
   const totalLine1 =  formatMoney(final);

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
          {title || "Get a discount!"}
        </Text>
        {description && (
          <Text as="p" variant="bodySm" alignment="center" tone="subdued">
            {description}
          </Text>
        )}

        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "center",
            gap: "0",
            marginTop: "12px",
          }}
        >
          {items.map((item, idx) => {
            const itemOriginal = item.price * item.quantity;
            const itemDiscounted = itemOriginal * ratio;
            const hasSavings = itemDiscounted < itemOriginal - 0.005;

            return (
              <div key={item.productId} style={{ display: "flex", alignItems: "center" }}>
                {idx > 0 && (
                  <div
                    style={{
                      width: "28px",
                      height: "28px",
                      borderRadius: "50%",
                      background: "#1f8f4e",
                      color: "#fff",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "16px",
                      fontWeight: 700,
                      margin: "0 4px",
                      flexShrink: 0,
                    }}
                  >
                    +
                  </div>
                )}
                <div style={{ textAlign: "center", width: "120px" }}>
                  <div
                    style={{
                      width: "96px",
                      height: "96px",
                      margin: "0 auto 8px",
                      borderRadius: "8px",
                      overflow: "hidden",
                      background: "#f4f4f5",
                      border: "1px solid #e1e3e5",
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
                  <Text as="p" variant="bodySm" fontWeight="semibold">
                   <u> {item.title}</u>
                  </Text>
                  <div style={{ marginTop: "2px" }}>
                    {hasSavings && (
                      <Text as="span" variant="bodySm" tone="subdued">
                        <s>{formatMoney(itemOriginal)}</s>{" "}
                      </Text>
                    )}
                    <Text as="span" variant="bodySm" fontWeight="semibold">
                      {formatMoney(itemDiscounted)}
                    </Text>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div style={{textAlign:"center"}} >
          <Text as="span"  fontWeight="semibold">
             Total: 
         </Text>
         { subtotal > final &&(
         <Text as="span" tone="subdued">
           {" "}<s>{totalLine}</s>
          </Text>
          )}
          <Text as="span" fontWeight="semibold">
         {" "}{totalLine1}
          </Text>
      </div>

        <div
          style={{
            marginTop: "8px",
            background: "#1f8f4e",
            color: "#fff",
            borderRadius: "24px",
            padding: "12px",
            textAlign: "center",
            fontWeight: 600,
          }}
        >
          {ctaButtonText || "Add to cart"}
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
