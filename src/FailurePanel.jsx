import { useState } from "react";
import { AlertTriangle, Copy, ChevronDown, ChevronUp } from "lucide-react";
import { copyText, fmtTime, useToast } from "./ui.jsx";

// Shows WHY an email failed or bounced: the specific problem, the server's own words, how to fix it,
// and a plain-text log that can be copied with one click. Used in the edit window and in the preview pane.
export default function FailurePanel({ email, to, tz, compact = false }) {
  const toast = useToast();
  const [open, setOpen] = useState(!compact);
  if (!["failed", "bounced"].includes(email.status)) return null;
  const f = email.failure;
  // emails that failed before this feature existed only have the short error text
  if (!f)
    return (
      <div className="form-err">
        {email.error || "Sending failed (no details were saved)."}
      </div>
    );
  const all = email.failures?.length ? email.failures : [f];
  const copy = async (text, msg) =>
    (await copyText(text)) ? toast(msg) : toast("Could not copy", "err");
  const addressChanged =
    !!to && !!f.recipient && to.trim().toLowerCase() !== f.recipient.toLowerCase();
  const facts = [
    ["Recipient", f.recipient],
    ["SMTP code", f.code],
    ["Status code", f.enhanced],
    ["Failed step", f.command],
    ["Remote server", f.remoteServer],
    ["Sent from", f.account],
    ["When", f.at ? fmtTime(f.at, tz) : ""],
  ].filter(([, v]) => v);
  return (
    <div className="failbox" role="alert">
      <div className="failbox-head">
        <AlertTriangle size={16} />
        <b>
          {email.status === "bounced" ? "Bounced" : "Failed to send"}: {f.title}
        </b>
        <span className="failbox-tag">
          {f.hard ? "permanent" : "may work if retried"}
        </span>
      </div>
      <p className="failbox-problem">{f.problem}</p>
      {facts.length > 0 && (
        <dl className="failbox-facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{String(v)}</dd>
            </div>
          ))}
        </dl>
      )}
      {addressChanged && (
        <div className="failbox-note">
          You changed the address after this failure. The log is for the old
          address <b>{f.recipient}</b>; press Resend to try the new one.
        </div>
      )}
      <p className="failbox-fix">
        <b>How to fix:</b> {f.fix}
      </p>
      <div className="failbox-actions">
        <button
          type="button"
          className="btn"
          onClick={() => copy(f.log, "Failure log copied")}
        >
          <Copy size={14} /> Copy log
        </button>
        {all.length > 1 && (
          <button
            type="button"
            className="btn"
            onClick={() =>
              copy(all.map((x) => x.log).join("\n\n"), "All logs copied")
            }
          >
            <Copy size={14} /> Copy all {all.length} attempts
          </button>
        )}
        <button type="button" className="btn" onClick={() => setOpen(!open)}>
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}{" "}
          {open ? "Hide" : "Show"} full log
        </button>
      </div>
      {open && (
        <pre className="failbox-log" tabIndex={0}>
          {f.log}
        </pre>
      )}
    </div>
  );
}
