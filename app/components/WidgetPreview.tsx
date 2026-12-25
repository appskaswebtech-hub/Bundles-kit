import { useState } from "react";
import {
  calculateDiscountedPrice,
  formatSavingsText,
} from "../utils/price-calculator";
import { formatMoney, type ShopCurrency } from "../utils/currency";

export interface QuantityBreak {
  quantity: number;
  maxQuantity: number | null;
  discountType: string;
  discountValue: number;
  description: string;
  savingsText: string;
}

interface WidgetPreviewProps {
  title: string;
  breaks: QuantityBreak[];
  basePrice?: number;
  currency?: ShopCurrency;
  /** Product whose price is used; without it the preview says it's an example. */
  product?: { title: string; image: string | null };
}

export function resolveDescription(qb: QuantityBreak): string {
  return (qb.description || "")
    .replace(/\{\{(quantity|min_value)\}\}/g, String(qb.quantity))
    .replace(/\{\{max_quantity\}\}/g, String(qb.maxQuantity || ""))
    .replace(/\{\{discount_value\}\}/g, String(qb.discountValue))
    .replace(/\{\{discount_unit\}\}/g, qb.discountType === "PERCENTAGE" ? "%" : "$");
}

export function WidgetPreview({
  title,
  breaks,
  basePrice = 29.99,
  currency = { currencyCode: "USD", moneyFormat: null },
  product,
}: WidgetPreviewProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const sortedBreaks = [...breaks].sort((a, b) => a.quantity - b.quantity);

  return (
    <div className="wp">
      <style dangerouslySetInnerHTML={{ __html: previewCss }} />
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

      {title && <p className="wp-title">{title}</p>}

      {sortedBreaks.map((qb, index) => {
        const price = calculateDiscountedPrice(
          basePrice,
          qb.quantity,
          qb.discountType,
          qb.discountValue,
        );
        const savings =
          price.savings >= 0.005
            ? formatSavingsText(qb.savingsText || "", qb.discountType, qb.discountValue, price)
            : "";
        const selected = index === selectedIndex;

        return (
          <label key={index} className={`wp-option${selected ? " wp-option--selected" : ""}`}>
            <input
              type="radio"
              name="wp-option"
              checked={selected}
              onChange={() => setSelectedIndex(index)}
            />
            <span className="wp-text">{resolveDescription(qb)}</span>
            <span className="wp-price">
              <strong>{formatMoney(price.discountedPrice, currency)}</strong>
              {price.savings >= 0.005 && <s>{formatMoney(price.originalPrice, currency)}</s>}
            </span>
            {savings && <span className="wp-badge">{savings}</span>}
          </label>
        );
      })}

      <div className="wp-cart" aria-hidden="true">Add to cart</div>
    </div>
  );
}

export const previewCss = `
.wp { background: #fff; border: 1px solid #e6e6ea; border-radius: 14px; box-shadow: 0 1px 2px rgba(20, 20, 40, 0.04); padding: 20px; color: #303030; }
.wp-heading { margin: 0; font-size: 14px; font-weight: 650; }
.wp-product { display: flex; align-items: center; gap: 12px; margin-top: 14px; padding-bottom: 16px; border-bottom: 1px solid #eeeef1; }
.wp-photo { width: 60px; height: 60px; flex-shrink: 0; border-radius: 9px; background: #f1f1f4; overflow: hidden; }
.wp-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
.wp-muted { color: #616161; }
.wp-title { margin: 14px 0 0; overflow-wrap: anywhere; }
.wp-option { position: relative; display: flex; align-items: center; gap: 10px; min-height: 62px; margin-top: 14px; padding: 12px; border: 1px solid #dedee4; border-radius: 10px; cursor: pointer; }
.wp-option--selected { border-color: #4b22c9; background: #f8f6ff; box-shadow: inset 0 0 0 0.5px #4b22c9; }
.wp-option input { width: 16px; height: 16px; margin: 0; flex-shrink: 0; accent-color: #4b22c9; }
.wp-text { flex: 1; min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.wp-price { text-align: right; white-space: nowrap; }
.wp-price s { display: block; font-size: 12px; color: #616161; }
.wp-badge { position: absolute; top: -10px; right: 12px; padding: 1px 8px; border-radius: 5px; background: #4b22c9; color: #fff; font-size: 11.5px; font-weight: 600; }
.wp-cart { margin-top: 16px; padding: 11px; border-radius: 9px; background: #1f1f24; color: #fff; font-weight: 600; text-align: center; }
`;
