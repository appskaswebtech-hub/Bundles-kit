import { useRouteLoaderData } from "@remix-run/react";

// The theme block (file in extensions/bundler-widget/blocks) that shows each bundle
// type. Standalone bundles are sold as their own product; BUNDLE_CONTENTS lists
// what is inside on that product's page.
const WIDGETS: Record<string, { block: string; name: string }> = {
  QUANTITY_BREAKS: { block: "bundler-widget", name: "quantity breaks" },
  VOLUME_DISCOUNT: { block: "volume-widget", name: "volume discount" },
  CLASSIC_BUNDLE: { block: "classic-bundle", name: "classic bundle" },
  MIX_MATCH: { block: "mix-match", name: "mix & match" },
  BUNDLE_CONTENTS: { block: "bundle-contents", name: "Bundle Contents" },
  TIERED_MIX_MATCH: { block: "mix-match", name: "mix & match" },
};

/** Theme editor link that opens a product page with this bundle type's widget added. */
export function useThemeWidget(bundleType: string | undefined) {
  const app = useRouteLoaderData("routes/app") as { apiKey?: string; shop?: string } | undefined;
  const widget = bundleType ? WIDGETS[bundleType] : undefined;
  if (!widget || !app?.apiKey || !app.shop) return null;
  return {
    name: widget.name,
    url: `https://${app.shop}/admin/themes/current/editor?template=product&addAppBlockId=${app.apiKey}/${widget.block}&target=mainSection`,
  };
}
