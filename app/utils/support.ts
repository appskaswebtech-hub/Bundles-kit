/** Support address shown to merchants. Email support is part of every plan. */
export const SUPPORT_EMAIL = "apps.kaswebtech@gmail.com";

/** Opens a new email with the store and plan already filled in. */
export function supportMailto(shop: string, plan: string) {
  const subject = `BUNDLE KIT support: ${shop}`;
  const body = `Hi,\n\nI need help with:\n\n\n\nStore: ${shop}\nPlan: ${plan}`;
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
