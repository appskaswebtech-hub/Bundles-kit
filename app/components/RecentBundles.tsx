import { Link, useNavigate } from "@remix-run/react";
import { Badge, Button } from "@shopify/polaris";
import { PlusIcon } from "@shopify/polaris-icons";
import type { ComponentProps } from "react";
import { BUNDLE_TYPES, EditorIcon, EDITOR_ICONS } from "./BundleEditorUI";
import { BundlePlanBadge } from "./BundlePlanBadge";
import { getBundleEditPath } from "../utils/bundleRoutes";
import { bundleSummary } from "../utils/bundleSummary";

type RecentBundle = Parameters<typeof bundleSummary>[0] & {
  id: string;
  name: string;
  status: string;
};

/** Newest bundles, on the Home page. */
export function RecentBundles({
  bundles,
  plans,
}: {
  bundles: RecentBundle[];
  plans: Record<string, ComponentProps<typeof BundlePlanBadge>["plan"]>;
}) {
  const navigate = useNavigate();
  return (
    <section className="rb" aria-labelledby="rb-title">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className="rb-head">
        <h2 id="rb-title">Recent bundles</h2>
        {bundles.length > 0 && <Link to="/app/bundles">View all bundles</Link>}
      </div>

      {bundles.length === 0 ? (
        <div className="rb-empty">
          <span className="rb-chip"><EditorIcon d={EDITOR_ICONS.box} /></span>
          <h3>No bundles yet</h3>
          <p>Create your first bundle and it will show here.</p>
          <Button variant="primary" size="large" icon={PlusIcon} onClick={() => navigate("/app/bundles/new")}>
            Create bundle
          </Button>
        </div>
      ) : (
        bundles.map((bundle) => {
          const type = BUNDLE_TYPES[bundle.bundleType] ?? BUNDLE_TYPES.VOLUME_DISCOUNT;
          const active = bundle.status === "ACTIVE";
          return (
            <Link key={bundle.id} to={getBundleEditPath(bundle, "dashboard")} className="rb-row">
              <span className="rb-chip"><EditorIcon d={type.icon} /></span>
              <span className="rb-name">
                <span>
                  <strong>{bundle.name}</strong>
                  <BundlePlanBadge plan={plans[bundle.id]} />
                </span>
                <span className="rb-muted">{bundleSummary(bundle)}</span>
              </span>
              <span className="rb-type rb-muted">{type.label}</span>
              <span>
                <Badge tone={active ? "success" : "warning"}>{active ? "Active" : "Paused"}</Badge>
              </span>
              <span className="rb-arrow"><EditorIcon d={EDITOR_ICONS.chevron} /></span>
            </Link>
          );
        })
      )}
    </section>
  );
}

const css = `
.rb { overflow: hidden; border-radius: 12px; background: #fff; box-shadow: var(--p-shadow-100), inset 0 0 0 1px #e6e6ea; font-size: 14px; line-height: 20px; color: #303030; }
.rb-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 18px 20px; border-bottom: 1px solid #eeeef1; }
.rb-head h2 { margin: 0; font-size: 15px; font-weight: 650; }
.rb-head a { font-weight: 600; color: #4b22c9; text-decoration: none; }
.rb-head a:hover { text-decoration: underline; }
.rb-chip { display: grid; place-items: center; width: 38px; height: 38px; flex-shrink: 0; border-radius: 10px; background: #f1eefc; color: #4b22c9; }
.rb-chip svg { width: 19px; height: 19px; }
.rb-empty { padding: 40px 20px 44px; text-align: center; }
.rb-empty .rb-chip { width: 56px; height: 56px; margin: 0 auto 14px; border-radius: 16px; }
.rb-empty .rb-chip svg { width: 26px; height: 26px; }
.rb-empty h3 { margin: 0 0 4px; font-size: 16px; line-height: 24px; font-weight: 600; }
.rb-empty p { margin: 0 0 18px; color: #616161; }
.rb-empty .Polaris-Button { padding: 10px 18px; background: #4b22c9; box-shadow: none; }
.rb-empty .Polaris-Button:hover { background: #3d1aa8; }
.rb-row { display: grid; grid-template-columns: 38px minmax(0, 1fr) 180px 90px 20px; gap: 14px; align-items: center; padding: 14px 20px; color: inherit; text-decoration: none; }
.rb-row + .rb-row { border-top: 1px solid #eeeef1; }
.rb-row:hover { background: #fafafb; }
.rb-row:focus-visible { outline: 2px solid #4b22c9; outline-offset: -2px; }
.rb-name { overflow-wrap: anywhere; }
.rb-name > span:first-child { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; }
.rb-name strong { font-weight: 600; }
.rb-muted { font-size: 13px; color: #616161; }
.rb-arrow { display: flex; color: #8a8a8a; }
.rb-arrow svg { width: 18px; height: 18px; }
@media (max-width: 600px) {
  .rb-row { grid-template-columns: 38px minmax(0, 1fr) auto 18px; gap: 12px; padding: 14px 16px; }
  .rb-type { display: none; }
}
`;
