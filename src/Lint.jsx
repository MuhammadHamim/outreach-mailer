import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ShieldCheck, XCircle } from "lucide-react";

// Issues of ONE email (used while typing in the compose window).
export function LintIssues({ issues }) {
  if (!issues) return null;
  const err = issues.filter((i) => i.level === "error"),
    warn = issues.filter((i) => i.level !== "error");
  if (!issues.length)
    return (
      <div className="lint ok">
        <CheckCircle2 size={15} /> Looks good. No problems found.
      </div>
    );
  return (
    <div className={`lint ${err.length ? "bad" : "warn"}`} role="status">
      <div className="lint-title">
        <ShieldCheck size={15} /> Before you send
        <span className="muted small">
          {err.length ? `${err.length} must be fixed` : ""}
          {err.length && warn.length ? " · " : ""}
          {warn.length ? `${warn.length} to check` : ""}
        </span>
      </div>
      <ul>
        {[...err, ...warn].map((i) => (
          <li key={i.code + i.msg} className={i.level}>
            {i.level === "error" ? <XCircle size={14} /> : <AlertTriangle size={14} />}
            <span>{i.msg}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Summary for MANY emails (used in the schedule window).
export function LintSummary({ lint, force, onForce }) {
  const [open, setOpen] = useState(false);
  if (!lint) return null;
  const tone = lint.withErrors ? "bad" : lint.warnings ? "warn" : "ok";
  if (!lint.errors && !lint.warnings)
    return (
      <div className="lint ok">
        <CheckCircle2 size={15} /> Pre-send check: all {lint.total} email{lint.total === 1 ? "" : "s"} look good.
      </div>
    );
  return (
    <div className={`lint ${tone}`} role="status">
      <button type="button" className="lint-title as-btn" onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <ShieldCheck size={15} /> Pre-send check
        <span className="muted small">
          {lint.withErrors ? `${lint.withErrors} email${lint.withErrors === 1 ? "" : "s"} must be fixed` : ""}
          {lint.withErrors && lint.warnings ? " · " : ""}
          {lint.warnings ? `${lint.warnings} warning${lint.warnings === 1 ? "" : "s"}` : ""}
          {` · ${lint.clean} of ${lint.total} clean`}
        </span>
      </button>
      {(open || lint.withErrors > 0) && (
        <ul className="lint-rows">
          {lint.emails.slice(0, open ? 40 : 4).map((r) => (
            <li key={r.id}>
              <b>{r.toName || r.to}</b>
              <ul>
                {r.issues.map((i) => (
                  <li key={i.code + i.msg} className={i.level}>
                    {i.level === "error" ? <XCircle size={13} /> : <AlertTriangle size={13} />}
                    <span>{i.msg}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
          {!open && lint.emails.length > 4 && (
            <li className="muted small">…and {lint.emails.length - 4} more (click to expand)</li>
          )}
        </ul>
      )}
      {lint.withErrors > 0 && (
        <>
          <p className="small" style={{ margin: "6px 0 2px" }}>
            Open those emails from the list and fix them, or send anyway if you are sure.
          </p>
          <label className="small lint-force">
            <input type="checkbox" checked={!!force} onChange={(e) => onForce(e.target.checked)} /> Send anyway, I
            checked it
          </label>
        </>
      )}
    </div>
  );
}
