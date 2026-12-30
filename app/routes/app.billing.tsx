import { json } from "@remix-run/node";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { getShopPlanFromDB, updateShopPlan } from "../utils/planUtils";
import { pauseBundlesOverLimit } from "../utils/planLimit.server";
import { bundlesKept } from "../utils/planFeatures";
import db from "../db.server";
import {
  ArrowRightIcon,
  ShieldCheckMarkIcon,
  ChannelsIcon,
  CreditCardIcon,
  StoreIcon,
  EmailIcon,
} from "@shopify/polaris-icons";
import {
  useLoaderData,
  Form,
  useActionData,
  useNavigate,
  useNavigation,
} from "@remix-run/react";
import { useState, useEffect } from "react";
import { Page, BlockStack, Text, InlineStack, Icon } from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { PLANS, PLAN_KEYS } from "../config/plans";
import { SUPPORT_EMAIL, supportMailto } from "../utils/support";

interface LoaderData {
  shop: string;
  currentPlan: string | null;
  /** Oldest first. */
  activeBundles: { bundleType: string }[];
}

interface ActionData {
  confirmationUrl?: string;
  success?: boolean;
  pausedCount?: number;
  error?: string;
}

interface UserError {
  field: string;
  message: string;
}

interface AppSubscriptionCreateResponse {
  data?: {
    appSubscriptionCreate?: {
      confirmationUrl?: string;
      userErrors?: UserError[];
      appSubscription?: { id: string };
    };
  };
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const plan = await getShopPlanFromDB(session.shop);
  const activeBundles = await db.bundle.findMany({
    where: { shop: session.shop, status: "ACTIVE" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { bundleType: true },
  });
  return json<LoaderData>({ shop: session.shop, currentPlan: plan?.key ?? null, activeBundles });
};


// ==================15.09.26============

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const planKey = formData.get("plan") as string;

  if (!PLAN_KEYS.includes(planKey)) {
    return json<ActionData>(
      { error: `Invalid plan: "${planKey}"` },
      { status: 400 },
    );
  }

  const selectedPlan = PLANS[planKey as keyof typeof PLANS];

  // ─────────────────────────────────────────────
  // FREE PLAN CASE — Shopify billing API skip karo
  // ─────────────────────────────────────────────
  if (planKey === "free") {
    try {
      // Check karo ki koi active PAID subscription to nahi hai (downgrade case)
      const existingPlan = await getShopPlanFromDB(shop);

      if (existingPlan?.subscriptionId) {
        // Pehle se Pro/Advanced pe hai -> Shopify ki taraf se subscription cancel karo
        const cancelResponse = await admin.graphql(
          `#graphql
          mutation AppSubscriptionCancel($id: ID!) {
            appSubscriptionCancel(id: $id) {
              appSubscription { id status }
              userErrors { field message }
            }
          }`,
          { variables: { id: existingPlan.subscriptionId } },
        );

        const cancelData = await cancelResponse.json();
        const cancelErrors =
          cancelData.data?.appSubscriptionCancel?.userErrors ?? [];

        if (cancelErrors.length > 0) {
          return json<ActionData>(
            { error: cancelErrors.map((e: UserError) => e.message).join(", ") },
            { status: 400 },
          );
        }
      }

      // Ab DB mein free plan set kar do (koi subscriptionId nahi)
      await updateShopPlan(shop, "free", null);
      const pausedCount = await pauseBundlesOverLimit(admin, shop, "free");

      // confirmationUrl nahi hai kyunki Shopify redirect ki zaroorat nahi
      return json<ActionData>({ success: true, pausedCount });
    } catch (err) {
      console.error("[app.billing] free plan downgrade error:", err);
      return json<ActionData>(
        { error: "Could not switch to Free plan. Please try again." },
        { status: 500 },
      );
    }
  }

  // ─────────────────────────────────────────────
  // PAID PLAN CASE — Shopify billing API call hoga (Pro / Advanced)
  // ─────────────────────────────────────────────
  try {
    const response = await admin.graphql(
      `#graphql
      mutation AppSubscriptionCreate(
        $name: String!,
        $lineItems: [AppSubscriptionLineItemInput!]!,
        $returnUrl: URL!,
        $trialDays: Int,
        $test: Boolean
      ) {
        appSubscriptionCreate(
          name: $name,
          returnUrl: $returnUrl,
          lineItems: $lineItems,
          trialDays: $trialDays,
          test: $test
        ) {
          userErrors { field message }
          appSubscription { id }
          confirmationUrl
        }
      }`,
      {
        variables: {
          name: selectedPlan.name,
          returnUrl: `https://${shop}/admin/apps/${process.env.SHOPIFY_API_KEY}/app/billing-return`,
          trialDays: selectedPlan.trialDays,
          test: false,
          lineItems: [
            {
              plan: {
                appRecurringPricingDetails: {
                  price: { amount: selectedPlan.price, currencyCode: "USD" },
                  interval: "EVERY_30_DAYS",
                },
              },
            },
          ],
        },
      },
    );

    const responseData: AppSubscriptionCreateResponse = await response.json();
    const { confirmationUrl, userErrors } =
      responseData.data?.appSubscriptionCreate ?? {};

    if (userErrors && userErrors.length > 0) {
      return json<ActionData>(
        { error: userErrors.map((e) => e.message).join(", ") },
        { status: 400 },
      );
    }
    if (!confirmationUrl) {
      return json<ActionData>(
        { error: "No confirmation URL returned from Shopify." },
        { status: 500 },
      );
    }
    return json<ActionData>({ confirmationUrl });
  } catch (err) {
    console.error("[app.billing] action error:", err);
    return json<ActionData>(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    );
  }
};
// ==================15.09.26============
const css = `
.pricing {
  --purple-900: #1e1b4b;
  --purple-600: #5b2be0;
  --purple-200: #e4dcfb;
  --purple-100: #eee9fc;
  --green-700: #0f9d3a;
  --green-600: #16a34a;
  --green-100: #dcf7e4;
  --ink: #0f1230;
  --muted: #5b6078;
  --line: #ebe8f5;
  position: relative;
  overflow: hidden;
  padding: 32px 24px 48px;
  border-radius: 12px;
  background:
    radial-gradient(1200px 500px at 50% 0%, #f3efff 0%, transparent 70%),
    linear-gradient(180deg, #f7f5ff 0%, #f5f3fc 100%);
  font-family: Inter, -apple-system, "Segoe UI", Roboto, sans-serif;
  color: var(--ink);
}
  .Polaris-Page {
    max-width: 100% !important;
    padding: 0 !important;
}
// .pricing::before,
// .pricing::after {
//   content: "";
//   position: absolute;
//   border-radius: 50%;
//   background: #e6defa;
//   opacity: 0.55;
//   pointer-events: none;
// }
.pricing::before { width: 320px; height: 320px; top: -170px; left: -110px; }
.pricing::after { width: 300px; height: 300px; top: -140px; right: -90px; }
.pricing > * { position: relative; z-index: 1; }
.pricing__circle {
  position: absolute !important;
  border-radius: 50%;
  background: #e6defa;
  opacity: 0.5;
  pointer-events: none;
  z-index: 0 !important;
}
.pricing__circle--left { width: 300px; height: 300px; left: -140px; bottom: -60px; }
.pricing__circle--right { width: 260px; height: 260px; right: -110px; bottom: -70px; }
.pricing__back {
  position: absolute !important;
  top: 24px;
  left: 24px;
  width: 46px;
  height: 46px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 12px;
  background: #fff;
  color: var(--purple-600);
  box-shadow: 0 2px 10px rgba(91, 43, 224, 0.12);
  cursor: pointer;
}
.pricing__hero { text-align: center; padding-top: 4px; }
.pricing__badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 22px;
  border-radius: 999px;
  background: #ece6fc;
  border: 1px solid #ddd2f8;
  color: var(--purple-600);
  font-size: 15px;
  font-weight: 700;
}
.pricing__badge svg { width: 16px; height: 16px; }
.pricing__title {
  margin: 28px 0 10px;
  font-size: 52px;
  font-weight: 800;
  letter-spacing: -1px;
  line-height: 1.1;
  color: var(--purple-900);
  position: relative;
  display: inline-block;
}
.pricing__title span { color: var(--purple-600); }
.pricing__sub { margin: 0; font-size: 18px; color: var(--muted); }
.pricing__sparkle { position: absolute; color: #b9a4f5; }
.pricing__sparkle--l { left: -80px; top: 6px; width: 34px; height: 34px; }
.pricing__sparkle--r { right: -170px; top: -34px; width: 30px; height: 30px; }
.pricing__alert {
  margin: 20px auto 0;
  max-width: 1220px;
  padding: 14px 18px;
  border-radius: 10px;
  font-size: 15px;
}
.pricing__alert--error { background: #fef2f2; border: 1px solid #fecaca; color: #b42318; }
.pricing__alert--info { background: #eff6ff; border: 1px solid #bfdbfe; }
.pricing__alert--success { background: #f0fdf4; border: 1px solid #86efac; }
// .pricing__current {
//   max-width: 1220px;
//   margin: 28px auto 0;
//   display: flex;
//   align-items: center;
//   justify-content: space-between;
//   gap: 12px;
//   padding: 16px 18px;
//   border-radius: 12px;
//   border: 1px solid #bcd7fb;
//   background: linear-gradient(90deg, #eef6ff 0%, #dcecff 100%);
// }
.pricing__current {
    background: linear-gradient(110deg, #6234f5, #8a4df7, #bd6cf5);
    border-radius: 20px;
    padding: 30px;
    gap: 20px;
    position: relative;
    overflow: hidden;
    box-shadow: 0 18px 40px rgba(90, 45, 240, .25);
    max-width: 1220px;
    margin: 28px auto 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
}
.pricing__current-left {
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 16px;
  color: #fff;
}
.pricing__current-icon {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  background: #1a73f5;
  color: #fff;
  flex-shrink: 0;
}
.pricing__current-icon .Polaris-Icon { margin: 0; width: 18px; height: 18px; }
.pricing__current-icon .Polaris-Icon svg { fill: #fff; }
.pricing__current-tag {
    padding: 6px 14px;
    border-radius: 8px;
    background: #fff;
    color: #5b2be0;
    font-size: 15px;
    font-weight: 800;
    text-transform: uppercase;
}
.pricing__grid {
  max-width: 1220px;
  margin: 28px auto 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 26px;
  align-items: start;
}
.plan {
  position: relative;
  overflow: hidden;
  padding: 30px 34px 34px;
  border-radius: 20px;
  background: #fff;
  border: 1.5px solid #e9e5f5;
  box-shadow: 0 10px 30px rgba(91, 43, 224, 0.08);
}
.plan::before {
  content: "";
  position: absolute;
  top: -70px;
  right: -60px;
  width: 260px;
  height: 260px;
  border-radius: 50%;
  background: radial-gradient(circle, #eadffb 0%, rgba(234, 223, 251, 0) 70%);
  pointer-events: none;
}
.plan > * { position: relative; }
.plan--free {
  border: 2px solid var(--green-600);
  background: linear-gradient(180deg, #fbfffc 0%, #fff 60%);
  box-shadow: 0 10px 30px rgba(22, 163, 74, 0.1);
}
.plan--free::before {
  background: radial-gradient(circle, #cdf3d8 0%, rgba(205, 243, 216, 0) 70%);
}
.plan--popular {
  border: 2px solid var(--purple-600);
  box-shadow: 0 14px 36px rgba(91, 43, 224, 0.16);
}
.plan__icon {
  width: 64px;
  height: 64px;
  display: grid;
  place-items: center;
  border-radius: 16px;
  background: var(--purple-100);
  color: var(--purple-600);
}
.plan--free .plan__icon { background: var(--green-100); color: var(--green-700); }
.plan__name {
  margin: 20px 0 0;
  font-size: 22px;
  font-weight: 800;
  letter-spacing: 0.2px;
  text-transform: uppercase;
  color: var(--purple-600);
}
.plan--free .plan__name { color: var(--green-700); }
.plan__price {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 2px 0 22px;
  padding-bottom: 22px;
  border-bottom: 1px solid var(--line);
}
  .pricing__grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 28px;
  align-items: stretch;
}


.plan {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 520px;
}


/* Header content same height */
.plan__icon {
  flex-shrink: 0;
}


.plan__features {
  flex: 1;
}


/* Button always bottom */
.plan form,
.plan__current {
  margin-top: auto;
}


/* Button height same */
.plan__btn,
.plan__current {
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: center;
}


/* Mobile */
@media(max-width:900px){

  .pricing__grid{
    grid-template-columns:1fr;
  }

  .plan{
    min-height:auto;
  }

}
.plan__amount {
  font-size: 40px;
  font-weight: 800;
  letter-spacing: -1px;
  color: var(--ink);
  line-height: 1.1;
}
.plan__per { font-size: 17px; color: var(--muted); }
.plan__features {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin: 0 0 28px;
  padding: 0;
  list-style: none;
}

.plan__features li {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 17px;
  color: #3a3f58;
}
.plan__check {
  width: 26px;
  height: 26px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--purple-200);
  color: var(--purple-600);
}
.plan--free .plan__check { background: #cdeed7; color: var(--green-700); }
.plan__btn {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px 0;
  border: 0;
  border-radius: 10px;
  background: linear-gradient(135deg, #5b2be0 0%, #4a1fd0 100%);
  color: #fff;
  font-size: 17px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 8px 18px rgba(91, 43, 224, 0.3);
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}
.plan__btn:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 10px 22px rgba(91, 43, 224, 0.38);
}
.plan__btn:focus-visible { outline: 3px solid #b9a4f5; outline-offset: 2px; }
.plan__btn:disabled {
  background: #e5e7eb;
  color: #9ca3af;
  box-shadow: none;
  cursor: not-allowed;
}
.plan__btn .Polaris-Icon { margin: 0; width: 18px; height: 18px; }
.plan__btn .Polaris-Icon svg { fill: currentColor; }
.plan__current {
  width: 100%;
  padding: 16px 0;
  border-radius: 10px;
  border: 1.5px solid #bfe9cb;
  background: #e9faef;
  text-align: center;
  font-size: 17px;
  font-weight: 700;
  color: #0f7a2e;
}
.plan__ribbon {
  position: absolute;
  top: 26px;
  right: -46px;
  width: 170px;
  padding: 7px 0;
  transform: rotate(45deg);
  background: var(--purple-600);
  color: #fff;
  text-align: center;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 1px;
  text-transform: uppercase;
  z-index: 2;
}
.pricing__trust {
  max-width: 1220px;
  margin: 28px auto 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  padding: 22px 12px;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 2px 12px rgba(91, 43, 224, 0.06);
}
.pricing__support {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  max-width: 1220px;
  margin: 16px auto 0;
  padding: 22px 28px;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 2px 12px rgba(91, 43, 224, 0.06);
}
.pricing__support-info { display: flex; align-items: center; gap: 16px; min-width: 0; }
.pricing__support-info .trust__desc { overflow-wrap: anywhere; user-select: text; }
.pricing__support .plan__btn { width: auto; padding-inline: 28px; text-decoration: none; }
.trust {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  padding: 4px 20px;
}
.trust + .trust { border-left: 1px solid var(--line); }
.trust__icon {
  width: 60px;
  height: 60px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 14px;
  background: var(--purple-100);
  color: var(--purple-600);
}
.trust__icon .Polaris-Icon { margin: 0; width: 26px; height: 26px; }
.trust__icon .Polaris-Icon svg { fill: currentColor; }
.trust__title { display: block; font-size: 17px; font-weight: 800; color: var(--ink); }
.trust__desc { margin-top: 2px; font-size: 15px; color: var(--muted); }
@media (max-width: 720px) {
  .pricing__title { font-size: 36px; }
  .pricing__sparkle { display: none; }
  .trust + .trust {
    border-left: 0;
    border-top: 1px solid var(--line);
    padding-top: 16px;
    margin-top: 12px;
  }
    .pricing__trust {
    display: flex !important;
    flex-direction: column !important;
    align-items: flex-start !important;
}
}
`;

const Sparkle = ({ className = "" }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 0c.6 6.2 5.8 11.4 12 12-6.2.6-11.4 5.8-12 12-.6-6.2-5.8-11.4-12-12C6.2 11.4 11.4 6.2 12 0z" />
  </svg>
);

const stroke = {
  width: 30,
  height: 30,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

const GiftSvg = () => (
  <svg {...stroke}>
    <rect x="3" y="8" width="18" height="4" rx="1" />
    <path d="M12 8v13M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8" />
    <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
  </svg>
);

const CrownSvg = () => (
  <svg {...stroke}>
    <path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5L3 7z" />
    <path d="M5 21h14" />
  </svg>
);

const GemSvg = () => (
  <svg {...stroke}>
    <path d="M6 3h12l4 6-10 12L2 9l4-6z" />
    <path d="M2 9h20M12 21L8 9l4-6 4 6-4 12" />
  </svg>
);

const CheckSvg = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

const BackSvg = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </svg>
);

const PLANS_UI = [
  {
    key: "free",
    label: "Free",
    price: "0",
    icon: <GiftSvg />,
    popular: false,
    features: [
  `${PLANS.free.bundleLimit} active bundle`,
  "Classic bundles, quantity breaks and volume discounts",
  "Automatic discount at checkout",
  "Percentage, fixed amount, or fixed price",
  "Live price updates on the product page",
  "Widget colour and text customization",
  "Display bundles on selected products",
  "Email support",
],
  },
  {
    key: "pro",
    label: "Pro",
    price: "9.99",
    icon: <CrownSvg />,
    popular: false,
    features: [
  `Up to ${PLANS.pro.bundleLimit} active bundles`,
  "Standalone product bundles",
  "Mix & match and tiered bundles",
  "Smart Subscriptions integration",
  "Bulk actions to activate, pause, delete",
  "Email support",
],
  },
  {
    key: "advanced",
    label: "Advanced",
    price: "10.99",
    icon: <GemSvg />,
    popular: true,
    features: [
  "Unlimited bundles",
  "Bundle analytics dashboard",
  "Revenue and orders from your bundles",
  "Bundle order rate and top bundles",
  "Full control over discount combinations",
  "Show bundles on any page with a shortcode",
  "Remove our branding from the widgets",
  "Priority email support",
],
  },
];

const TRUST = [
  { icon: ShieldCheckMarkIcon, text: "Secure Shopify billing", description: "Your payment is 100% secure." },
  { icon: ChannelsIcon, text: "Cancel anytime", description: "No commitments" },
  { icon: CreditCardIcon, text: "Billed in USD", description: "Taxes may apply" },
];

export default function BillingPage() {
  const { shop, currentPlan, activeBundles } = useLoaderData<LoaderData>();
  const actionData = useActionData<{
    error?: string;
    confirmationUrl?: string;
    success?: boolean;
    pausedCount?: number;
  }>();
  const navigate = useNavigate();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";
  const [submittingPlan, setSubmittingPlan] = useState("");

  useEffect(() => {
    if (actionData?.confirmationUrl) {
      open(actionData.confirmationUrl, "_top");
    }
  }, [actionData]);

  return (
    <Page>
      <style>{css}</style>
      <div className="pricing">
        <span className="pricing__circle pricing__circle--left" />
        <span className="pricing__circle pricing__circle--right" />

        <button
          type="button"
          className="pricing__back"
          aria-label="Back"
          onClick={() => navigate("/app")}
        >
          <BackSvg />
        </button>

        <header className="pricing__hero">
          <span className="pricing__badge">
            <Sparkle />
            Simple, transparent pricing
          </span>
          <div>
            <h1 className="pricing__title">
              <Sparkle className="pricing__sparkle pricing__sparkle--l" />
              Choose Your <span>Plan</span>
              <Sparkle className="pricing__sparkle pricing__sparkle--r" />
            </h1>
          </div>
          <p className="pricing__sub">
            Start with Pro or unlock everything with Advanced. Cancel anytime.
          </p>
        </header>

        {actionData?.error && (
          <div className="pricing__alert pricing__alert--error">⚠️ {actionData.error}</div>
        )}
        {actionData?.confirmationUrl && (
          <div className="pricing__alert pricing__alert--info">
            ↗ Redirecting to Shopify billing… please wait.
          </div>
        )}
        {actionData?.success && (
          <div className="pricing__alert pricing__alert--success">
            ✅ You've been switched to the Free plan.
            {actionData.pausedCount
              ? ` ${actionData.pausedCount} bundle${actionData.pausedCount === 1 ? " isn't" : "s aren't"} included in this plan and ${actionData.pausedCount === 1 ? "was" : "were"} paused.`
              : ""}
          </div>
        )}

        {currentPlan && (
          <div className="pricing__current">
            <div className="pricing__current-left">
              <span className="pricing__current-icon">
                <Icon source={StoreIcon} />
              </span>
              <span>
                {currentPlan === "advanced"
                  ? "You're on the Advanced plan — all features unlocked!"
                  : currentPlan === "pro"
                    ? "You're on the Pro plan — upgrade to Advanced for unlimited bundles & analytics."
                    : "You're on the Free plan — upgrade to Pro or Advanced to unlock more features."}
              </span>
            </div>
            <span className="pricing__current-tag">{currentPlan}</span>
          </div>
        )}

        <div className="pricing__grid">
          {PLANS_UI.map((plan) => {
            // const isCurrent = currentPlan === plan.key;
            // const isLoading =
            //   (isSubmitting && submittingPlan === plan.key) ||
            //   !!actionData?.confirmationUrl;
            const isCurrent = currentPlan === plan.key;
           const isBusy = isSubmitting || !!actionData?.confirmationUrl;
            const isLoading = isBusy && submittingPlan === plan.key;
            const limit = PLANS[plan.key as keyof typeof PLANS].bundleLimit;
            const willPause = activeBundles.length - bundlesKept(plan.key, limit, activeBundles).length;

            return (
              <article
                key={plan.key}
                className={
                  "plan" +
                  (plan.key === "free" ? " plan--free" : "") +
                  (plan.popular ? " plan--popular" : "")
                }
              >
                {plan.popular && <div className="plan__ribbon">Popular</div>}

                <div className="plan__icon">{plan.icon}</div>
                <h2 className="plan__name">{plan.label}</h2>
                <div className="plan__price">
                  <span className="plan__amount">${plan.price}</span>
                  <span className="plan__per">/ month</span>
                </div>

                <ul className="plan__features">
                  {plan.features.map((feat) => (
                    <li key={feat}>
                      <span className="plan__check">
                        <CheckSvg />
                      </span>
                      {feat}
                    </li>
                  ))}
                </ul>

                {isCurrent ? (
                  <div className="plan__current">✓ Current Plan</div>
                ) : (
                  <Form method="post">
                    <input type="hidden" name="plan" value={plan.key} />
                    {willPause > 0 && (
                      <p style={{ margin: "0 0 10px", fontSize: "13px", color: "#8a5a00" }}>
                        {plan.label} allows {limit} active bundle{limit === 1 ? "" : "s"}
                        {plan.key === "free" ? " (classic, quantity breaks or volume discount)" : ""}.{" "}
                        {willPause} bundle{willPause === 1 ? "" : "s"} will be paused.
                      </p>
                    )}
                    <button
                      type="submit"
                      className="plan__btn"
                      disabled={isLoading}
                      onClick={() => setSubmittingPlan(plan.key)}
                    >
                      {isLoading ? "Redirecting…" : `${currentPlan === "advanced" ? "Switch" : "Upgrade"} to ${plan.label}`}
                      <Icon source={ArrowRightIcon} />
                    </button>
                  </Form>
                )}
              </article>
            );
          })}
        </div>

        <div className="pricing__trust">
          {TRUST.map((item) => (
            <div className="trust" key={item.text}>
              <span className="trust__icon">
                <Icon source={item.icon} />
              </span>
              <div>
                <span className="trust__title">{item.text}</span>
                <div className="trust__desc">{item.description}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="pricing__support">
          <div className="pricing__support-info">
            <span className="trust__icon">
              <Icon source={EmailIcon} />
            </span>
            <div>
              <span className="trust__title">Need help? Email us</span>
              <div className="trust__desc">
                Included in every plan: {SUPPORT_EMAIL}
              </div>
            </div>
          </div>
          <a
            className="plan__btn"
            href={supportMailto(shop, PLANS[(currentPlan ?? "free") as keyof typeof PLANS]?.label ?? "Free")}
            target="_blank"
            rel="noreferrer"
          >
            Email support
          </a>
        </div>
      </div>
    </Page>
  );
}
