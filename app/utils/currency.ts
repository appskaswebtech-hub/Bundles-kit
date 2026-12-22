// Client-safe money formatting shared by the dashboard and analytics pages.
// Prefers the shop's own Shopify money format (e.g. "Rs. {{amount}}",
// "{{amount_with_comma_separator}} €") so amounts look exactly like they do
// in the merchant's admin/storefront; falls back to Intl when it is missing.

export type ShopCurrency = {
  currencyCode: string;
  moneyFormat: string | null;
};

function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCharCode(parseInt(code, 16)),
    )
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function groupDigits(
  value: number,
  decimals: number,
  thousands: string,
  decimal: string,
): string {
  const fixed = Math.abs(value).toFixed(decimals);
  const [whole, fraction] = fixed.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
  const sign = value < 0 ? "-" : "";
  return sign + (fraction ? `${grouped}${decimal}${fraction}` : grouped);
}

function applyMoneyFormat(value: number, moneyFormat: string): string | null {
  const template = decodeEntities(moneyFormat.replace(/<[^>]*>/g, ""));
  const match = template.match(/\{\{\s*(\w+)\s*\}\}/);
  if (!match) return null;

  let amount: string;
  switch (match[1]) {
    case "amount":
      amount = groupDigits(value, 2, ",", ".");
      break;
    case "amount_no_decimals":
      amount = groupDigits(value, 0, ",", ".");
      break;
    case "amount_with_comma_separator":
      amount = groupDigits(value, 2, ".", ",");
      break;
    case "amount_no_decimals_with_comma_separator":
      amount = groupDigits(value, 0, ".", ",");
      break;
    case "amount_with_apostrophe_separator":
      amount = groupDigits(value, 2, "'", ".");
      break;
    case "amount_no_decimals_with_space_separator":
      amount = groupDigits(value, 0, " ", ",");
      break;
    case "amount_with_space_separator":
      amount = groupDigits(value, 2, " ", ",");
      break;
    case "amount_with_period_and_space_separator":
      amount = groupDigits(value, 2, " ", ".");
      break;
    default:
      return null;
  }

  return template.replace(match[0], amount).trim();
}

export function formatMoney(value: number, currency: ShopCurrency): string {
  if (currency.moneyFormat) {
    const formatted = applyMoneyFormat(value, currency.moneyFormat);
    if (formatted) return formatted;
  }
  // Fixed locale (not the browser's) so server and client render the same
  // string and hydration doesn't mismatch.
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.currencyCode,
    }).format(value);
  } catch {
    return `${currency.currencyCode} ${value.toFixed(2)}`;
  }
}
