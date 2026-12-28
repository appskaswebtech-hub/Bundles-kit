import { useLocation } from "@remix-run/react";
import { useEffect, useRef, useState } from "react";
import { SUPPORT_EMAIL, supportMailto } from "../utils/support";

const line = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};
const MailSvg = () => (
  <svg {...line}>
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <path d="M4 7.5l8 6 8-6" />
  </svg>
);
const CloseSvg = () => (
  <svg {...line}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/** Copies text; the old way is used where the browser blocks the clipboard inside Shopify admin. */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    return copied;
  }
}

/** Round help button in the bottom right corner of every page. */
export function EmailSupport({ shop, plan }: { shop: string; plan: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      {/* Keeps the end of the page clear of the button. */}
      <div className="es-space" />
      <div className="es" ref={root}>
        {open && (
          <section className="es-box" id="es-box" aria-label="Email support">
            <div className="es-head">
              <span className="es-icon"><MailSvg /></span>
              <h2>Need help?</h2>
              <button type="button" className="es-close" aria-label="Close" onClick={() => setOpen(false)}>
                <CloseSvg />
              </button>
            </div>
            <p>Send us an email and our team will help you. Your store name and plan are filled in for you.</p>
            <div className="es-address">
              <span>{SUPPORT_EMAIL}</span>
              <button type="button" onClick={async () => setCopied(await copyText(SUPPORT_EMAIL))}>
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <a className="es-send" href={supportMailto(shop, plan)} target="_blank" rel="noreferrer">
              Email support
            </a>
          </section>
        )}
        <button
          ref={button}
          type="button"
          className="es-button"
          aria-label={open ? "Close email support" : "Email support"}
          title={open ? undefined : "Email support"}
          aria-expanded={open}
          aria-controls={open ? "es-box" : undefined}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <CloseSvg /> : <MailSvg />}
        </button>
      </div>
    </>
  );
}

// Sits under Polaris menus (400) and popups (500+), so it never covers them.
const css = `
.es-space { height: 72px; }
.es { position: fixed; right: 24px; bottom: 24px; z-index: 390; font-size: 14px; line-height: 1.45; color: #1e1b4b; }
.es button { font: inherit; border: 0; cursor: pointer; }
.es svg { display: block; width: 20px; height: 20px; }
.es-button { width: 54px; height: 54px; padding: 0; border-radius: 50%; display: grid; place-items: center; background: #5b2be0; color: #fff; box-shadow: 0 6px 18px rgba(48, 20, 130, .28); }
.es-button:hover, .es-send:hover { background: #4a1fd0; }
.es-button svg { width: 24px; height: 24px; }
.es :focus-visible { outline: 3px solid #b9a4f5; outline-offset: 2px; }
.es-box { position: absolute; right: 0; bottom: 68px; width: min(320px, calc(100vw - 32px)); box-sizing: border-box; padding: 18px; background: #fff; border: 1px solid #e6e3f1; border-radius: 14px; box-shadow: 0 14px 40px rgba(30, 27, 75, .18); }
.es-head { display: flex; align-items: center; gap: 11px; }
.es-head h2 { margin: 0; font-size: 16px; font-weight: 700; }
.es-icon { width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; background: #efeafd; color: #5b2be0; }
.es-close { margin-left: auto; padding: 6px; border-radius: 8px; background: none; color: #6b6880; }
.es-close:hover { background: #f3f1fa; }
.es-close svg { width: 16px; height: 16px; }
.es-box p { margin: 12px 0; color: #55526b; }
.es-address { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 12px; border-radius: 9px; background: #f7f6fb; font-size: 13px; }
.es-address span { min-width: 0; overflow-wrap: anywhere; user-select: text; }
.es-address button { padding: 0; background: none; color: #5b2be0; font-weight: 650; }
.es-send { display: block; margin-top: 12px; padding: 10px; border-radius: 9px; background: #5b2be0; color: #fff; font-weight: 650; text-align: center; text-decoration: none; }
@media (max-width: 480px) { .es { right: 16px; bottom: 16px; } }
`;
