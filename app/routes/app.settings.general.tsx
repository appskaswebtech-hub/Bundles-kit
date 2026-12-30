import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useFetcher, useLoaderData } from "@remix-run/react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { Badge, Banner, Button, Link, Page, Text, TextField } from "@shopify/polaris";
import { CheckIcon, HideIcon, ViewIcon } from "@shopify/polaris-icons";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { editorCss } from "../components/BundleEditorUI";
import { authenticate } from "../shopify.server";
import { getAppIcons } from "../utils/appIcons.server";
import {
  checkApiKey,
  getSmartSubscriptionSettings,
  saveSmartSubscriptionSettings,
} from "../utils/checkSmartSubscription.server";

const INSTALL_URL = "https://apps.shopify.com/kas-subscription";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const [icons, { apiKey }] = await Promise.all([
    getAppIcons(admin),
    getSmartSubscriptionSettings(session.shop),
  ]);
  return json({
    icons,
    appUrl: `https://admin.shopify.com/store/${session.shop.replace(".myshopify.com", "")}/apps/kas-subscription`,
    keyStatus: apiKey ? await checkApiKey(apiKey) : null,
    // The key itself never goes back to the browser.
    keyEnding: apiKey.slice(-4),
  });
};

type SaveResult = { success: boolean; message?: string; apiKeyError?: string; error?: string };

const fail = (result: Omit<SaveResult, "success">, status: number) =>
  json<SaveResult>({ success: false, ...result }, { status });

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();

  try {
    const apiKey = String(formData.get("apiKey") ?? "").trim();
    if (!apiKey) return fail({ apiKeyError: "Enter your API key." }, 400);

    const status = await checkApiKey(apiKey);
    if (status === "invalid") {
      return fail({ apiKeyError: "This key isn't valid. Copy it again from Smart Subscriptions." }, 400);
    }
    if (status === "unreachable") {
      return fail({ apiKeyError: "We couldn't reach Smart Subscriptions. Please try again in a minute." }, 502);
    }
    const saved = await getSmartSubscriptionSettings(session.shop);
    await saveSmartSubscriptionSettings(session.shop, { ...saved, apiKey });
    return json<SaveResult>({ success: true, message: "Smart Subscriptions connected" });
  } catch (err) {
    console.error("[Settings] Smart Subscriptions save failed:", err);
    return fail({ error: "Settings could not be saved. Please try again." }, 500);
  }
};

function AppIcon({ src, name }: { src: string | null; name: string }) {
  return src ? (
    <img className="ss-icon" src={src} alt={name} />
  ) : (
    <span className="ss-icon ss-icon--letter" role="img" aria-label={name}>{name[0]}</span>
  );
}

/** Own fetcher, so an error stays next to the field it belongs to. */
function KeyForm({ button, onDone, onCancel }: { button: string; onDone?: () => void; onCancel?: () => void }) {
  const { appUrl } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<SaveResult>();
  const shopify = useAppBridge();
  const [apiKey, setApiKey] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    const result = fetcher.data;
    if (!result) return;
    if (result.success) {
      shopify.toast.show(result.message ?? "Settings saved");
      onDone?.();
    } else setError(result.apiKeyError ?? result.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.data]);

  return (
    <fetcher.Form
      method="post"
      className="ss-key"
      onSubmit={(event) => {
        if (apiKey.trim()) return;
        event.preventDefault();
        setError("Enter your API key.");
      }}
    >
      <TextField
        label="API key"
        name="apiKey"
        type={visible ? "text" : "password"}
        autoComplete="off"
        placeholder="Paste your API key"
        value={apiKey}
        onChange={(value) => {
          setApiKey(value);
          setError(undefined);
        }}
        error={error}
        helpText={
          <>
            Copy it from the app. <Link url={appUrl} target="_blank">Open Smart Subscriptions</Link>
          </>
        }
        connectedRight={
          <Button
            icon={visible ? HideIcon : ViewIcon}
            onClick={() => setVisible((on) => !on)}
            accessibilityLabel={visible ? "Hide API key" : "Show API key"}
          />
        }
      />
      <div className="ss-key-buttons">
        <Button submit variant="primary" loading={fetcher.state !== "idle"}>{button}</Button>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
      </div>
    </fetcher.Form>
  );
}

function Step({
  number,
  later,
  title,
  text,
  action,
  children,
}: {
  number: number;
  later?: boolean;
  title: string;
  text: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className={`ss-step${later ? "" : " ss-step--now"}`}>
      <span className="ss-number">{number}</span>
      <div className="ss-step-body">
        <div className="ss-step-head">
          <div>
            <h3>{title}</h3>
            <Text as="p" tone="subdued">{text}</Text>
          </div>
          {action}
        </div>
        {children}
      </div>
    </li>
  );
}

const ComingSoon = () => <Badge tone="info">Coming soon</Badge>;

function ComingSoonRow({ title, text }: { title: string; text: string }) {
  return (
    <div className="ss-row">
      <div>
        <h3>{title}</h3>
        <Text as="p" tone="subdued">{text}</Text>
      </div>
      <ComingSoon />
    </div>
  );
}

export default function SmartSubscriptionsSettings() {
  const { keyStatus } = useLoaderData<typeof loader>();
  // An outage at Smart Subscriptions must not look like a lost connection.
  return keyStatus === "ok" || keyStatus === "unreachable" ? <Connected /> : <Setup />;
}

const PAGE = {
  title: "Smart Subscriptions",
  subtitle: "Connect now. Subscriptions in your bundles are coming soon.",
  backAction: { content: "Settings", url: "/app/settings" },
};

function Setup() {
  const { icons, keyStatus } = useLoaderData<typeof loader>();

  return (
    <Page {...PAGE}>
      <style dangerouslySetInnerHTML={{ __html: editorCss + pageCss }} />
      <div className="ss">
        {keyStatus === "invalid" && (
          <Banner tone="warning" title="Your API key no longer works">
            <p>Paste a new key from the Smart Subscriptions app to connect again.</p>
          </Banner>
        )}
        <div className="be-card ss-card">
          <div className="ss-top">
            <div className="ss-icons">
              <AppIcon src={icons.own} name="Bundle Kit" />
              <i aria-hidden="true" />
              <AppIcon src={icons.smartSubscriptions} name="Smart Subscriptions" />
            </div>
            <div className="ss-title">
              <h2>Connect Smart Subscriptions</h2>
              <Text as="p" tone="subdued">Get the app, then paste its API key.</Text>
            </div>
            <Badge size="large">Not connected</Badge>
          </div>
          <ol>
            <Step
              number={1}
              title="Get Smart Subscriptions"
              text="Already on your store? Go to step 2."
              action={<Button url={INSTALL_URL} target="_blank">Get the app</Button>}
            />
            <Step number={2} title="Paste your API key" text="We check the key before saving it.">
              <KeyForm button="Connect" />
            </Step>
            <Step number={3} later title="Choose where to show it" text="Bundle widgets and volume discounts." action={<ComingSoon />} />
          </ol>
        </div>
      </div>
    </Page>
  );
}

function Connected() {
  const { icons, keyStatus, keyEnding } = useLoaderData<typeof loader>();
  const [changingKey, setChangingKey] = useState(false);

  return (
    <Page {...PAGE}>
      <style dangerouslySetInnerHTML={{ __html: editorCss + pageCss }} />
      <div className="ss">
        <div className="be-card ss-card">
          <div className="ss-top">
            <AppIcon src={icons.smartSubscriptions} name="Smart Subscriptions" />
            <div className="ss-title">
              <h2>Smart Subscriptions</h2>
              <Text as="p" tone="subdued">API key ending in {keyEnding}</Text>
            </div>
            {keyStatus === "ok" ? (
              <Badge size="large" tone="success" icon={CheckIcon}>Connected</Badge>
            ) : (
              <Badge size="large">Can&apos;t check right now</Badge>
            )}
            {!changingKey && <Button onClick={() => setChangingKey(true)}>Change key</Button>}
          </div>
          {changingKey && (
            <div className="ss-change">
              <KeyForm button="Save key" onDone={() => setChangingKey(false)} onCancel={() => setChangingKey(false)} />
            </div>
          )}
          <ComingSoonRow title="Show in bundle widgets" text="Customers can choose a subscription inside the bundle." />
          <ComingSoonRow title="Show in volume discounts" text="Also show it in the volume discount widget." />
        </div>
      </div>
    </Page>
  );
}

const pageCss = `
.ss { display: grid; gap: 16px; padding-bottom: 40px; color: #303030; }
.ss-card { overflow: hidden; }
.ss .Polaris-Button--variantPrimary { background: #4b22c9; box-shadow: none; }
.ss .Polaris-Button--variantPrimary:hover { background: #3d1aa8; }
.ss h2, .ss h3 { margin: 0; color: #1a1a1f; font-weight: 650; }
.ss h2 { font-size: 16px; line-height: 22px; }
.ss h3 { font-size: 14px; line-height: 20px; }
.ss ol { margin: 0; padding: 0; list-style: none; }
.ss-top { display: flex; align-items: center; gap: 14px; padding: 22px 24px; }
.ss-title { flex: 1; min-width: 0; }
.ss-icons { display: flex; align-items: center; gap: 10px; }
.ss-icons i { width: 34px; border-top: 2px dashed #c9b9f7; }
.ss-icon { display: block; width: 52px; height: 52px; flex: none; border-radius: 12px; object-fit: cover; }
.ss-icon--letter { display: grid; place-items: center; background: #4b22c9; color: #fff; font-size: 22px; font-weight: 700; }
.ss-step { display: flex; gap: 16px; padding: 20px 24px; border-top: 1px solid #ececf0; }
.ss-step--now { background: #faf9ff; }
.ss-number { display: grid; place-items: center; width: 30px; height: 30px; flex: none; border-radius: 50%; background: #ececf0; color: #616161; font-weight: 650; }
.ss-step--now .ss-number { background: #4b22c9; color: #fff; }
.ss-step-body { flex: 1; min-width: 0; }
.ss-step-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.ss-key { display: grid; gap: 14px; max-width: 560px; }
.ss-step .ss-key { margin-top: 14px; }
.ss-key-buttons { display: flex; gap: 8px; }
.ss-change { padding: 18px 24px; border-top: 1px solid #ececf0; background: #faf9ff; }
.ss-row { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 17px 24px; border-top: 1px solid #ececf0; }
@media (max-width: 640px) {
  .ss { padding-inline: 12px; }
  .ss-top { flex-wrap: wrap; padding: 18px 16px; }
  .ss-title { flex-basis: 60%; }
  .ss-step { gap: 12px; padding: 18px 16px; }
  .ss-row, .ss-change { padding-inline: 16px; }
}
`;
