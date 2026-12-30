import { useNavigate } from "@remix-run/react";
import { PLANS } from "../config/plans";
import { EditorIcon, EDITOR_ICONS } from "./BundleEditorUI";

/** On Home in place of the sales cards, for plans without analytics. */
export function SalesLocked() {
  const navigate = useNavigate();
  return (
    <section className="sl" aria-label="Bundle sales">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className="sl-text">
        <h2>See how your bundles are selling</h2>
        <ul>
          {["Orders and revenue from bundles", "Bundle order rate", "Your top performing bundle"].map((line) => (
            <li key={line}><EditorIcon d={EDITOR_ICONS.check} />{line}</li>
          ))}
        </ul>
        <div className="sl-buy">
          <button type="button" onClick={() => navigate("/app/billing")}>Upgrade to Advanced</button>
          <span>${PLANS.advanced.price} / month</span>
        </div>
      </div>
      <svg className="sl-chart" viewBox="0 0 300 150" aria-hidden="true">
        <path d="M0 130C50 120 70 95 110 98S170 60 205 58S265 25 300 14V150H0Z" fill="#5b2be0" opacity=".1" />
        <path d="M0 130C50 120 70 95 110 98S170 60 205 58S265 25 300 14" fill="none" stroke="#5b2be0" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </section>
  );
}

const css = `
.sl { grid-column: span 2; display: flex; align-items: center; gap: 30px; min-width: 0; box-sizing: border-box; padding: 28px 34px; border: 1px solid #e4e2ee; border-radius: 12px; background: linear-gradient(120deg, #fff 40%, #f4f0ff); box-shadow: 0 1px 2px rgba(20, 20, 40, .05); color: #1e1b2e; }
.sl-text { flex: 1; min-width: 0; }
.sl h2 { margin: 0; font-size: 18px; line-height: 24px; font-weight: 700; }
.sl ul { margin: 10px 0 0; padding: 0; list-style: none; }
.sl li { display: flex; align-items: center; gap: 8px; margin-top: 7px; font-size: 14px; }
.sl li svg { width: 17px; height: 17px; flex-shrink: 0; color: #5b2be0; }
.sl-buy { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-top: 18px; }
.sl-buy button { padding: 10px 18px; border: 0; border-radius: 9px; background: #5b2be0; color: #fff; font: inherit; font-size: 14px; font-weight: 650; cursor: pointer; }
.sl-buy button:hover { background: #4a1fd0; }
.sl-buy button:focus-visible { outline: 3px solid #b9a4f5; outline-offset: 2px; }
.sl-buy span { color: #616075; }
.sl-chart { width: 40%; max-width: 300px; flex-shrink: 0; }
@media (max-width: 900px) { .sl { padding: 22px 20px; } .sl-chart { display: none; } }
@media (max-width: 760px) { .sl { grid-column: auto; } }
`;
