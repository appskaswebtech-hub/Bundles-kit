import { useEffect, useState, type ReactNode } from "react";
import { Badge, Text } from "@shopify/polaris";
import { HelpTip } from "./HelpTip";

// Look shared by the bundle editor pages.

export const EditorIcon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

export const EDITOR_ICONS = {
  tag: "M20 13l-7 7a2 2 0 0 1-2.8 0L3 12.8V4a1 1 0 0 1 1-1h8.8L20 10.2a2 2 0 0 1 0 2.8zM7.5 7.5h.01",
  box: "M21 8l-9-5-9 5v8l9 5 9-5V8zM3.3 7L12 12l8.7-5M12 22V12",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z",
  layers: "M12 2l10 5-10 5L2 7l10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  repeat: "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  text: "M4 6V4h16v2M12 4v16M9 20h6",
  chevron: "M9 6l6 6-6 6",
  check: "M6 12.5l4 4 8-9",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01",
  bag: "M5 8h14l1 12H4L5 8zM9 8V7a3 3 0 0 1 6 0v1",
  grid: "M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM16.75 13.5V20M13.5 16.75H20",
  bars: "M5 20v-5M12 20V10M19 20V4",
  cart: "M3 4h2.5l2 11h10l2-8H6.2M9 19.5h.01M16 19.5h.01",
  lock: "M7.5 11h9a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 17.5v-4A2.5 2.5 0 0 1 7.5 11zM8 11V8a4 4 0 0 1 8 0v3",
};

/** Name, short example and icon of each bundle type. */
export const BUNDLE_TYPES: Record<string, { label: string; hint: string; icon: string }> = {
  QUANTITY_BREAKS: { label: "Quantity breaks", hint: "Buy 2 and get 10% off", icon: EDITOR_ICONS.layers },
  VOLUME_DISCOUNT: { label: "Volume discount", hint: "Buy more, save more", icon: EDITOR_ICONS.tag },
  CLASSIC_BUNDLE: { label: "Classic bundle", hint: "A fixed set at a lower price", icon: EDITOR_ICONS.box },
  MIX_MATCH: { label: "Mix & match", hint: "Customers pick the products", icon: EDITOR_ICONS.grid },
  STANDALONE_BUNDLE: { label: "Standalone bundle", hint: "Several products sold as one", icon: EDITOR_ICONS.bag },
  TIERED_MIX_MATCH: { label: "Tiered mix & match", hint: "Pick more, save more", icon: EDITOR_ICONS.bars },
};

/** One line of the settings list: shows its current value, opens on click. */
export function EditorFold({
  id,
  icon,
  title,
  summary,
  help,
  badge,
  defaultOpen = false,
  openSignal = 0,
  children,
}: {
  id: string;
  icon: string;
  title: string;
  summary: string;
  help: string;
  badge?: ReactNode;
  defaultOpen?: boolean;
  /** Raise this number to open the section, e.g. to show an error inside it. */
  openSignal?: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (openSignal) setOpen(true);
  }, [openSignal]);
  // Polaris' upload box measures itself on resize; while hidden it measures 0.
  useEffect(() => {
    if (open) window.dispatchEvent(new Event("resize"));
  }, [open]);
  return (
    <div className="be-fold">
      <div className="be-fold__head">
        <span className="be-chip"><EditorIcon d={icon} /></span>
        <div className="be-head__text">
          <div>
            {/* Its ::after covers the whole row, so the row toggles but the help icon doesn't. */}
            <button
              type="button"
              className="be-fold__toggle"
              aria-expanded={open}
              aria-controls={`be-${id}`}
              aria-describedby={`be-${id}-summary`}
              onClick={() => setOpen(!open)}
            >
              {title}
            </button>
            <HelpTip text={help} />
          </div>
          <Text as="span" id={`be-${id}-summary`} variant="bodySm" tone="subdued">{summary}</Text>
        </div>
        {badge}
        <span className={`be-fold__arrow${open ? " be-fold__arrow--open" : ""}`}>
          <EditorIcon d={EDITOR_ICONS.chevron} />
        </span>
      </div>
      <div id={`be-${id}`} className="be-fold__body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

/** An option that isn't available in the store yet. */
export function ComingSoonRow({ title, text }: { title: string; text: string }) {
  return (
    <div className="be-soon">
      <div>
        <Text as="p" fontWeight="medium">{title}</Text>
        <Text as="p" tone="subdued">{text}</Text>
      </div>
      <Badge tone="info">Coming soon</Badge>
    </div>
  );
}

const STATUS_CHOICES = [
  { value: "ACTIVE", label: "Active" },
  { value: "PAUSED", label: "Paused" },
];

/** Active / Paused switch at the top of the side column. Applied on save. */
export function StatusCard({
  status,
  savedStatus,
  widgetHidden = false,
  onChange,
}: {
  status: string;
  /** Status in the database; leave out for a bundle that isn't saved yet. */
  savedStatus?: string;
  /** The merchant hid the widget on product pages. */
  widgetHidden?: boolean;
  onChange: (status: string) => void;
}) {
  const active = status === "ACTIVE";
  const changed = savedStatus !== undefined && active !== (savedStatus === "ACTIVE");
  return (
    <div className="be-card be-card--pad">
      <fieldset className="be-status">
        <legend>Status</legend>
        <div className="be-status__choices">
          {STATUS_CHOICES.map((choice) => (
            <label key={choice.value} className={`be-status__choice be-status__choice--${choice.value.toLowerCase()}`}>
              <input
                type="radio"
                name="bundle-status"
                value={choice.value}
                checked={status === choice.value}
                onChange={() => onChange(choice.value)}
              />
              <span>{choice.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div aria-live="polite">
        <Text as="p" variant="bodySm" tone="subdued">
          {!active
            ? "Hidden from customers. No discount is given."
            : widgetHidden
              ? "This bundle is on, but its widget is hidden on product pages."
              : "Customers can see this bundle and get the discount."}
        </Text>
        {changed && (
          <Text as="p" variant="bodySm" fontWeight="semibold">Click Save bundle to apply this.</Text>
        )}
      </div>
    </div>
  );
}

export const editorCss = `
body { background: #f6f6f8 !important; }
.Polaris-Page { max-width: 1200px !important; padding-bottom: 50px !important; }
.Polaris-Page-Header__PrimaryActionWrapper .Polaris-Button--variantPrimary,
.be .Polaris-Button--variantPrimary { background: #4b22c9; box-shadow: none; }
.Polaris-Page-Header__PrimaryActionWrapper .Polaris-Button--variantPrimary:hover,
.be .Polaris-Button--variantPrimary:hover { background: #3d1aa8; }
.be {
  --p-color-text-link: #4b22c9;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: 16px;
  align-items: start;
}
.be-side { position: sticky; top: 16px; display: grid; gap: 16px; }
.be-card { background: #fff; border: 1px solid #e6e6ea; border-radius: 14px; box-shadow: 0 1px 2px rgba(20, 20, 40, 0.04); }
.be-card--pad { padding: 20px; }
.be-soon { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.be-soon .Polaris-Badge { flex: none; }
.be-status { margin: 0; padding: 0; border: 0; min-width: 0; }
.be-status legend { padding: 0; font-size: 14px; font-weight: 650; }
.be-status__choices { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin: 12px 0 10px; padding: 4px; border-radius: 10px; background: #f1f1f4; }
.be-status__choice { position: relative; cursor: pointer; }
.be-status__choice input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.be-status__choice span { display: flex; align-items: center; justify-content: center; gap: 7px; padding: 8px; border-radius: 8px; font-weight: 600; color: #616161; }
.be-status__choice span::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #b5b5bd; }
.be-status__choice:hover span { color: #303030; }
.be-status__choice input:checked + span { background: #fff; box-shadow: 0 1px 3px rgba(20, 20, 40, 0.14); }
.be-status__choice--active input:checked + span { color: #0c5132; }
.be-status__choice--active input:checked + span::before { background: #1f9d57; }
.be-status__choice--paused input:checked + span { color: #5e4200; }
.be-status__choice--paused input:checked + span::before { background: #e0a100; }
.be-status__choice input:focus-visible + span { outline: 2px solid #4b22c9; outline-offset: 1px; }
.be-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.be-three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.be-head { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
.be-head__text { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.be-chip { width: 38px; height: 38px; flex-shrink: 0; display: grid; place-items: center; border-radius: 10px; background: #f1eefc; color: #4b22c9; }
.be-chip svg { width: 19px; height: 19px; }
.be-offer { border: 1px solid #e6e6ea; border-radius: 10px; margin-top: 10px; }
.be-offer__main { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; min-height: 56px; padding: 10px 14px; }
.be-w-num, .be-w-val { width: 74px; }
.be-w-type { width: 136px; }
.be-offer__end { margin-left: auto; display: flex; align-items: center; gap: 12px; }
.be-offer__gap { width: 20px; }
.be-save { background: #e3f9e6; color: #0c5132; border-radius: 6px; padding: 2px 8px; font-size: 12.5px; font-weight: 600; white-space: nowrap; }
.be-offer__note { padding: 0 14px 10px; }
.be-offer__edit { display: grid; gap: 14px; padding: 14px; border-top: 1px solid #eeeef1; background: #fafafb; border-radius: 0 0 10px 10px; }
.be-fold + .be-fold { border-top: 1px solid #eeeef1; }
.be-fold__head { position: relative; display: flex; align-items: center; gap: 14px; padding: 13px 20px; border-radius: 14px; }
.be-fold__toggle { padding: 0; border: 0; background: none; font: inherit; font-weight: 600; color: inherit; text-align: left; cursor: pointer; }
.be-fold__toggle::after { content: ""; position: absolute; inset: 0; border-radius: 14px; }
.be-fold__head:hover { background: #fafafb; }
.be-fold__toggle:focus-visible { outline: none; }
.be-fold__toggle:focus-visible::after { outline: 2px solid #4b22c9; outline-offset: -2px; }
.be-fold__arrow { display: flex; color: #8a8a8a; transition: transform 0.15s ease; }
.be-fold__arrow svg { width: 18px; height: 18px; }
.be-fold__arrow--open { transform: rotate(90deg); }
.be-fold__body { padding: 4px 20px 20px 72px; }
.be-fold__body .Polaris-ShadowBevel { box-shadow: none; }
.be-fold__body .Polaris-ShadowBevel::before { display: none; }
.be-fold__body .Polaris-ShadowBevel > .Polaris-Box { padding: 0; }
.be-row { padding: 8px 12px; border: 1px solid #e6e6ea; border-radius: 10px; }
.be-item { display: flex; align-items: center; gap: 12px; margin-top: 10px; padding: 9px 14px 9px 10px; border: 1px solid #e6e6ea; border-radius: 10px; }
.be-item__qty { color: #616161; }
.be-sentence { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.be-w-price { width: 100px; }
.be-w-total { width: 200px; }
.be-total { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-top: 16px; padding-top: 14px; border-top: 1px solid #eeeef1; }
.be-total__end { display: flex; align-items: center; gap: 10px; }
.be-total__end s { color: #616161; }
.be-total__end strong { font-size: 16px; }
@media (max-width: 900px) {
  .be { grid-template-columns: minmax(0, 1fr); }
  .be-side { position: static; }
}
@media (max-width: 600px) {
  .be { padding: 0 12px; }
  .be-two, .be-three { grid-template-columns: minmax(0, 1fr); }
  .be-fold__body { padding-left: 20px; }
}
`;
