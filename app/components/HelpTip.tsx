import { Tooltip } from "@shopify/polaris";
import "./helpTip.css";

/** Small "?" that explains a setting when the merchant points at it or taps it. */
export function HelpTip({ text }: { text: string }) {
  return (
    <Tooltip content={text} width="wide" preferredPosition="above">
      <span className="help-tip" tabIndex={0} role="img" aria-label="Help">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.6c-.7.3-1 .8-1 1.6M12 16.6h.01" />
        </svg>
      </span>
    </Tooltip>
  );
}
