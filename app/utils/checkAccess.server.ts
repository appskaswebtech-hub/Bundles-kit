
// // -----12.05.2026---


// import { PLANS, DEFAULT_PLAN } from "app/config/plans";

// // ============================================================
// // checkAppAccess.js — Plain JavaScript (no TypeScript)


// const DEV_STORE_KEYWORDS = [
//   "development", "partner", "staff", "affiliate", "shopify plus partner sandbox",
// ];

// export async function checkAppAccess(admin, billing) {
//   let storePlanName = "unknown";

//   // STEP 1: Shop ka Shopify plan fetch karo
//   try {
//     const response = await admin.graphql(`
//       { shop { plan { displayName partnerDevelopment } } }
//     `);
//     const data = await response.json();
//     storePlanName = data?.data?.shop?.plan?.displayName ?? "unknown";
//     const isPartnerDev = data?.data?.shop?.plan?.partnerDevelopment ?? false;

//     const isDevByKeyword = DEV_STORE_KEYWORDS.some((kw) =>
//       storePlanName.toLowerCase().includes(kw)
//     );
//     const isDevStore = isPartnerDev || isDevByKeyword;

//     // STEP 2: Dev store → seedha free access do
//     if (isDevStore) {
//       return {
//         hasAccess:       true,
//         isDevStore:      true,
//         activePlan:      "free",
//         activePlanName:  PLANS.free.name,
//         storePlan:       storePlanName,
//         requiresBilling: false,
//       };
//     }
//   } catch (err) {
//     console.error("[checkAppAccess] GraphQL error:", err);
//   }

//   // STEP 3: Live store → billing check karo
//   try {
//     const billingCheck = await billing.require({
//       plans:     Object.values(PLANS).map((p) => p.name),
//       isTest:    process.env.NODE_ENV !== "production",
//       onFailure: () => null,
//     });

//     const activeSubs = billingCheck?.appSubscriptions ?? [];

//     // Priority order: advanced > pro > free
//     const priorityOrder = ["advanced", "pro", "free"];
//     let activePlanKey = "free";

//     for (const planKey of priorityOrder) {
//       const found = activeSubs.some(
//         (sub) =>
//           sub.name.toLowerCase() === PLANS[planKey].name.toLowerCase() &&
//           sub.status === "ACTIVE"
//       );
//       if (found) { activePlanKey = planKey; break; }
//     }

//     const hasAccess = activeSubs.length > 0;

//     return {
//       hasAccess,
//       isDevStore:      false,
//       activePlan:      activePlanKey,
//       activePlanName:  PLANS[activePlanKey].name,
//       storePlan:       storePlanName,
//       requiresBilling: !hasAccess,
//     };
//   } catch (err) {
//     console.error("[checkAppAccess] Billing error:", err);
//     return {
//       hasAccess:       true,
//       isDevStore:      true,
//       activePlan:      "pro",
//       activePlanName:  DEFAULT_PLAN.name,
//       storePlan:       storePlanName,
//       requiresBilling: true,
//     };
//   }
// }


// -----12.05.2026---

import { PLANS, DEFAULT_PLAN } from "app/config/plans";

const DEV_STORE_KEYWORDS = [
  "development", "partner", "staff", "affiliate", "shopify plus partner sandbox",
];

const isDev = process.env.NODE_ENV !== "production";

export async function checkAppAccess(admin: any, billing: any) {

  // ── TEMP TEST ──────────────────────────────
  // return {
  //   hasAccess: false,
  //   isDevStore: false,
  //   activePlan: "free",
  //   activePlanName: DEFAULT_PLAN.name,
  //   storePlan: "unknown",
  //   requiresBilling: true,
  // };
  // ── END TEMP TEST ──────────────────────────

  let storePlanName = "unknown";

  // STEP 1: Fetch Shopify store plan
  try {
    const response = await admin.graphql(`
      { shop { plan { displayName partnerDevelopment } } }
    `);
    const data = await response.json();
    storePlanName = data?.data?.shop?.plan?.displayName ?? "unknown";
    const isPartnerDev = data?.data?.shop?.plan?.partnerDevelopment ?? false;

    const isDevByKeyword = DEV_STORE_KEYWORDS.some((kw) =>
      storePlanName.toLowerCase().includes(kw)
    );
    const isDevStore = isPartnerDev || isDevByKeyword;

    // STEP 2: Dev store → grant free access immediately
    if (isDevStore) {
      return {
        hasAccess:       true,
        isDevStore:      true,
        activePlan:      "free",
        activePlanName:  PLANS.free.name,
        storePlan:       storePlanName,
        requiresBilling: false,
      };
    }
  } catch (err) {
    console.error("[checkAppAccess] GraphQL error:", err);

    // If GraphQL fails in dev, grant access anyway
    if (isDev) {
      return {
        hasAccess:       true,
        isDevStore:      true,
        activePlan:      "free",
        activePlanName:  DEFAULT_PLAN.name,
        storePlan:       storePlanName,
        requiresBilling: false,
      };
    }
  }

  // STEP 3: Live store → check billing
  try {
    const billingCheck = await billing.require({
      plans:     Object.values(PLANS).map((p: any) => p.name),
      isTest:    isDev,
      onFailure: () => null,
    });

    const activeSubs = billingCheck?.appSubscriptions ?? [];

    // Priority order: advanced > pro > free
    const priorityOrder = ["advanced", "pro", "free"];
    let activePlanKey = "free";

    for (const planKey of priorityOrder) {
      const found = activeSubs.some(
        (sub: any) =>
          sub.name.toLowerCase() === PLANS[planKey].name.toLowerCase() &&
          sub.status === "ACTIVE"
      );
      if (found) { activePlanKey = planKey; break; }
    }

    // In dev, always grant access even without a subscription
    const hasAccess = activeSubs.length > 0 || isDev;

    return {
      hasAccess,
      isDevStore:      false,
      activePlan:      activePlanKey,
      activePlanName:  PLANS[activePlanKey].name,
      storePlan:       storePlanName,
      requiresBilling: !hasAccess,
    };
  } catch (err) {
    console.error("[checkAppAccess] Billing error:", err);

    // In dev, grant access even if billing check throws
    return {
      hasAccess:       isDev,
      isDevStore:      false,
      activePlan:      "free",
      activePlanName:  DEFAULT_PLAN.name,
      storePlan:       storePlanName,
      requiresBilling: !isDev,
    };
  }
}