// Rules for the color fields on the settings pages.

/** The colors a merchant can change. */
export const COLOR_FIELDS = [
  "primary_color",
  "selected_bg",
  "badge_bg",
  "badge_text",
  "text_color",
  "border_color",
  "original_price_color",
] as const;

export const COLOR_MESSAGE = "Use a color code like #5B2ED8, or pick a color from the box.";

/** Trims a color and adds a missing "#" ("5b2ed8" becomes "#5b2ed8"). */
export function cleanColor(value: unknown): string {
  const color = String(value ?? "").trim();
  return /^[\da-f]+$/i.test(color) ? `#${color}` : color;
}

/** True for #RGB and #RRGGBB, each also with transparency (#RGBA, #RRGGBBAA). */
export function isColor(value: unknown): boolean {
  return /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(cleanColor(value));
}
