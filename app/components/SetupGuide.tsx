import type { ReactNode } from "react";
import { Link, useFetcher } from "@remix-run/react";
import { Button } from "@shopify/polaris";
import { useThemeWidget } from "../utils/themeWidget";
import { EDITOR_ICONS, EditorIcon } from "./BundleEditorUI";

export type SetupState = {
  hasBundle: boolean;
  themeDone: boolean;
  storeDone: boolean;
  /** Type of the newest bundle that needs a widget in the theme. */
  bundleType: string | null;
  shop: string;
};

/** Brings the guide back after it was hidden or finished. */
export function OpenSetupGuideButton() {
  const fetcher = useFetcher();
  return (
    <Button
      loading={fetcher.state !== "idle"}
      onClick={() =>
        fetcher.submit({ stepKey: "show" }, { method: "post", action: "/app/onboarding/dismiss" })
      }
    >
      Setup guide
    </Button>
  );
}

/** Home page checklist for new merchants, until everything is done or it's hidden. */
export function SetupGuide({ setup }: { setup: SetupState }) {
  const fetcher = useFetcher();
  const widget = useThemeWidget(setup.bundleType ?? undefined);
  const markDone = (stepKey: string) =>
    fetcher.submit({ stepKey }, { method: "post", action: "/app/onboarding/dismiss" });
  const doneButton = (stepKey: string) => (
    <button type="button" className="sg-link" disabled={fetcher.state !== "idle"} onClick={() => markDone(stepKey)}>
      I&apos;ve done this
    </button>
  );

  const steps: { title: string; text: string; done: boolean; actions: ReactNode }[] = [
    {
      title: "Create your first bundle",
      text: "Choose a bundle type, add your products and set the discount.",
      done: setup.hasBundle,
      actions: <Link className="sg-button" to="/app/bundles/new">Create bundle</Link>,
    },
    {
      title: "Show it on your product page",
      text: "Your theme editor opens with the bundle widget already added. Move it near the Add to cart button and press Save. You only do this one time for each bundle type.",
      done: setup.themeDone,
      actions: (
        <>
          {widget && (
            <a className="sg-button" href={widget.url} target="_blank" rel="noreferrer">Add to my theme</a>
          )}
          {doneButton("theme")}
        </>
      ),
    },
    {
      title: "Check it in your store",
      text: "Open a product that is in the bundle and make sure customers can see the offer.",
      done: setup.storeDone,
      actions: (
        <>
          <a className="sg-button" href={`https://${setup.shop}`} target="_blank" rel="noreferrer">Open my store</a>
          {doneButton("store")}
        </>
      ),
    },
  ];
  const doneCount = steps.filter((step) => step.done).length;
  const next = steps.findIndex((step) => !step.done);

  return (
    <section className="sg" aria-label="Set up BUNDLE KIT">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className="sg-head">
        <span className="sg-chip"><EditorIcon d={EDITOR_ICONS.box} /></span>
        <div className="sg-head__text">
          <h2>Set up BUNDLE KIT</h2>
          <p>Three quick things and your bundle is live</p>
        </div>
        <span className="sg-bar" aria-hidden="true">
          <i style={{ width: `${(doneCount / steps.length) * 100}%` }} />
        </span>
        <span className="sg-count">{doneCount} of {steps.length} done</span>
        <button type="button" className="sg-link" onClick={() => markDone("hidden")}>Hide</button>
      </div>
      {steps.map((step, index) => (
        <div
          key={step.title}
          className={`sg-step${step.done ? " sg-step--done" : ""}${index === next ? " sg-step--next" : ""}`}
        >
          <span className="sg-mark" role="img" aria-label={step.done ? "Done" : "Not done yet"}>
            {step.done && <EditorIcon d="M6 12.5l4 4 8-9" />}
          </span>
          <div>
            <h3>{step.title}</h3>
            {!step.done && <p>{step.text}</p>}
            {index === next && <div className="sg-actions">{step.actions}</div>}
          </div>
        </div>
      ))}
    </section>
  );
}

const css = `
.sg { margin-bottom: 20px; background: #fff; border: 1px solid #e6e6ea; border-radius: 14px; box-shadow: 0 1px 2px rgba(20, 20, 40, 0.04); overflow: hidden; color: #303030; }
.sg h2, .sg h3, .sg p { margin: 0; }
.sg h2 { font-size: 15px; font-weight: 650; }
.sg h3 { font-size: 14px; font-weight: 600; }
.sg p, .sg-count { color: #616161; font-size: 13px; }
.sg-head { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 18px 20px; }
.sg-head__text { flex: 1; min-width: 200px; }
.sg-chip { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 10px; background: #f1eefc; color: #4b22c9; }
.sg-chip svg { width: 19px; height: 19px; }
.sg-bar { width: 120px; height: 6px; border-radius: 3px; background: #ececf1; overflow: hidden; }
.sg-bar i { display: block; height: 100%; background: #4b22c9; }
.sg-step { display: flex; gap: 14px; padding: 16px 20px; border-top: 1px solid #eeeef1; }
.sg-step p { margin-top: 3px; max-width: 640px; }
.sg-step--next { background: #faf9ff; }
.sg-step--done h3 { color: #616161; }
.sg-mark { display: grid; place-items: center; flex: none; width: 22px; height: 22px; border: 1.5px solid #8a8a94; border-radius: 50%; color: #fff; }
.sg-mark svg { width: 15px; height: 15px; }
.sg-step--done .sg-mark { background: #0c7a43; border-color: #0c7a43; }
.sg-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin-top: 12px; }
.sg a.sg-button { padding: 8px 16px; border-radius: 8px; background: #4b22c9; color: #fff; font-weight: 600; text-decoration: none; }
.sg a.sg-button:hover { background: #3d1aa8; }
.sg-link { padding: 4px 0; border: 0; background: none; color: #4b22c9; font: inherit; font-weight: 550; cursor: pointer; }
.sg-link:hover { text-decoration: underline; }
.sg-link:disabled { opacity: 0.5; cursor: default; }
.sg a:focus-visible, .sg button:focus-visible { outline: 2px solid #4b22c9; outline-offset: 2px; }
`;
