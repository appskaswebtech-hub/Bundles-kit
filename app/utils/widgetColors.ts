import type { CSSProperties } from "react";

// Colors of the Classic and Mix & match store widgets. Kept in the ShopSetting
// table like the quantity break colors, one row per widget type.

export interface WidgetColors {
  primary_color: string;
  badge_text: string;
  selected_bg: string;
  text_color: string;
  border_color: string;
  original_price_color: string;
}

export type WidgetColorField = keyof WidgetColors;

/** The widgets' own look (classic-bundle.css, mix-match.css). */
export const DEFAULT_WIDGET_COLORS: WidgetColors = {
  primary_color: "#1f8f4e",
  badge_text: "#ffffff",
  selected_bg: "#ffffff",
  text_color: "#1a1a1a",
  border_color: "#e1e3e5",
  original_price_color: "#c0396b",
};

/** Named like the fields on the Quantity break colors page. */
export const WIDGET_COLOR_LABELS: Record<WidgetColorField, string> = {
  primary_color: "Primary Color",
  selected_bg: "Background Color",
  badge_text: "Button Text",
  text_color: "Text Color",
  border_color: "Border Color",
  original_price_color: "Original Price Color",
};

/** Bundle types with these settings; the key is the last part of the page address. */
export const COLOR_PAGES: Record<string, { bundleType: string; widgetType: string; title: string; name: string }> = {
  classic: {
    bundleType: "CLASSIC_BUNDLE",
    widgetType: "classic-bundle",
    title: "Classic bundle colors",
    name: "classic bundle",
  },
  "mix-match": {
    bundleType: "MIX_MATCH",
    widgetType: "mix-match",
    title: "Mix & match colors",
    name: "mix & match",
  },
  tiered: {
    bundleType: "TIERED_MIX_MATCH",
    widgetType: "tiered-mix-match",
    title: "Tiered mix & match colors",
    name: "tiered mix & match",
  },
};

export const WIDGET_COLOR_FIELDS = Object.keys(WIDGET_COLOR_LABELS) as WidgetColorField[];

/** CSS variables read by the previews in the app. */
export function previewColorVars(colors?: WidgetColors | null): CSSProperties | undefined {
  if (!colors) return undefined;
  return {
    "--w-primary": colors.primary_color,
    "--w-on-primary": colors.badge_text,
    "--w-bg": colors.selected_bg,
    "--w-text": colors.text_color,
    "--w-muted": `color-mix(in srgb, ${colors.text_color} 65%, ${colors.selected_bg})`,
    "--w-border": colors.border_color,
    "--w-original": colors.original_price_color,
    "--w-pad": "14px",
  } as CSSProperties;
}
