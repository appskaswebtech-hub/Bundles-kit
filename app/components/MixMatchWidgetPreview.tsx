import { calcMixMatchTotal, type MixMatchTierInput } from "../utils/bundlePricing";
import { formatMoney, type ShopCurrency } from "../utils/currency";
import { previewColorVars, type WidgetColors } from "../utils/widgetColors";
import { EditorIcon, EDITOR_ICONS } from "./BundleEditorUI";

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
  totalPriceTemplate: string;
  ctaButtonText: string;
  textUnderCta: string;
  currency: ShopCurrency;
  /** Colors from Settings; the widget's own look without them. */
  colors?: WidgetColors | null;
  /** The "Powered by Bundle kit & Quantity Breaks" line. */
  showBranding?: boolean;
  /** Show a finished bundle, with its discount. */
  complete?: boolean;
}

/** The bundle box as customers see it. Colours match the store widget. */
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
  totalPriceTemplate,
  ctaButtonText,
  textUnderCta,
  currency,
  colors,
  showBranding = false,
  complete = false,
}: MixMatchWidgetPreviewProps) {
  if (items.length === 0) {
    return (
      <div className="mp">
        <style dangerouslySetInnerHTML={{ __html: css }} />
        <h2 className="mp-heading">Preview</h2>
        <p className="mp-muted">Select products to see the widget preview.</p>
      </div>
    );
  }

  const isTiered = bundleType === "TIERED_MIX_MATCH";
  const sortedTiers = [...tiers].filter((t) => t.quantity > 0).sort((a, b) => a.quantity - b.quantity);
  // Items needed for the first discount, worked out like the store widget does.
  const target = Math.max(1, minItems, isTiered ? sortedTiers[0]?.quantity ?? 1 : 1);

  // Simulate a customer who has picked one item less than the target, so the
  // preview shows the progress message rather than an already-complete bundle.
  const simulatedCount = Math.max(1, Math.min(complete ? target : target - 1, items.length));
  const { subtotal, final, unlocked } = calcMixMatchTotal(
    items.slice(0, simulatedCount).map((i) => i.price),
    bundleType,
    { minItems, maxItems, discountType, discountValue },
    tiers,
  );
  const message = unlocked
    ? completeText
    : progressText.replace(/\{\{remaining\}\}/g, String(Math.max(0, target - simulatedCount)));
  const totalParts = (totalPriceTemplate || "Total: {{original_price}} {{discounted_price}}").split(
    /(\{\{(?:original_price|discounted_price)\}\})/,
  );

  return (
    <div className="mp">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <h2 className="mp-heading">Preview</h2>
      <div className="mp-box" style={previewColorVars(colors)}>
        <p className="mp-title">{title || "Mix & match and save!"}</p>
        {description && <p className="mp-muted">{description}</p>}

        {isTiered && sortedTiers.length > 0 && (
          <div className="mp-steps">
            {sortedTiers.map((t, idx) => (
              <span key={idx}>
                Buy {t.quantity}: {t.discountType === "PERCENTAGE" ? `${t.discountValue}%` : formatMoney(t.discountValue, currency)} off
              </span>
            ))}
          </div>
        )}

        <div className="mp-bar">
          <span style={{ width: `${Math.min(100, (simulatedCount / target) * 100)}%` }} />
        </div>
        <p className="mp-message">{message}</p>

        {/* Scrolls once it outgrows about two rows. */}
        <div className="mp-grid">
          {items.map((item, idx) => {
            const isSelected = idx < simulatedCount;
            return (
              <div key={item.productId} className={`mp-item${isSelected ? " mp-item--on" : ""}`}>
                <span className="mp-photo">
                  {item.image ? <img src={item.image} alt="" /> : <EditorIcon d={EDITOR_ICONS.image} />}
                </span>
                <p className="mp-name" title={item.title}>{item.title}</p>
                <p>{formatMoney(item.price, currency)}</p>
                <span className="mp-add">{isSelected ? "Added" : "Add"}</span>
              </div>
            );
          })}
        </div>

        <p className="mp-total">
          {totalParts.map((part, idx) =>
            part === "{{original_price}}" ? (
              subtotal - final >= 0.005 && <s key={idx}>{formatMoney(subtotal, currency)}</s>
            ) : part === "{{discounted_price}}" ? (
              <span key={idx}>{formatMoney(final, currency)}</span>
            ) : (
              part
            ),
          )}
        </p>
        <div className={`mp-button${unlocked ? " mp-button--on" : ""}`} aria-hidden="true">
          {ctaButtonText || "Add bundle to cart"}
        </div>
        {textUnderCta && <p className="mp-muted">{textUnderCta}</p>}
        {showBranding && <p className="mp-branding">Powered by Bundle kit &amp; Quantity Breaks</p>}
      </div>
    </div>
  );
}

const css = `
.mp { background: #fff; border: 1px solid #e6e6ea; border-radius: 14px; box-shadow: 0 1px 2px rgba(20, 20, 40, 0.04); padding: 20px; color: #303030; }
.mp .mp-branding { margin-top: 8px; color: var(--w-muted, #6b7177); font-size: 11px; line-height: 16px; text-align: center; }
.mp p { margin: 0; overflow-wrap: anywhere; }
.mp-heading { margin: 0 0 14px; font-size: 14px; line-height: 20px; font-weight: 650; }
.mp-box { padding: var(--w-pad, 0); border-radius: 10px; background: var(--w-bg, #fff); color: var(--w-text, #303030); text-align: center; }
.mp-title { font-size: 16px; line-height: 22px; font-weight: 650; }
.mp-muted { color: var(--w-muted, #616161); }
.mp-steps { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 12px; }
.mp-steps span { border: 1px solid var(--w-primary, #1f8f4e); border-radius: 14px; padding: 1px 9px; color: var(--w-primary, #1f8f4e); font-size: 12px; }
.mp-bar { height: 6px; margin: 14px 0 8px; border-radius: 3px; background: #ebebee; overflow: hidden; }
.mp-bar span { display: block; height: 100%; border-radius: 3px; background: var(--w-primary, #1f8f4e); }
.mp-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 14px 0; max-height: 364px; overflow-y: auto; }
.mp-item { min-width: 0; padding: 7px; border: 1.5px solid var(--w-border, #e1e3e5); border-radius: 10px; font-size: 12px; line-height: 16px; }
.mp-item--on { border-color: var(--w-primary, #1f8f4e); }
.mp-photo { display: grid; place-items: center; width: 100%; aspect-ratio: 1; margin-bottom: 6px; border-radius: 7px; background: #f4f4f6; color: #9a94b8; overflow: hidden; }
.mp-photo img { width: 100%; height: 100%; object-fit: contain; min-height: 0; }
.mp-photo svg { width: 22px; height: 22px; }
.mp .mp-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.mp-add { display: block; margin-top: 6px; padding: 3px; border-radius: 14px; background: #f1f1f1; color: #303030; font-weight: 600; }
.mp-item--on .mp-add { background: var(--w-primary, #1f8f4e); color: var(--w-on-primary, #fff); }
.mp-total { font-weight: 650; }
.mp-total s { color: var(--w-original, #c0396b); font-weight: 400; }
.mp-button { margin: 12px 0 8px; padding: 11px; border-radius: 22px; background: var(--w-primary, #1f8f4e); color: var(--w-on-primary, #fff); font-weight: 600; opacity: 0.5; }
.mp-button--on { opacity: 1; }
`;
