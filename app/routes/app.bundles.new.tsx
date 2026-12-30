import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import { useState, type ReactNode } from "react";
import { Badge, Button, Card, EmptyState, Page, Text } from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { canAddBundle, getShopPlanFromDB } from "../utils/planUtils";
import { canCreateType } from "../utils/planFeatures";
import { getNewBundlePath } from "../utils/bundleRoutes";
import { EditorIcon, EDITOR_ICONS, editorCss } from "../components/BundleEditorUI";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const access = await canAddBundle(session.shop);
  const { key: plan } = await getShopPlanFromDB(session.shop);
  return json({ access, plan });
};

const PHOTOS = "/img/bundle-types";

const Photo = ({ name }: { name: "handbag" | "wallet" | "bottle" }) => (
  <img src={`${PHOTOS}/${name}.jpg`} alt="" />
);

const Offer = ({ label, save, price, on }: { label: string; save?: string; price: string; on?: boolean }) => (
  <div className={`bn-offer${on ? " bn-offer--on" : ""}`}>
    <strong>{label}</strong>
    {save && <span className="be-save">Save {save}</span>}
    <strong className="bn-end">{price}</strong>
  </div>
);

// `example` is a small picture of what customers see; all names and prices are samples.
const BUNDLE_TYPES: {
  type: string;
  label: string;
  description: string;
  colors: string;
  badge?: "Popular" | "NEW!";
  example: ReactNode;
}[] = [
  {
    type: "CLASSIC_BUNDLE",
    label: "Classic bundle",
    description: "A fixed set of products at a lower price",
    colors: "#fdf1e4, #f8e2cb",
    badge: "Popular",
    example: <img className="bn-picture" src={`${PHOTOS}/classic.jpg`} alt="" />,
  },
  {
    type: "QUANTITY_BREAKS",
    label: "Quantity breaks",
    description: "Buy 2 or 3 of a product and pay less",
    colors: "#eef0fd, #dcdffa",
    badge: "NEW!",
    example: (
      <div className="bn-box bn-box--choices">
        <div className="bn-heading">Buy in bulk and get a discount!</div>
        <Offer label="Buy 1" price="$20.00" on />
        <Offer label="Buy 2" save="10%" price="$36.00" />
        <Offer label="Buy 3" save="15%" price="$51.00" />
        <div className="bn-subscribe">
          <i />
          Subscribe &amp; Save
          <EditorIcon d={EDITOR_ICONS.repeat} />
        </div>
      </div>
    ),
  },
  {
    type: "VOLUME_DISCOUNT",
    label: "Volume discount",
    description: "A lower price for each item in bigger orders",
    colors: "#e6f5ee, #cfebdd",
    example: (
      <div className="bn-box">
        <div className="bn-heading">The more you buy, the more you save!</div>
        <div className="bn-product">
          <Photo name="bottle" />
          <div>
            <strong>Water bottle</strong>
            <div className="bn-muted">$20.00 each</div>
          </div>
        </div>
        <Offer label="2 to 4 items" save="10%" price="$18.00" />
        <Offer label="5 or more" save="20%" price="$16.00" />
      </div>
    ),
  },
  {
    type: "STANDALONE_BUNDLE",
    label: "Standalone bundle",
    description: "Several products sold as one new product",
    colors: "#fbecef, #f5d8de",
    badge: "NEW!",
    example: (
      <div className="bn-box bn-set">
        <Photo name="handbag" />
        <div>
          <strong>Leather gift set</strong>
          <div><strong>$90.00</strong> <s>$120.00</s></div>
          <div className="bn-muted">Handbag<br />Wallet</div>
          <div className="bn-cart">Add to cart</div>
        </div>
      </div>
    ),
  },
  {
    type: "MIX_MATCH",
    label: "Mix & match",
    description: "Customers pick products from your list",
    colors: "#f1eefc, #e0d8fa",
    badge: "NEW!",
    example: (
      <div className="bn-box">
        <div className="bn-picks">
          <div className="bn-pick bn-pick--on"><Photo name="handbag" /><strong>Handbag</strong><span>Added</span></div>
          <div className="bn-pick bn-pick--on"><Photo name="wallet" /><strong>Wallet</strong><span>Added</span></div>
          <div className="bn-pick"><Photo name="bottle" /><strong>Bottle</strong><span>Add</span></div>
        </div>
        <div className="bn-bar"><span /></div>
        <div className="bn-center">Add 1 more to get 15% off</div>
      </div>
    ),
  },
  {
    type: "TIERED_MIX_MATCH",
    label: "Tiered mix & match",
    description: "The more they pick, the bigger the discount",
    colors: "#e6f2fb, #cfe4f6",
    badge: "NEW!",
    example: (
      <div className="bn-box bn-steps">
        <div><strong>10% off</strong><i style={{ height: 43, opacity: 0.45 }} /><span className="bn-muted">2 items</span></div>
        <div><strong>15% off</strong><i style={{ height: 76, opacity: 0.7 }} /><span className="bn-muted">3 items</span></div>
        <div><strong>25% off</strong><i style={{ height: 116 }} /><span className="bn-muted">5 items</span></div>
      </div>
    ),
  },
];

export default function BundlesNew() {
  const navigate = useNavigate();
  const { access, plan } = useLoaderData<typeof loader>();
  const [selected, setSelected] = useState<string | null>(null);

  const handleSelect = (bundleType: string) => {
    setSelected(bundleType);
    // Nothing is created here — the bundle is created when it is first saved.
    navigate(getNewBundlePath(bundleType));
  };

  if (!access.canAdd) {
    return (
      <Page
        title="Choose a bundle type"
        backAction={{ content: "Back", onAction: () => navigate("/app/bundles") }}
      >
        <Card>
          <EmptyState
            heading={`You've reached your ${access.planLabel} plan limit`}
            action={{ content: "Upgrade plan", onAction: () => navigate("/app/billing") }}
            image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
          >
            <p>
              Your current plan allows {access.limit} active bundle
              {access.limit === 1 ? "" : "s"}, and you already have{" "}
              {access.current}. Pause a bundle or upgrade to create more.
            </p>
          </EmptyState>
        </Card>
      </Page>
    );
  }

  return (
    <Page
      title="Choose a bundle type"
      subtitle="Pick how customers will save. You can change the details on the next page."
      backAction={{ content: "Back", onAction: () => navigate("/app/bundles") }}
    >
      <style dangerouslySetInnerHTML={{ __html: editorCss + pageCss }} />
      <div className="bn">
        {BUNDLE_TYPES.map((bt) => {
          const locked = !canCreateType(plan, bt.type);
          return (
          <div className="be-card bn-card" key={bt.type}>
            <div
              className="bn-example"
              style={{ background: `linear-gradient(135deg, ${bt.colors})` }}
              aria-hidden="true"
            >
              {bt.example}
            </div>
            <div className="bn-text">
              <div className="bn-name">
                <h2>{bt.label}</h2>
                {locked ? (
                  <span className="bn-lock"><EditorIcon d={EDITOR_ICONS.lock} />Pro plan</span>
                ) : (
                  bt.badge && <Badge tone={bt.badge === "Popular" ? "success" : "info"}>{bt.badge}</Badge>
                )}
              </div>
              <Text as="p" tone="subdued">{bt.description}</Text>
              <div className="bn-select">
                {locked ? (
                  <button
                    type="button"
                    className="bn-upgrade"
                    aria-label={`Upgrade to Pro to use ${bt.label}`}
                    onClick={() => navigate("/app/billing")}
                  >
                    Upgrade to Pro
                  </button>
                ) : (
                  <Button
                    size="large"
                    fullWidth
                    loading={selected === bt.type}
                    accessibilityLabel={`Select ${bt.label}`}
                    onClick={() => handleSelect(bt.type)}
                  >
                    Select
                  </Button>
                )}
              </div>
            </div>
          </div>
          );
        })}
      </div>
    </Page>
  );
}

const pageCss = `
.bn { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; color: #303030; }
.bn-card { display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
.bn-example { display: grid; place-items: center; height: 312px; padding: 0 16px; font-size: 13px; line-height: 19px; }
.bn-example img { display: block; object-fit: cover; }
.bn-picture { height: 280px; max-width: 100%; border-radius: 11px; box-shadow: 0 6px 18px rgba(50, 30, 120, 0.1); }
.bn-box { box-sizing: border-box; width: 100%; max-width: 302px; padding: 16px; border-radius: 12px; background: #fff; box-shadow: 0 6px 18px rgba(50, 30, 120, 0.1); }
.bn-muted { color: #616161; }
.bn-end { margin-left: auto; }
.bn-offer { display: flex; align-items: center; gap: 8px; padding: 12px 11px; border: 1px solid #e1e1e7; border-radius: 9px; }
.bn-offer + .bn-offer { margin-top: 9px; }
.bn-offer .be-save { font-size: 12px; line-height: 17px; padding: 1px 7px; }
.bn-box--choices .bn-offer::before { content: ""; box-sizing: border-box; width: 16px; height: 16px; flex: none; border: 1.5px solid #a5a5ae; border-radius: 50%; }
.bn-offer--on { border-color: #4b22c9; background: #f8f6ff; }
.bn-box--choices .bn-offer--on::before { border: 5px solid #4b22c9; }
.bn-heading { margin-bottom: 10px; font-weight: 700; text-align: center; }
.bn-box--choices .bn-offer { padding-block: 9px; }
.bn-box--choices .bn-offer + .bn-offer { margin-top: 7px; }
.bn-subscribe { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding: 9px 11px; border: 1px dashed #b9aee6; border-radius: 9px; background: #faf9ff; font-weight: 600; }
.bn-subscribe i { box-sizing: border-box; width: 16px; height: 16px; border: 1.5px solid #a5a5ae; border-radius: 4px; background: #fff; }
.bn-subscribe svg { width: 17px; height: 17px; margin-left: auto; color: #4b22c9; }
.bn-product { display: flex; align-items: center; gap: 11px; margin-bottom: 11px; }
.bn-product img { width: 49px; height: 49px; border-radius: 9px; }
.bn-set { display: flex; gap: 15px; }
.bn-set img { width: 125px; height: 168px; flex: none; border-radius: 9px; }
.bn-set > div { display: grid; align-content: start; gap: 5px; flex: 1; min-width: 0; }
.bn-set s { color: #616161; }
.bn-cart { margin-top: 10px; padding: 7px 4px; border-radius: 8px; background: #1f1f24; color: #fff; font-weight: 600; text-align: center; }
.bn-picks { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; text-align: center; }
.bn-pick { padding: 5px; border: 1.5px solid #e1e1e7; border-radius: 10px; }
.bn-pick--on { border-color: #4b22c9; }
.bn-pick img { width: 100%; height: 80px; border-radius: 7px; }
.bn-pick strong { display: block; margin: 3px 0; }
.bn-pick span { display: block; border-radius: 10px; background: #f1f1f4; font-size: 12px; font-weight: 600; }
.bn-pick--on span { background: #4b22c9; color: #fff; }
.bn-bar { height: 5px; margin: 13px 0 7px; border-radius: 3px; background: #ebebee; overflow: hidden; }
.bn-bar span { display: block; width: 66%; height: 100%; background: #4b22c9; }
.bn-center { text-align: center; }
.bn-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: end; gap: 13px; text-align: center; }
.bn-steps i { display: block; margin: 5px 0; border-radius: 8px 8px 3px 3px; background: #4b22c9; }
.bn-text { display: flex; flex-direction: column; flex: 1; padding: 16px 18px 18px; }
.bn-name { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.bn-name h2 { margin: 0; color: #1a1a1f; font-size: 18px; line-height: 24px; font-weight: 700; letter-spacing: -0.2px; }
.bn-select { margin-top: auto; padding-top: 14px; }
.bn-lock { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 8px; background: #efeafd; color: #4a1fd0; font-size: 12px; line-height: 16px; font-weight: 550; white-space: nowrap; }
.bn-lock svg { width: 13px; height: 13px; }
.bn-upgrade { width: 100%; height: 36px; border: 1px solid #c9b9f7; border-radius: 8px; background: #faf8ff; color: #4a1fd0; font: inherit; font-weight: 600; cursor: pointer; }
.bn-upgrade:hover { background: #f1ebff; }
.bn-upgrade:focus-visible { outline: 2px solid #4a1fd0; outline-offset: 2px; }
@media (max-width: 1000px) {
  .bn { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .bn { grid-template-columns: minmax(0, 1fr); padding: 0 12px; }
}
`;
