import { calcBundleTotal } from "../utils/bundlePricing";
import { formatMoney, type ShopCurrency } from "../utils/currency";
import { previewColorVars, type WidgetColors } from "../utils/widgetColors";
import { EditorIcon, EDITOR_ICONS } from "./BundleEditorUI";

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
  ctaButtonText: string;
  textUnderCta: string;
  currency: ShopCurrency;
  /** Colors from Settings; the widget's own look without them. */
  colors?: WidgetColors | null;
  /** The "Powered by Bundle kit & Quantity Breaks" line. */
  showBranding?: boolean;
}

/** The bundle box as customers see it. Colours match the store widget. */
export function ClassicBundleWidgetPreview({
  title,
  description,
  items,
  discountType,
  discountValue,
  ctaButtonText,
  textUnderCta,
  currency,
  colors,
  showBranding = false,
}: ClassicBundleWidgetPreviewProps) {
  const { subtotal, final } = calcBundleTotal(
    items.map((i) => ({ price: i.price, defaultQuantity: i.quantity })),
    discountType,
    discountValue,
  );
  // Same discount ratio applied to every item, so per-item prices always add up to the total.
  const ratio = subtotal > 0 ? final / subtotal : 1;
  const hasSavings = final < subtotal - 0.005;
  // Two or four products look best in pairs, the rest three in a row.
  const columns = items.length === 1 ? 1 : items.length === 2 || items.length === 4 ? 2 : 3;

  return (
    <div className="cp">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <h2 className="cp-heading">Preview</h2>
      {items.length === 0 ? (
        <p className="cp-empty">Select at least two products to see the widget preview.</p>
      ) : (
        <div className="cp-box" style={previewColorVars(colors)}>
          <p className="cp-title">{title || "Get a discount!"}</p>
          {description && <p className="cp-note">{description}</p>}
          <div className={`cp-items cp-items--${columns}`}>
            {items.map((item, idx) => {
              const original = item.price * item.quantity;
              return (
                <div className="cp-item" key={item.productId}>
                  <div className="cp-frame">
                    <div className="cp-photo">
                      {item.image ? <img src={item.image} alt="" /> : <EditorIcon d={EDITOR_ICONS.image} />}
                    </div>
                    {idx % columns > 0 && <span className="cp-plus" aria-hidden="true">+</span>}
                  </div>
                  <p className="cp-name" title={item.title}>
                    {item.quantity > 1 && `${item.quantity} × `}
                    {item.title}
                  </p>
                  <div className="cp-price">
                    {hasSavings && <s>{formatMoney(original, currency)}</s>}
                    <strong>{formatMoney(original * ratio, currency)}</strong>
                  </div>
                </div>
              );
            })}
          </div>
          {/* The storefront widget always shows the total like this. */}
          <p className="cp-total">
            Total: {hasSavings && <s>{formatMoney(subtotal, currency)}</s>}{" "}
            <strong>{formatMoney(final, currency)}</strong>
          </p>
          <div className="cp-cart" aria-hidden="true">{ctaButtonText || "Add to cart"}</div>
          {textUnderCta && <p className="cp-note">{textUnderCta}</p>}
          {showBranding && <p className="cp-branding">Powered by Bundle kit &amp; Quantity Breaks</p>}
        </div>
      )}
    </div>
  );
}

const css = `
.cp { background: #fff; border: 1px solid #e6e6ea; border-radius: 14px; box-shadow: 0 1px 2px rgba(20, 20, 40, 0.04); padding: 20px; color: #303030; }
.cp p { margin: 0; overflow-wrap: anywhere; }
.cp .cp-branding { margin-top: 8px; color: var(--w-muted, #6b7177); font-size: 11px; line-height: 16px; text-align: center; }
.cp-box { margin-top: 14px; padding: var(--w-pad, 0); border-radius: 10px; background: var(--w-bg, #fff); color: var(--w-text, #303030); }
.cp s { color: var(--w-original, #c0396b); font-weight: 400; }
.cp-heading { margin: 0; font-size: 14px; font-weight: 650; }
.cp .cp-empty { margin-top: 14px; color: #616161; }
.cp .cp-title { font-size: 17px; line-height: 24px; font-weight: 700; text-align: center; }
.cp .cp-note { margin-top: 4px; color: var(--w-muted, #616161); text-align: center; }
.cp-items { display: grid; gap: 12px; margin-top: 14px; }
.cp-items--1 { grid-template-columns: minmax(0, 160px); justify-content: center; }
.cp-items--2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.cp-items--3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.cp-item { display: flex; flex-direction: column; min-width: 0; padding: 6px; border: 1px solid var(--w-border, #e1e3e5); border-radius: 6px; text-align: center; }
.cp-frame { position: relative; }
.cp-photo { display: grid; place-items: center; aspect-ratio: 4 / 5; border-radius: 4px; background: #f4f4f6; color: #9a94b8; overflow: hidden; }
.cp-photo img { width: 100%; height: 100%; min-height: 0; object-fit: cover; display: block; }
.cp-photo svg { width: 24px; height: 24px; }
/* Sits in the middle of the space between two cards. */
.cp-plus { position: absolute; top: 50%; left: -13px; transform: translate(-50%, -50%); display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: var(--w-primary, #1f8f4e); color: var(--w-on-primary, #fff); font-size: 17px; line-height: 1; font-weight: 700; }
.cp .cp-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; margin: 8px 0 4px; font-size: 13px; line-height: 17px; font-weight: 650; }
.cp-price { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 6px; margin-top: auto; padding-bottom: 4px; font-size: 12px; line-height: 17px; }
.cp-items--3 .cp-name { font-size: 12px; line-height: 16px; }
.cp .cp-total { margin-top: 16px; font-size: 15px; font-weight: 650; text-align: center; }
.cp-cart { margin-top: 12px; padding: 11px; border-radius: 22px; background: var(--w-primary, #1f8f4e); color: var(--w-on-primary, #fff); font-weight: 600; text-align: center; overflow-wrap: anywhere; }
`;
