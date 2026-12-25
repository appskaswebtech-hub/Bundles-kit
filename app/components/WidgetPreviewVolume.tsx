import { calculateDiscountedPrice, formatSavingsText } from "../utils/price-calculator";
import { formatMoney, type ShopCurrency } from "../utils/currency";
import { previewCss, resolveDescription, type QuantityBreak } from "./WidgetPreview";

// Used when no product price is known.
const EXAMPLE_PRICE = 100;

interface WidgetPreviewVolumeProps {
  title: string;
  breaks: QuantityBreak[];
  currency: ShopCurrency;
  /** Product whose price is used; without it the preview says it's an example. */
  product?: { title: string; image: string | null; price: number };
}

export function WidgetPreviewVolume({ title, breaks, currency, product }: WidgetPreviewVolumeProps) {
  const basePrice = product?.price ?? EXAMPLE_PRICE;
  const sortedBreaks = [...breaks].sort((a, b) => a.quantity - b.quantity);

  return (
    <div className="wp">
      <style dangerouslySetInnerHTML={{ __html: previewCss + css }} />
      <h2 className="wp-heading">Preview</h2>
      <div className="wp-product">
        <div className="wp-photo">
          {product?.image && <img src={product.image} alt="" />}
        </div>
        <div>
          <strong>{product?.title ?? "Your product"}</strong>
          <div>
            {formatMoney(basePrice, currency)}
            {!product && <span className="wp-muted"> (example price)</span>}
          </div>
        </div>
      </div>

      {/* On the storefront this widget sits below the Add to cart button. */}
      <div className="wp-cart" aria-hidden="true">Add to cart</div>

      {title && <p className="wp-title">{title}</p>}

      {sortedBreaks.map((qb, index) => {
        const price = calculateDiscountedPrice(
          basePrice,
          qb.quantity,
          qb.discountType,
          qb.discountValue,
        );
        const hasSavings = price.savings >= 0.005;
        const savings = hasSavings
          ? formatSavingsText(qb.savingsText || "", qb.discountType, qb.discountValue, price)
          : "";

        return (
          <div key={index} className="wp-volume">
            <div className="wp-volume__top">
              <span className="wp-text">{resolveDescription(qb)}</span>
              <span>
                {hasSavings && <s>{formatMoney(price.originalPrice, currency)}</s>}{" "}
                <strong>{formatMoney(price.discountedPrice, currency)}</strong>
              </span>
            </div>
            {savings && <span className="wp-volume__badge">{savings}</span>}
          </div>
        );
      })}
    </div>
  );
}

const css = `
.wp-volume { margin-top: 10px; padding: 12px 14px; border: 1px solid #dedee4; border-radius: 10px; }
.wp-volume__top { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 2px 10px; }
.wp-volume .wp-text { flex: 0 1 auto; }
.wp-volume s { font-size: 12px; color: #616161; }
.wp-volume__badge { display: inline-block; margin-top: 8px; padding: 2px 10px; border-radius: 6px; background: #4b22c9; color: #fff; font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }
`;
