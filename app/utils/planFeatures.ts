/** Bundle types that need the Pro plan or higher. The others are on every plan. */
const PRO_BUNDLE_TYPES = ["STANDALONE_BUNDLE", "MIX_MATCH", "TIERED_MIX_MATCH"];

const ORDER = ["free", "pro", "advanced"];

/** Whether a plan includes everything of `needed`. No plan chosen yet counts as Free. */
export const planIncludes = (plan: string | null | undefined, needed: "pro" | "advanced") =>
  ORDER.indexOf(plan ?? "free") >= ORDER.indexOf(needed);

/** Whether bundles of this type can be created and active on the plan. Paused ones can still be edited. */
export const canCreateType = (plan: string | null | undefined, bundleType: string) =>
  !PRO_BUNDLE_TYPES.includes(bundleType) || planIncludes(plan, "pro");

/** The active bundles a plan keeps on after switching to it: its own types only, oldest first. */
export const bundlesKept = <T extends { bundleType: string }>(plan: string, limit: number, oldestFirst: T[]) =>
  oldestFirst.filter((b) => canCreateType(plan, b.bundleType)).slice(0, limit);

export const COMBINATIONS_LOCKED =
  "Upgrade to choose whether your bundle discount stacks with product, order, or shipping discounts.";
