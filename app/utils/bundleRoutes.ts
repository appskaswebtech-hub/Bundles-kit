import { useEffect } from "react";
import { useNavigate, useSearchParams } from "@remix-run/react";

// Used in place of an id in the editor URLs for a bundle that isn't saved yet.
export const NEW_BUNDLE_ID = "create";

// Editor page for a bundle that will only be created on its first save.
export function getNewBundlePath(bundleType: string) {
  const path = getBundleEditPath({ id: NEW_BUNDLE_ID, bundleType });
  // One editor serves both mix & match types, so tell it which one.
  return bundleType === "TIERED_MIX_MATCH" ? `${path}?type=${bundleType}` : path;
}

type SaveResult = {
  createdPath?: string;
  nameError?: { name: string; message: string };
};

// After the first save, switch from the "new bundle" URL to the bundle's own.
export function useOpenCreatedBundle(actionData: SaveResult | undefined) {
  const navigate = useNavigate();
  const createdPath = actionData?.createdPath;
  useEffect(() => {
    if (createdPath) navigate(createdPath, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createdPath]);
}

// Error under the name field, until the merchant changes the rejected name.
export function getNameFieldError(actionData: SaveResult | undefined, name: string) {
  const nameError = actionData?.nameError;
  return nameError && nameError.name === name.trim() ? nameError.message : undefined;
}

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
  CLASSIC_BUNDLE: "/bundle-logo/Classic-bundle.png",
  QUANTITY_BREAKS: "/bundle-logo/Quantity-break.png",
  VOLUME_DISCOUNT: "/bundle-logo/Volume-discount.png",
  STANDALONE_BUNDLE: "/bundle-logo/Standalone-bundle.png",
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
