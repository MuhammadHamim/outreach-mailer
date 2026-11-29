import { Paperclip, Pencil, X } from "lucide-react";
import { Badge, fmtTime } from "./ui.jsx";

// Plain-text preview of a body that may be HTML (never injects markup)
const toText = (b = "") => (/<[a-z][\s\S]*>/i.test(b) ? new DOMParser().parseFromString(b, "text/html").body.innerText || "" : b);

// Right-hand inspector of the Emails list (master-detail, like a mail client)
export default function EmailPane({ email: e, tz, onClose, onEdit }) {
  const sent = e.status === "sent" || e.status === "replied",
    when = sent ? e.sentAt : e.sendAt;
  return (
    <aside className="pane" aria-label="Email preview">
      <div className="pane-head">
        <h2 title={e.subject}>{e.subject || "(no subject)"}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close preview" title="Close (Esc)">
          <X size={16} />
        </button>
      </div>
      <dl className="pane-meta">
        <dt>To</dt>
        <dd>
          {e.toName ? `${e.toName} ` : ""}
          <span className="muted">&lt;{e.to}&gt;</span>
        </dd>
        <dt>Status</dt>
        <dd>
          <Badge status={e.status} />
          {e.replyCount > 0 && <span className="muted small"> · {e.replyCount} repl{e.replyCount > 1 ? "ies" : "y"}</span>}
        </dd>
        <dt>{sent ? "Sent" : "Send time"}</dt>
        <dd>{when ? fmtTime(when, tz) : "Not scheduled"}</dd>
        {e.attachments?.length > 0 && (
          <>
            <dt>Files</dt>
            <dd>
              <Paperclip size={13} /> {e.attachments.length} attached
            </dd>
          </>
        )}
        {e.tags?.length > 0 && (
          <>
            <dt>Tags</dt>
            <dd className="pane-tags">
              {e.tags.map((t) => (
                <span key={t} className="pane-tag">
                  {t}
                </span>
              ))}
            </dd>
          </>
        )}
      </dl>
      {e.status === "failed" && e.error && <div className="banner warn">{e.error}</div>}
      <div className="pane-body">{toText(e.body).trim() || <span className="muted">(empty message)</span>}</div>
      <div className="pane-actions">
        <button className="btn primary" onClick={onEdit}>
          <Pencil size={15} /> Open &amp; edit
        </button>
        <span className="muted small">↵ to open · Esc to close</span>
      </div>
    </aside>
  );
}
