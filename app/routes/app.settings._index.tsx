import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import { Button, Page, Text } from "@shopify/polaris";
import type { CSSProperties, ReactNode } from "react";
import { editorCss } from "../components/BundleEditorUI";
import { getShopColors } from "../models/bundle.server";
import { authenticate } from "../shopify.server";
import { getShopPlanFromDB } from "../utils/planUtils";
import { DEFAULT_WIDGET_COLORS } from "../utils/widgetColors";
import { getWidgetColors } from "../utils/widgetColors.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  // The colors customers see right now.
  const [plan, quantity, volume, classic, mixMatch, tiered] = await Promise.all([
    getShopPlanFromDB(shop),
    getShopColors(shop, "bundler-widget"),
    getShopColors(shop, "volume-widget"),
    getWidgetColors(shop, "CLASSIC_BUNDLE"),
    getWidgetColors(shop, "MIX_MATCH"),
    getWidgetColors(shop, "TIERED_MIX_MATCH"),
  ]);
  return json({
    // Advanced is the highest plan, so there is nothing to upgrade to.
    canUpgrade: plan.key !== "advanced",
    colors: {
      quantity,
      volume,
      classic: classic ?? DEFAULT_WIDGET_COLORS,
      mixMatch: mixMatch ?? DEFAULT_WIDGET_COLORS,
      tiered: tiered ?? DEFAULT_WIDGET_COLORS,
    },
  });
};

interface Colors {
  primary_color: string;
  selected_bg: string;
  badge_bg?: string;
  badge_text: string;
  text_color: string;
  border_color: string;
  original_price_color: string;
}

const Photo = ({ name }: { name: "handbag" | "wallet" | "bottle" }) => (
  <img src={`/img/bundle-types/${name}.jpg`} alt="" />
);

const Offer = ({ label, save, price, on }: { label: string; save?: string; price: string; on?: boolean }) => (
  <div className={`st-offer${on ? " st-offer--on" : ""}`}>
    <strong>{label}</strong>
    {save && <em>Save {save}</em>}
    <strong className="st-end">{price}</strong>
  </div>
);

const Picks = ({ labels }: { labels?: boolean }) => (
  <>
    <div className="st-picks">
      <div className="st-pick st-pick--on"><Photo name="handbag" />{labels && <span>Added</span>}</div>
      <div className="st-pick st-pick--on"><Photo name="wallet" />{labels && <span>Added</span>}</div>
      <div className="st-pick"><Photo name="bottle" />{labels && <span>Add</span>}</div>
    </div>
    <div className="st-bar"><i /></div>
    <div className="st-cta">Add bundle to cart</div>
  </>
);

// `example` is a small picture of the widget in the merchant's colors; products and prices are samples.
const BUNDLES: {
  key: "classic" | "quantity" | "volume" | "mixMatch" | "tiered";
  title: string;
  path: string;
  background: string;
  example: ReactNode;
}[] = [
  {
    key: "classic",
    title: "Classic bundle",
    path: "/app/settings/colors/classic",
    background: "#fdf1e4, #f8e2cb",
    example: (
      <div className="st-box st-box--filled">
        <div className="st-heading">Get a discount!</div>
        <div className="st-pair">
          <div><Photo name="handbag" /><strong>Handbag</strong></div>
          <span className="st-plus">+</span>
          <div><Photo name="wallet" /><strong>Wallet</strong></div>
        </div>
        <div className="st-total"><strong>Total:</strong> <s>$120</s> <strong>$90</strong></div>
        <div className="st-cta">Add to cart</div>
      </div>
    ),
  },
  {
    key: "quantity",
    title: "Quantity breaks",
    path: "/app/settings/qty?widget=bundler-widget",
    background: "#eef0fd, #dcdffa",
    example: (
      <div className="st-box">
        <div className="st-heading">Buy in bulk and get a discount!</div>
        <Offer label="Buy 1" price="$20" on />
        <Offer label="Buy 2" save="10%" price="$36" />
        <Offer label="Buy 3" save="15%" price="$51" />
      </div>
    ),
  },
  {
    key: "volume",
    title: "Volume discount",
    path: "/app/settings/vol?widget=volume-widget",
    background: "#e6f5ee, #cfebdd",
    example: (
      <div className="st-box">
        <div className="st-heading">The more you buy, the more you save!</div>
        <Offer label="1 item" price="$20" on />
        <Offer label="2 to 4" save="10%" price="$18" />
        <Offer label="5 or more" save="20%" price="$16" />
      </div>
    ),
  },
  {
    key: "mixMatch",
    title: "Mix & match",
    path: "/app/settings/colors/mix-match",
    background: "#f1eefc, #e0d8fa",
    example: <div className="st-box st-box--filled"><Picks labels /></div>,
  },
  {
    key: "tiered",
    title: "Tiered mix & match",
    path: "/app/settings/colors/tiered",
    background: "#e6f2fb, #cfe4f6",
    example: (
      <div className="st-box st-box--filled">
        <div className="st-tiers"><span>Buy 2, save 10%</span><span>Buy 3, save 20%</span></div>
        <Picks />
      </div>
    ),
  },
];

const colorVars = (c: Colors) =>
  ({
    "--s-primary": c.primary_color,
    "--s-bg": c.selected_bg,
    "--s-badge": c.badge_bg,
    "--s-on": c.badge_text,
    "--s-text": c.text_color,
    "--s-border": c.border_color,
    "--s-old": c.original_price_color,
  }) as CSSProperties;

function SettingCard({
  title,
  path,
  background,
  example,
  style,
  button,
  children,
}: {
  title: string;
  path: string;
  background: string;
  example: ReactNode;
  style?: CSSProperties;
  button: string;
  children: ReactNode;
}) {
  return (
    <div className="be-card st-card">
      <div
        className="st-example"
        style={{ ...style, background: `linear-gradient(135deg, ${background})` }}
        aria-hidden="true"
      >
        {example}
      </div>
      <div className="st-text">
        <div>
          <h2>{title}</h2>
          {children}
        </div>
        <Button size="large" url={path} accessibilityLabel={`${button}: ${title}`}>{button}</Button>
      </div>
    </div>
  );
}

export default function Settings() {
  const { canUpgrade, colors } = useLoaderData<typeof loader>();

  return (
    <Page title="Settings" subtitle="Choose how your bundles look in your store.">
      <style dangerouslySetInnerHTML={{ __html: editorCss + pageCss }} />

      {canUpgrade && (
        <div className="be-card st-upgrade">
          <div>
            <h2>Unlock the full potential</h2>
            <Text as="p" tone="subdued">
              Get access to advanced customization, priority support and powerful bundle features.
            </Text>
          </div>
          <Button variant="primary" size="large" url="/app/billing">Upgrade now</Button>
        </div>
      )}

      <div className="st">
        {BUNDLES.map(({ key, ...bundle }) => {
          const c: Colors = colors[key];
          const shown = [c.primary_color, c.selected_bg, c.badge_bg ?? c.text_color, c.border_color, c.original_price_color];
          return (
            <SettingCard key={key} {...bundle} style={colorVars(c)} button="Edit look">
              <div className="st-dots" aria-hidden="true">
                {shown.map((color, i) => <i key={i} style={{ background: `linear-gradient(${color}, ${color}), #fff` }} />)}
              </div>
            </SettingCard>
          );
        })}
        <SettingCard
          title="General settings"
          path="/app/settings/general"
          background="#f3f3f6, #e6e6ec"
          button="Open"
          example={
            <div className="st-box st-options">
              <div><strong>Subscriptions</strong><i className="st-on" /></div>
              <div><strong>App options</strong><i /></div>
            </div>
          }
        >
          <Text as="p" tone="subdued">Subscriptions and app options</Text>
        </SettingCard>
      </div>
    </Page>
  );
}

const pageCss = `
.st { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; padding-bottom: 40px; color: #303030; }
.st-card { display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
.st-card h2, .st-upgrade h2 { margin: 0; color: #1a1a1f; font-size: 16px; line-height: 22px; font-weight: 650; }
.st-example { display: grid; place-items: center; height: 250px; padding: 0 16px; font-size: 12.5px; line-height: 17px; }
.st-example img { display: block; width: 100%; object-fit: cover; }
.st-box { box-sizing: border-box; width: 100%; max-width: 290px; padding: 14px; border-radius: 12px; background: #fff; color: var(--s-text, #303030); box-shadow: 0 6px 18px rgba(50, 30, 120, 0.1); }
.st-box--filled { background: var(--s-bg, #fff); }
.st-heading { margin-bottom: 9px; font-size: 13px; font-weight: 700; text-align: center; }
.st-offer { display: flex; align-items: center; gap: 7px; padding: 9px 10px; border: 1px solid var(--s-border); border-radius: 8px; background: var(--s-bg); }
.st-offer + .st-offer { margin-top: 6px; }
.st-offer::before { content: ""; box-sizing: border-box; width: 15px; height: 15px; flex: none; border: 1.5px solid #c3c7cc; border-radius: 50%; background: #fff; }
.st-offer--on::before { border: 5px solid var(--s-primary); }
.st-offer em { padding: 1px 6px; border-radius: 4px; background: var(--s-badge); color: var(--s-on); font-size: 10.5px; font-style: normal; font-weight: 700; white-space: nowrap; }
.st-end { margin-left: auto; }
.st-pair { position: relative; display: flex; gap: 10px; text-align: center; }
.st-pair > div { flex: 1; min-width: 0; }
.st-pair img { height: 84px; margin-bottom: 4px; border-radius: 7px; }
.st-plus { position: absolute; top: 32px; left: calc(50% - 10px); width: 20px; height: 20px; border-radius: 50%; background: var(--s-primary); color: var(--s-on); font-weight: 700; line-height: 19px; }
.st-total { margin-top: 6px; text-align: center; }
.st-total s { color: var(--s-old); }
.st-cta { margin-top: 9px; padding: 8px; border-radius: 20px; background: var(--s-primary); color: var(--s-on); font-weight: 650; text-align: center; }
.st-tiers { display: flex; justify-content: center; gap: 6px; margin-bottom: 9px; font-size: 10.5px; font-weight: 650; white-space: nowrap; }
.st-tiers span { padding: 1px 9px; border: 1px solid var(--s-primary); border-radius: 12px; color: var(--s-primary); }
.st-tiers span:first-child { background: var(--s-primary); color: var(--s-on); }
.st-picks { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; text-align: center; }
.st-pick { padding: 4px; border: 1.5px solid var(--s-border); border-radius: 9px; }
.st-pick img { height: 56px; border-radius: 6px; }
.st-pick span { display: block; margin-top: 5px; border-radius: 9px; background: #f1f1f4; color: #303030; font-size: 11px; font-weight: 600; }
.st-pick--on { border-color: var(--s-primary); }
.st-pick--on span { background: var(--s-primary); color: var(--s-on); }
.st-bar { height: 5px; margin-top: 10px; border-radius: 3px; background: #ebebee; overflow: hidden; }
.st-bar i { display: block; width: 66%; height: 100%; background: var(--s-primary); }
.st-options { padding: 4px 16px; }
.st-options > div { display: flex; align-items: center; justify-content: space-between; padding: 13px 0; }
.st-options > div + div { border-top: 1px solid #ececf0; }
.st-options i { display: flex; box-sizing: border-box; width: 32px; height: 19px; padding: 2px; border-radius: 10px; background: #cfcfd6; }
.st-options i::before { content: ""; width: 15px; height: 15px; border-radius: 50%; background: #fff; }
.st-options .st-on { justify-content: flex-end; background: #4b22c9; }
.st-text { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex: 1; padding: 15px 18px; }
.st-dots { display: flex; margin-top: 8px; }
.st-dots i { box-sizing: border-box; width: 24px; height: 24px; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 0 1px #d9d9df; }
.st-dots i + i { margin-left: -5px; }
.st-upgrade { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 18px; padding: 16px 18px; }
.st-upgrade .Polaris-Button--variantPrimary { background: #4b22c9; box-shadow: none; }
.st-upgrade .Polaris-Button--variantPrimary:hover { background: #3f1cab; }
@media (max-width: 1000px) {
  .st { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .st { grid-template-columns: minmax(0, 1fr); padding: 0 12px 40px; }
  .st-upgrade { flex-wrap: wrap; margin-inline: 12px; }
}
`;
