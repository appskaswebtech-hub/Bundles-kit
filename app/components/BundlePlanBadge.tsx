import { Badge, Tooltip } from "@shopify/polaris";

const PLANS = {
  free: { label: "Free", tone: undefined },
  pro: { label: "Pro", tone: "info" },
  advanced: { label: "Advanced", tone: "magic" },
} as const;

/** Plan a bundle was created on. Shows nothing when it isn't known. */
export function BundlePlanBadge({ plan }: { plan?: keyof typeof PLANS }) {
  if (!plan) return null;
  const { label, tone } = PLANS[plan];
  return (
    <Tooltip content={`Created on the ${label} plan`}>
      <Badge tone={tone}>{label}</Badge>
    </Tooltip>
  );
}
