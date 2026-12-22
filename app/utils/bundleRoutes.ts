import { useNavigate, useSearchParams } from "@remix-run/react";

// Single source of truth for "which editor opens this bundle". Used by the
// dashboard and the bundles list so they can't drift apart.
export function getBundleEditPath(
  bundle: { id: string; bundleType: string },
  from?: "dashboard",
) {
  let path: string;
  switch (bundle.bundleType) {
    case "STANDALONE_BUNDLE":
      path = `/app/bundles/standalone/${bundle.id}`;
      break;
    case "CLASSIC_BUNDLE":
      path = `/app/bundles/classic/${bundle.id}`;
      break;
    case "MIX_MATCH":
    case "TIERED_MIX_MATCH":
      path = `/app/bundles/mixmatch/${bundle.id}`;
      break;
    case "QUANTITY_BREAKS":
      path = `/app/bundles/${bundle.id}`;
      break;
    default:
      path = `/app/volume/bundles/${bundle.id}`;
  }
  return from ? `${path}?from=${from}` : path;
}

// Logos picked by type, so renaming the bundle doesn't lose its logo.
const LOGO_BY_BUNDLE_TYPE: Record<string, string> = {
  MIX_MATCH: "/bundle-logo/mixmatch-logo.png",
  TIERED_MIX_MATCH: "/bundle-logo/Tier mixmatch-logo.png",
};

export function getBundleLogoByType(bundleType: string | null | undefined) {
  return bundleType ? LOGO_BY_BUNDLE_TYPE[bundleType] : undefined;
}

// Back action for bundle editors: returns to the dashboard when the editor was
// opened from there (?from=dashboard), otherwise to the bundles list.
export function useBundleBackAction() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fromDashboard = searchParams.get("from") === "dashboard";
  return {
    content: fromDashboard ? "Dashboard" : "Bundles",
    onAction: () => navigate(fromDashboard ? "/app" : "/app/bundles"),
  };
}
