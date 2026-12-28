import { BlockStack, Card, Divider, Text, TextField } from "@shopify/polaris";
import type { ReactNode } from "react";
import { cleanColor, COLOR_MESSAGE, isColor } from "../utils/color";

// Same look as the Quantity break colors page (app.settings.qty.tsx).

export const SETTINGS_ICONS = {
  palette: "M12 22a10 10 0 1 1 10-10c0 2.8-2.2 3.5-4 3.5h-2a2 2 0 0 0-1.5 3.3A2 2 0 0 1 12 22zM7.5 11h.01M10 7h.01M14.5 7h.01M17 11h.01",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3zM9 12l2 2 4-4",
  code: "M16 18l6-6-6-6M8 6l-6 6 6 6",
  eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
};

/** The browser's color box only understands #RRGGBB. */
function toSixDigits(value: string) {
  if (!isColor(value)) return "#ffffff";
  const hex = cleanColor(value).slice(1);
  return `#${hex.length < 6 ? [...hex.slice(0, 3)].map((c) => c + c).join("") : hex.slice(0, 6)}`;
}

/** A color box to click, with its code next to it. */
export function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const valid = isColor(value);
  return (
    <BlockStack gap="200">
      <Text variant="bodySm" as="p" fontWeight="semibold">{label}</Text>
      <div className="qb-color">
        <input
          type="color"
          className="qb-swatch"
          aria-label={`Pick a color: ${label}`}
          value={toSixDigits(value)}
          onChange={(e) => onChange(e.target.value)}
        />
        <TextField
          label={label}
          labelHidden
          value={value}
          onChange={onChange}
          onBlur={() => onChange(cleanColor(value))}
          error={!valid}
          autoComplete="off"
          maxLength={9}
        />
      </div>
      {!valid && <Text as="p" variant="bodySm" tone="critical">{COLOR_MESSAGE}</Text>}
    </BlockStack>
  );
}

export function SettingsSection({
  icon,
  title,
  aside,
  children,
}: {
  icon: keyof typeof SETTINGS_ICONS;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="qb-section">
      <Card>
        <BlockStack gap="400">
          <div className="qb-title">
            <div className="qb-head">
              <span className="qb-chip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={SETTINGS_ICONS[icon]} />
                </svg>
              </span>
              <Text variant="headingMd" as="h2">{title}</Text>
            </div>
            {aside}
          </div>
          <Divider />
          {children}
        </BlockStack>
      </Card>
    </div>
  );
}

export const settingsCss = `
.Polaris-Page {
  --p-color-bg-fill-brand: #5b2be0;
  --p-color-bg-fill-brand-hover: #4a1fd0;
  --p-color-bg-fill-brand-active: #3f18b8;
  --p-color-border-focus: #5b2be0;
  --p-color-text-link: #5b2be0;
}
.Polaris-Page-Header__PrimaryActionWrapper .Polaris-Button--variantPrimary,
.qb .Polaris-Button--variantPrimary {
  background: linear-gradient(135deg, #5b2be0 0%, #4a1fd0 100%);
  box-shadow: 0 6px 16px rgba(91, 43, 224, 0.3);
  border-radius: 10px;
}
.Polaris-Page {
  max-width: 1200px !important;
}
.qb::before,
.qb::after {
  content: "";
  position: absolute;
  border-radius: 50%;
  background: #e6defa;
  opacity: 0.5;
  pointer-events: none;
}
.qb::before { width: 300px; height: 300px; top: -160px; left: -110px; }
.qb::after { width: 260px; height: 260px; bottom: -120px; right: -90px; }
.qb > * { position: relative; z-index: 1; }
.qb .Polaris-Banner { border-radius: 14px; overflow: hidden; }
.qb .Polaris-Divider { --pc-divider-border-color: #ebe8f5; border-color: #ebe8f5; }
.qb-section {
  position: relative;
  overflow: hidden;
  border-radius: 18px;
  background: #fff;
  border: 1.5px solid #e9e5f5;
  box-shadow: 0 10px 30px rgba(91, 43, 224, 0.08);
}
.qb-section::before {
  content: "";
  position: absolute;
  top: -80px;
  right: -70px;
  width: 240px;
  height: 240px;
  border-radius: 50%;
  background: radial-gradient(circle, #eadffb 0%, rgba(234, 223, 251, 0) 70%);
  pointer-events: none;
}
.qb-section > * { position: relative; }
.qb-section .Polaris-ShadowBevel { box-shadow: none; background: transparent; }
.qb-section .Polaris-ShadowBevel::before { display: none; }
.qb-section .Polaris-Box { background: transparent; }
.qb-head { display: flex; align-items: center; gap: 12px; }
.qb-chip {
  width: 38px;
  height: 38px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 11px;
}
.qb-chip svg { width: 20px; height: 20px; }
.qb-head .Polaris-Text--headingMd { font-weight: 800; }
.qb-colors {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.qb-colors > * {
  min-width: 0;
  padding: 16px;
  border-radius: 14px;
}
.qb-preview {
  position: sticky;
  top: 20px;
}
.qb-locked-soft { transition: opacity 0.15s ease; }
@media (max-width: 900px) {
  .qb-preview { position: static; }
  /* They would make a phone scroll sideways. */
  .qb::before, .qb::after { display: none; }
}
@media (max-width: 600px) {
  .qb { padding: 12px; }
  .qb-colors { grid-template-columns: 1fr; gap: 12px; }
  .Polaris-BlockStack { padding: 0 !important; }
}
.qb-color { display: flex; align-items: center; gap: 12px; }
.qb-color > :last-child { flex: 1; min-width: 0; }
.qb-swatch { flex-shrink: 0; width: 40px; height: 40px; padding: 0; border: 2px solid #e5e7eb; border-radius: 8px; background: none; cursor: pointer; overflow: hidden; }
.qb-swatch::-webkit-color-swatch-wrapper { padding: 0; }
.qb-swatch::-webkit-color-swatch { border: 0; }
.qb-swatch::-moz-color-swatch { border: 0; }
.qb-swatch:focus-visible { outline: 2px solid #5b2be0; outline-offset: 2px; }
.qb-preview-box .cp, .qb-preview-box .mp { padding: 0; border: 0; box-shadow: none; background: none; }
.qb-preview-box .cp-heading, .qb-preview-box .mp-heading { display: none; }
.qb-title { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
`;
