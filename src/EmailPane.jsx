import {
  CalendarClock,
  CornerUpLeft,
  Copy,
  Paperclip,
  Pencil,
  Tag,
  X,
} from "lucide-react";
import { Badge, copyText, fmtTime, useToast } from "./ui.jsx";
import EmailHtml from "./EmailHtml.jsx";

// Plain-text preview of a body that may be HTML (never injects markup)
const toText = (b = "") =>
  /<[a-z][\s\S]*>/i.test(b)
    ? new DOMParser().parseFromString(b, "text/html").body.innerText || ""
    : b;

// Right-hand inspector of the Emails list (master-detail, like a mail client)
export default function EmailPane({
  email: e,
  tz,
  docs,
  onClose,
  onEdit,
  onSchedule,
  onTags,
  onFollowUp,
}) {
  const toast = useToast();
  const sent = e.status === "sent" || e.status === "replied",
    when = sent ? e.sentAt : e.sendAt,
    locked = sent || e.status === "sending",
    body = toText(e.body).trim();
  const copy = async (text, msg) =>
    (await copyText(text)) ? toast(msg) : toast("Could not copy", "err");
  return (
    <aside className="pane" aria-label="Email preview">
      <div className="pane-head">
        <h2 title={e.subject}>{e.subject || "(no subject)"}</h2>
        <button
          className="icon-btn"
          onClick={() => copy(e.subject || "", "Subject copied")}
          aria-label="Copy subject"
          title="Copy subject"
        >
          <Copy size={15} />
        </button>
        <button
          className="icon-btn"
          onClick={onClose}
          aria-label="Close preview"
          title="Close (Esc)"
        >
          <X size={16} />
        </button>
      </div>
      <dl className="pane-meta">
        <dt>To</dt>
        <dd>
          {e.toName ? `${e.toName} ` : ""}
          <span className="muted">&lt;{e.to}&gt;</span>{" "}
          <button
            className="icon-btn"
            onClick={() => copy(e.to, "Email copied")}
            aria-label="Copy email address"
            title="Copy email address"
          >
            <Copy size={13} />
          </button>
        </dd>
        <dt>Status</dt>
        <dd>
          <Badge status={e.status} />
          {e.replyCount > 0 && (
            <span className="muted small">
              {" "}
              · {e.replyCount} repl{e.replyCount > 1 ? "ies" : "y"}
            </span>
          )}
        </dd>
        <dt>{sent ? "Sent" : "Send time"}</dt>
        <dd>{when ? fmtTime(when, tz) : "Not scheduled"}</dd>
        {e.attachments?.length > 0 && (
          <>
            <dt>Files</dt>
            <dd className="pane-files">
              {e.attachments.map((id) => {
                const d = (docs || []).find((x) => x.id === id);
                return (
                  <a
                    key={id}
                    href={`/api/documents/${id}/download`}
                    title="Download"
                  >
                    <Paperclip size={12} /> {d ? d.name : "(deleted file)"}
                  </a>
                );
              })}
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
      {e.status === "failed" && e.error && (
        <div className="banner warn">{e.error}</div>
      )}
      {e.html ? (
        <EmailHtml id={e.id} html={e.html} className="pane-body" />
      ) : (
        <div className="pane-body">
          {body || <span className="muted">(empty message)</span>}
        </div>
      )}
      <div className="pane-actions">
        <button className="btn primary" onClick={onEdit}>
          <Pencil size={15} /> {locked ? "Open" : "Open & edit"}
        </button>
        {!locked && onSchedule && (
          <button className="btn" onClick={onSchedule}>
            <CalendarClock size={15} /> Schedule
          </button>
        )}
        {onTags && (
          <button className="btn" onClick={onTags}>
            <Tag size={15} /> Tags
          </button>
        )}
        {e.status === "sent" && !e.replyCount && !e.parentId && onFollowUp && (
          <button className="btn" onClick={onFollowUp}>
            <CornerUpLeft size={15} /> Follow up
          </button>
        )}
        {body && (
          <button
            className="btn"
            onClick={() => copy(body, "Message copied")}
            title="Copy the message text"
          >
            <Copy size={15} /> Copy text
          </button>
        )}
        <span className="muted small">↵ to open · Esc to close</span>
      </div>
    </aside>
  );
}
