import { EditorIcon, EDITOR_ICONS } from "./BundleEditorUI";
import { formatMoney, type ShopCurrency } from "../utils/currency";

interface StandaloneBundlePreviewProps {
  title: string;
  items: { productId: string; title: string; image: string | null; defaultQuantity: number }[];
  subtotal: number;
  final: number;
  currency: ShopCurrency;
}

/** How the bundle's own product page looks in the store. */
export function StandaloneBundlePreview({
  title,
  items,
  subtotal,
  final,
  currency,
}: StandaloneBundlePreviewProps) {
  // The new product gets the photo of the first product in the bundle.
  const photo = items[0]?.image;
  return (
    <div className="sp">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <h2 className="sp-heading">Preview</h2>
      <div className="sp-photo sp-photo--big">
        {photo ? <img src={photo} alt="" /> : <EditorIcon d={EDITOR_ICONS.image} />}
      </div>
      <p className="sp-title">{title || "Product title"}</p>
      <p className="sp-price">
        <strong>{formatMoney(final, currency)}</strong>
        {subtotal - final >= 0.01 && <s>{formatMoney(subtotal, currency)}</s>}
      </p>
      <div className="sp-cart" aria-hidden="true">Add to cart</div>
      <div className="sp-includes">
        {items.length === 0 ? (
          <p className="sp-muted">Select products to see them here.</p>
        ) : (
          <>
            <p><strong>This bundle includes</strong></p>
            <ul>
              {items.map((item) => (
                <li key={item.productId}>
                  <span className="sp-photo">
                    {item.image ? <img src={item.image} alt="" /> : <EditorIcon d={EDITOR_ICONS.image} />}
                  </span>
                  <span>{item.title}</span>
                  <span className="sp-muted">× {item.defaultQuantity}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

const css = `
.sp { background: #fff; border: 1px solid #e6e6ea; border-radius: 14px; box-shadow: 0 1px 2px rgba(20, 20, 40, 0.04); padding: 20px; color: #303030; }
.sp p { margin: 0; overflow-wrap: anywhere; }
.sp strong { font-weight: 600; }
.sp-heading { margin: 0; font-size: 14px; font-weight: 650; }
.sp-photo { display: grid; grid-template: 100% / 100%; place-items: center; width: 34px; height: 34px; flex-shrink: 0; overflow: hidden; border-radius: 7px; background: linear-gradient(145deg, #eceaf4, #dcd8ea); color: #9a93b8; }
.sp-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
.sp-photo svg { width: 16px; height: 16px; }
.sp-photo--big { width: 100%; height: 210px; margin: 14px 0 16px; border-radius: 10px; }
.sp-photo--big img { object-fit: contain; }
.sp-photo--big svg { width: 44px; height: 44px; }
.sp .sp-title { font-size: 18px; line-height: 24px; font-weight: 650; }
.sp .sp-price { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 4px; }
.sp-price strong { font-size: 16px; }
.sp s, .sp-muted { color: #616161; }
.sp-cart { margin-top: 14px; padding: 11px; border-radius: 9px; background: #1f1f24; color: #fff; font-weight: 600; text-align: center; }
.sp-includes { margin-top: 16px; padding-top: 14px; border-top: 1px solid #eeeef1; }
.sp-includes ul { margin: 0; padding: 0; list-style: none; }
.sp-includes li { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
.sp-includes li > span:nth-child(2) { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.sp-includes li .sp-muted { white-space: nowrap; }
`;
