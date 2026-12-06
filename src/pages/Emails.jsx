import { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  CalendarClock,
  Trash2,
  Paperclip,
  Pencil,
  RefreshCw,
  Send,
  Mail,
  X,
  CheckCheck,
  Undo2,
  Shuffle,
  Tag,
  MessageCircle,
  CornerUpLeft,
  Inbox,
  BellRing,
  Copy,
  Bookmark,
  Keyboard,
  Star,
} from "lucide-react";
import { api } from "../api.js";
import {
  Badge,
  Empty,
  Field,
  Modal,
  Toggle,
  copyText,
  fmtTime,
  useToast,
} from "../ui.jsx";
import ComposeModal from "../ComposeModal.jsx";
import EmailPane from "../EmailPane.jsx";
import EmailHtml from "../EmailHtml.jsx";
import ReplyComposer from "../ReplyComposer.jsx";
import SignaturePicker from "../SignaturePicker.jsx";
import { adaptSignature } from "../signatureTemplates";
import { LintSummary } from "../Lint.jsx";
import FailurePanel from "../FailurePanel.jsx";
import { CategoryChip } from "../Insights.jsx";

// forget ?compose=... once the window is closed, so a reload does not open it again
const clearQuery = () =>
  window.history.replaceState(null, "", window.location.pathname);

const STATUSES = [
  "draft",
  "scheduled",
  "sending",
  "sent",
  "replied",
  "failed",
  "bounced",
  "missed",
];
const pad = (n) => String(n).padStart(2, "0");
const localInput = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const DAY = 86400000;
// one-line plain-text snippet of a body (shown under the subject)
const snip = (b = "") =>
  b
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
const SORTS = [
  ["", "Default order"],
  ["recipient", "Recipient A–Z"],
  ["status", "Status"],
  ["time", "Send time"],
];
const SHORTCUTS = [
  ["/", "Search"],
  ["c", "Compose"],
  ["↑ ↓", "Move"],
  ["x", "Tick / untick"],
  ["s", "Schedule"],
  ["↵", "Open & edit"],
  ["Esc", "Close preview"],
  ["?", "This help"],
];

const TAG_COLORS = [
  "#6c7bff",
  "#22c55e",
  "#f59e0b",
  "#ec4899",
  "#14b8a6",
  "#a855f7",
  "#ef4444",
  "#0ea5e9",
];
const tagColor = (t) =>
  TAG_COLORS[
    [...t].reduce((a, c) => a + c.charCodeAt(0), 0) % TAG_COLORS.length
  ];
const SUGGEST = [
  "Interested",
  "Waiting",
  "Follow-up",
  "Meeting",
  "Declined",
  "Important",
];
export const TagChip = ({ t, onX }) => (
  <span className="tagchip" style={{ "--tc": tagColor(t) }}>
    {t}
    {onX && (
      <button type="button" onClick={onX} aria-label={`Remove ${t}`}>
        ×
      </button>
    )}
  </span>
);
const ago = (ms) => {
  if (!ms) return "never";
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1
    ? "just now"
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.round(m / 60)} h ago`
        : `${Math.round(m / 1440)} d ago`;
};

export default function Emails() {
  const [emails, setEmails] = useState(null),
    [docs, setDocs] = useState([]),
    [batches, setBatches] = useState([]),
    [cfg, setCfg] = useState({ tz: "Asia/Shanghai", followUpDays: 7 });
  const [batch, setBatch] = useState(""),
    [status, setStatus] = useState(""),
    [q, setQ] = useState(""),
    [tag, setTag] = useState(""),
    [quick, setQuick] = useState("");
  const [sel, setSel] = useState(new Set()),
    [modal, setModal] = useState(() => {
      // the Pipeline board links here with ?compose=1&to=<email>&name=<name>
      const p = new URLSearchParams(window.location.search);
      return p.get("compose")
        ? { type: "compose", to: p.get("to") || "", name: p.get("name") || "" }
        : null;
    }),
    [inbox, setInbox] = useState({}),
    [syncing, setSyncing] = useState(false),
    [active, setActive] = useState(() =>
      new URLSearchParams(window.location.search).get("focus"),
    ); // row shown in the preview pane (the Pipeline board links here with ?focus=<id>)
  const toast = useToast();
  const tz = cfg.tz;
  const [help, setHelp] = useState(false),
    [sort, setSort] = useState("");

  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("followup");
    if (!f) return;
    setModal({ type: "followup", only: [f] });
    clearQuery();
  }, []);

  const load = async (silent) => {
    try {
      const [e, d, b, s, ib] = await Promise.all([
        api.get("/api/emails"),
        api.get("/api/documents"),
        api.get("/api/batches"),
        api.get("/api/settings"),
        api.get("/api/inbox/status"),
      ]);
      setEmails(e.filter((x) => x.kind !== "reply"));
      setDocs(d);
      setBatches(b);
      setCfg(s);
      setInbox(ib);
    } catch (x) {
      if (!silent) toast(x.message, "err");
    }
  };
  // live view: statuses change by themselves while emails are being sent, so refresh every few seconds
  useEffect(() => {
    load();
    const t = setInterval(
      () => document.visibilityState === "visible" && load(true),
      5000,
    );
    return () => clearInterval(t);
  }, []); // eslint-disable-line

  const kids = useMemo(() => {
    const m = new Map();
    (emails || []).forEach((e) => {
      if (e.parentId)
        (m.get(e.parentId) || m.set(e.parentId, []).get(e.parentId)).push(e);
    });
    return m;
  }, [emails]);
  const isDue = (e) => {
    if (e.status !== "sent" || e.parentId || e.replyCount || e.noFollowUp)
      return false;
    const ks = kids.get(e.id) || [];
    if (ks.some((k) => ["draft", "scheduled", "sending"].includes(k.status)))
      return false;
    return (
      Date.now() - Math.max(e.sentAt || 0, ...ks.map((k) => k.sentAt || 0)) >
      cfg.followUpDays * DAY
    );
  };
  const allTags = useMemo(() => {
    const m = new Map();
    (emails || []).forEach((e) =>
      (e.tags || []).forEach((t) => m.set(t, (m.get(t) || 0) + 1)),
    );
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [emails]);

  // "base" = everything that matches batch / tag / search, so the counts on the tabs follow those filters
  const base = useMemo(
    () =>
      (emails || []).filter(
        (e) =>
          (!batch || e.batchId === batch) &&
          (!tag || (e.tags || []).includes(tag)) &&
          (!q ||
            `${e.to} ${e.toName} ${e.subject} ${(e.tags || []).join(" ")}`
              .toLowerCase()
              .includes(q.toLowerCase())),
      ),
    [emails, batch, tag, q],
  );
  const quickOf = (e, k) =>
    k === "due"
      ? isDue(e)
      : k === "auto"
        ? !!e.auto && e.status === "draft"
        : k === "unread"
          ? !!e.unread
          : k === "noreply"
            ? ["sent"].includes(e.status) && !e.replyCount && !e.parentId
            : true;
  const shown = useMemo(() => {
    const list = base.filter(
      (e) => (!status || e.status === status) && (!quick || quickOf(e, quick)),
    );
    const by = {
      recipient: (a, b) => (a.toName || a.to).localeCompare(b.toName || b.to),
      status: (a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status),
      time: (a, b) => (b.sentAt || b.sendAt || 0) - (a.sentAt || a.sendAt || 0),
    }[sort];
    return by ? [...list].sort(by) : list;
  }, [base, status, quick, sort, kids, cfg]); // eslint-disable-line
  const counts = useMemo(() => {
    const c = {};
    base.forEach((e) => {
      c[e.status] = (c[e.status] || 0) + 1;
    });
    return c;
  }, [base]);
  const qc = useMemo(
    () => ({
      due: base.filter((e) => isDue(e)).length,
      unread: base.filter((e) => e.unread).length,
      noreply: base.filter((e) => quickOf(e, "noreply")).length,
      auto: base.filter((e) => quickOf(e, "auto")).length,
    }),
    [base, kids, cfg],
  ); // eslint-disable-line
  const filtered = !!(batch || tag || q || status || quick);
  const open = shown.find((e) => e.id === active) || null;
  // list keyboard navigation: arrows move the selection, Enter opens the editor, Esc closes the pane
  useEffect(() => {
    const k = (ev) => {
      if (modal || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (
        /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(ev.target.tagName) ||
        ev.target.isContentEditable
      )
        return;
      if (ev.key === "/") {
        ev.preventDefault();
        document.querySelector(".em-search input")?.focus();
        return;
      }
      if (ev.key === "?") {
        setHelp((h) => !h);
        return;
      }
      if (ev.key === "c") {
        setModal({ type: "compose" });
        return;
      }
      if (ev.key === "x" && active) {
        toggle(active);
        return;
      }
      if (ev.key === "s" && (sel.size || active)) {
        if (!sel.size) setSel(new Set([active]));
        setModal({ type: "schedule" });
        return;
      }
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        ev.preventDefault();
        const i = shown.findIndex((e) => e.id === active),
          n =
            shown[
              Math.min(
                shown.length - 1,
                Math.max(0, i + (ev.key === "ArrowDown" ? 1 : -1)),
              )
            ];
        if (n) setActive(n.id);
      } else if (ev.key === "Enter" && open)
        setModal({ type: "edit", id: open.id });
      else if (ev.key === "Escape" && active) setActive(null);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [modal, shown, active, open, sel]);
  useEffect(() => {
    document
      .querySelector(".trow.active")
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const allSel = shown.length > 0 && shown.every((e) => sel.has(e.id));
  const toggle = (id) =>
    setSel((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const ids = [...sel],
    selRows = (emails || []).filter((e) => sel.has(e.id));

  const run = async (fn, msg) => {
    try {
      await fn();
      toast(msg);
      setSel(new Set());
      setModal(null);
      load(true);
    } catch (x) {
      toast(x.message, "err");
    }
  };
  const del = () =>
    confirm(`Delete ${ids.length} email(s)?`) &&
    run(() => api.post("/api/emails/bulk-delete", { ids }), "Deleted");
  const unschedule = () =>
    run(() => api.post("/api/unschedule", { ids }), "Moved back to drafts");
  // subjects: one bulk call when every email gets the same text, otherwise one small call per email
  const applySubjects = (pairs) =>
    run(async () => {
      const todo = pairs.filter((p) => p.subject.trim());
      if (!todo.length) throw new Error("Nothing to change");
      if (todo.every((p) => p.subject === todo[0].subject))
        await api.post("/api/emails/bulk", {
          ids: todo.map((p) => p.id),
          patch: { subject: todo[0].subject },
        });
      else
        for (let i = 0; i < todo.length; i += 8)
          await Promise.all(
            todo
              .slice(i, i + 8)
              .map((p) =>
                api.patch(`/api/emails/${p.id}`, { subject: p.subject }),
              ),
          );
    }, "Subjects updated");
  const copyAddresses = async (rows) => {
    const list = [...new Set(rows.map((e) => e.to).filter(Boolean))];
    (await copyText(list.join(", ")))
      ? toast(`Copied ${list.length} address${list.length === 1 ? "" : "es"}`)
      : toast("Could not copy", "err");
  };
  const delBatch = () =>
    batch &&
    confirm("Delete this whole batch and all its emails?") &&
    run(() => api.del(`/api/batches/${batch}`), "Batch deleted").then(() =>
      setBatch(""),
    );
  const check = async () => {
    setSyncing(true);
    try {
      const r = await api.post("/api/inbox/sync");
      const parts = [];
      if (r.newReplies)
        parts.push(`${r.newReplies} new repl${r.newReplies > 1 ? "ies" : "y"}`);
      if (r.newBounces)
        parts.push(`${r.newBounces} bounced email${r.newBounces > 1 ? "s" : ""}`);
      toast(parts.length ? parts.join(", ") : "No new replies");
    } catch (x) {
      toast(x.message, "err");
    }
    setSyncing(false);
    load(true);
  };
  const clearFilters = () => {
    setBatch("");
    setStatus("");
    setQ("");
    setTag("");
    setQuick("");
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Emails</h1>
          <p className="muted">
            {emails ? `${emails.length} emails` : "Loading…"} · times in {tz} ·
            updates live
          </p>
        </div>
        <div className="btn-row">
          <button
            className="btn primary"
            onClick={() => setModal({ type: "compose" })}
          >
            <Pencil size={16} /> Compose
          </button>
          <button
            className="btn"
            onClick={check}
            disabled={syncing}
            title={inbox.error || "Look in your mailbox for replies"}
          >
            <Inbox size={16} className={syncing ? "spin" : ""} />{" "}
            {syncing ? "Checking…" : "Check replies"}
          </button>
          <button
            className="btn"
            onClick={() => setModal({ type: "subject" })}
            title="Saved subject lines, placeholders and bulk changes"
          >
            <Bookmark size={16} /> Subjects
          </button>
          <button
            className="icon-btn"
            onClick={() => load()}
            title="Refresh"
            aria-label="Refresh"
          >
            <RefreshCw size={16} />
          </button>
          <button
            className="icon-btn"
            onClick={() => setHelp((h) => !h)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            aria-expanded={help}
          >
            <Keyboard size={16} />
          </button>
        </div>
      </header>
      {help && (
        <div className="card pad em-help" role="note">
          {SHORTCUTS.map(([k, d]) => (
            <span key={k}>
              <kbd>{k}</kbd> {d}
            </span>
          ))}
        </div>
      )}
      {inbox.error && <div className="banner warn">{inbox.error}</div>}

      <section className="card em-controls">
        <div className="status-tabs">
          <button className={!status ? "on" : ""} onClick={() => setStatus("")}>
            All <b>{base.length}</b>
          </button>
          {STATUSES.filter((s) => !["missed", "bounced"].includes(s) || counts[s]).map((s) => (
            <button
              key={s}
              className={status === s ? "on" : ""}
              onClick={() => setStatus(status === s ? "" : s)}
            >
              {s} <b>{counts[s] || 0}</b>
            </button>
          ))}
        </div>

        <div className="quick-row">
          {[
            ["due", `Follow-up due`, BellRing],
            ["unread", "Unread replies", MessageCircle],
            ["noreply", "No reply yet", Mail],
            ["auto", "Auto follow-up drafts", CornerUpLeft],
          ].map(([k, l, Icon]) => (
            <button
              key={k}
              className={`qchip ${quick === k ? "on" : ""} ${k}`}
              onClick={() => setQuick(quick === k ? "" : k)}
            >
              <Icon size={14} /> {l} <b>{qc[k]}</b>
            </button>
          ))}
          <span className="muted small qinfo">
            Follow-up is due {cfg.followUpDays} days after sending when nobody
            replied (change in Settings).
          </span>
        </div>

        <div className="toolbar">
          <div className="input-icon grow em-search">
            <Search size={16} />
            <input
              placeholder="Search name, email, subject or tag  ( / )"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <select value={batch} onChange={(e) => setBatch(e.target.value)}>
            <option value="">All batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.count})
              </option>
            ))}
          </select>
          <select value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">All tags</option>
            {allTags.map(([t, n]) => (
              <option key={t} value={t}>
                {t} ({n})
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            aria-label="Sort emails"
          >
            {SORTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          {batch && (
            <button className="btn danger-o" onClick={delBatch}>
              <Trash2 size={16} /> Delete batch
            </button>
          )}
        </div>
      </section>

      <div className="count-line">
        <span>
          Showing <b>{shown.length}</b> of <b>{emails?.length || 0}</b> emails
          {sel.size > 0 && (
            <>
              {" "}
              · <b>{sel.size}</b> selected
            </>
          )}
        </span>
        {shown.length > 0 && !allSel && (
          <button
            className="linkbtn"
            onClick={() => setSel(new Set(shown.map((e) => e.id)))}
          >
            Select all {shown.length}
          </button>
        )}
        {filtered && (
          <button className="linkbtn" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>

      {sel.size > 0 && (
        <div
          className="bulkbar em-bulk"
          role="toolbar"
          aria-label="Actions for selected emails"
        >
          <span>
            <b>{sel.size}</b> selected
          </span>
          <div className="bgroup">
            <button
              className="btn primary"
              onClick={() => setModal({ type: "schedule" })}
            >
              <CalendarClock size={16} /> Schedule
            </button>
            <button
              className="btn"
              onClick={unschedule}
              title="Move scheduled emails back to drafts"
            >
              <Undo2 size={16} /> Unschedule
            </button>
          </div>
          <div className="bgroup">
            <button
              className="btn"
              onClick={() => setModal({ type: "subject" })}
            >
              <Bookmark size={16} /> Subject
            </button>
            <button className="btn" onClick={() => setModal({ type: "tags" })}>
              <Tag size={16} /> Tags
            </button>
            <button
              className="btn"
              onClick={() => setModal({ type: "attach" })}
            >
              <Paperclip size={16} /> Files
            </button>
          </div>
          <div className="bgroup">
            {selRows.some(
              (e) => e.status === "sent" && !e.replyCount && !e.parentId,
            ) && (
              <button
                className="btn"
                onClick={() => setModal({ type: "followup" })}
              >
                <CornerUpLeft size={16} /> Follow up
              </button>
            )}
            <button
              className="btn"
              onClick={() => copyAddresses(selRows)}
              title="Copy the email addresses of the selected rows"
            >
              <Copy size={16} /> Copy emails
            </button>
          </div>
          <button className="btn danger-o" onClick={del}>
            <Trash2 size={16} /> Delete
          </button>
          <button
            className="icon-btn"
            onClick={() => setSel(new Set())}
            aria-label="Clear selection"
          >
            <X size={16} />
          </button>
        </div>
      )}

      <div className={`split ${open ? "has-pane" : ""}`}>
        <section className="card table">
          <div className="trow em thead">
            <input
              type="checkbox"
              checked={allSel}
              onChange={() =>
                setSel(allSel ? new Set() : new Set(shown.map((e) => e.id)))
              }
              aria-label="Select all"
            />
            <span>Recipient</span>
            <span>Subject</span>
            <span>Attachments</span>
            <span>Status</span>
            <span>Send time</span>
            <span />
          </div>
          {!emails ? (
            <div className="spinner" />
          ) : shown.length === 0 ? (
            <Empty icon={<Mail size={28} />} title="No emails here">
              {filtered
                ? "Nothing matches these filters."
                : "Import a sheet to create drafts."}
              {filtered && (
                <div style={{ marginTop: 12 }}>
                  <button className="btn" onClick={clearFilters}>
                    Clear filters
                  </button>
                </div>
              )}
            </Empty>
          ) : (
            shown.map((e) => (
              <div
                key={e.id}
                className={`trow em ${sel.has(e.id) ? "sel" : ""} ${active === e.id ? "active" : ""} ${e.unread ? "unread" : ""}`}
                onClick={() => setActive(e.id)}
                onDoubleClick={() => setModal({ type: "edit", id: e.id })}
              >
                <input
                  type="checkbox"
                  checked={sel.has(e.id)}
                  onClick={(ev) => ev.stopPropagation()}
                  onChange={() => toggle(e.id)}
                  aria-label="Select"
                />
                <span className="cell-main">
                  <strong>{e.toName || e.to}</strong>
                  <small>{e.to}</small>
                  {(e.tags?.length > 0 || e.kind === "followup") && (
                    <span className="tagrow">
                      {e.kind === "followup" && (
                        <span className="kindchip">Follow-up</span>
                      )}
                      {(e.tags || [])
                        .filter(
                          (t) => !(e.kind === "followup" && t === "Follow-up"),
                        )
                        .slice(0, 3)
                        .map((t) => (
                          <TagChip key={t} t={t} />
                        ))}
                      {(e.tags || []).length > 3 && (
                        <span className="muted small">
                          +{e.tags.length - 3}
                        </span>
                      )}
                    </span>
                  )}
                </span>
                <span className="cell-sub">
                  <b>{e.subject || "(no subject)"}</b>
                  <small>{snip(e.body) || "(empty message)"}</small>
                </span>
                <span className="cell-att">
                  {e.attachments?.length ? (
                    <>
                      <Paperclip size={14} /> {e.attachments.length}
                    </>
                  ) : (
                    <span className="muted">none</span>
                  )}
                </span>
                <span className="cell-status">
                  <Badge status={e.status} />
                  {e.replyCount > 0 && (
                    <span
                      className={`reply-pill ${e.unread ? "new" : ""}`}
                      title="Replies in this conversation"
                    >
                      <MessageCircle size={12} /> {e.replyCount}
                    </span>
                  )}
                  {e.replyCategory && <CategoryChip id={e.replyCategory} />}
                  {isDue(e) && (
                    <span
                      className="due-pill"
                      title={`No reply for ${cfg.followUpDays}+ days`}
                    >
                      Follow up
                    </span>
                  )}
                  {["failed", "bounced"].includes(e.status) && e.error && (
                    <small className="err-line" title={e.error}>
                      {e.error}
                    </small>
                  )}
                </span>
                <span className="cell-time">
                  {e.status === "sent" || e.status === "replied"
                    ? fmtTime(e.sentAt, tz)
                    : e.sendAt
                      ? fmtTime(e.sendAt, tz)
                      : "-"}
                </span>
                <span
                  className="trow-actions"
                  onClick={(ev) => ev.stopPropagation()}
                >
                  <button
                    className="icon-btn"
                    title="Open & edit"
                    aria-label="Open and edit"
                    onClick={() => setModal({ type: "edit", id: e.id })}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    className="icon-btn"
                    title="Copy email address"
                    aria-label="Copy email address"
                    onClick={() => copyAddresses([e])}
                  >
                    <Copy size={15} />
                  </button>
                  {!["sent", "replied", "sending"].includes(e.status) && (
                    <button
                      className="icon-btn"
                      title="Schedule this email"
                      aria-label="Schedule this email"
                      onClick={() => {
                        setSel(new Set([e.id]));
                        setModal({ type: "schedule" });
                      }}
                    >
                      <CalendarClock size={15} />
                    </button>
                  )}
                </span>
              </div>
            ))
          )}
        </section>
        {open && (
          <EmailPane
            email={open}
            tz={tz}
            docs={docs}
            onClose={() => setActive(null)}
            onEdit={() => setModal({ type: "edit", id: open.id })}
            onSchedule={() => {
              setSel(new Set([open.id]));
              setModal({ type: "schedule" });
            }}
            onTags={() => {
              setSel(new Set([open.id]));
              setModal({ type: "tags" });
            }}
            onFollowUp={() => setModal({ type: "followup", only: [open.id] })}
          />
        )}
      </div>

      {modal?.type === "schedule" && (
        <ScheduleModal
          ids={ids}
          tz={tz}
          onClose={() => setModal(null)}
          onDone={(m) => {
            toast(m);
            setSel(new Set());
            setModal(null);
            load(true);
          }}
        />
      )}
      {modal?.type === "edit" && emails.find((e) => e.id === modal.id) && (
        <EditModal
          email={emails.find((e) => e.id === modal.id)}
          docs={docs}
          tz={tz}
          cfg={cfg}
          onClose={() => setModal(null)}
          onChanged={() => load(true)}
          onDone={(m) => {
            toast(m);
            setModal(null);
            load(true);
          }}
          onFollowUp={(id) => setModal({ type: "followup", only: [id] })}
        />
      )}
      {modal?.type === "attach" && (
        <AttachModal
          docs={docs}
          count={ids.length}
          onClose={() => setModal(null)}
          onSave={(attachments) =>
            run(
              () =>
                api.post("/api/emails/bulk", { ids, patch: { attachments } }),
              "Attachments updated",
            )
          }
        />
      )}
      {modal?.type === "subject" && (
        <SubjectModal
          rows={selRows}
          onClose={() => setModal(null)}
          onApply={applySubjects}
        />
      )}
      {modal?.type === "tags" && (
        <TagModal
          rows={selRows}
          all={allTags}
          onClose={() => setModal(null)}
          onApply={(add, remove) =>
            run(
              () => api.post("/api/emails/bulk-tags", { ids, add, remove }),
              "Tags updated",
            )
          }
        />
      )}
      {modal?.type === "followup" && (
        <FollowUpModal
          docs={docs}
          rows={
            modal.only
              ? (emails || []).filter((e) => modal.only.includes(e.id))
              : selRows.filter(
                  (e) => e.status === "sent" && !e.replyCount && !e.parentId,
                )
          }
          onClose={() => setModal(null)}
          onCreate={(p) =>
            run(async () => {
              const r = await api.post("/api/followups", {
                ids: modal.only || ids,
                ...p,
              });
              if (r.created) setStatus("");
            }, "Follow-up drafts created: schedule them like any email")
          }
        />
      )}
      {modal?.type === "compose" && (
        <ComposeModal
          docs={docs}
          initialTo={modal.to}
          initialName={modal.name}
          onClose={() => {
            setModal(null);
            clearQuery();
          }}
          onDone={(m) => {
            toast(m);
            setModal(null);
            clearQuery();
            load(true);
          }}
        />
      )}
    </div>
  );
}

export function ScheduleModal({ ids, tz, onClose, onDone }) {
  const tomorrow = new Date(Date.now() + 86400000);
  const at = (d, h) => {
    const x = new Date(d);
    x.setHours(h, 0, 0, 0);
    return localInput(x);
  };
  const [f, setF] = useState({
    mode: "range",
    at: at(tomorrow, 9),
    start: at(tomorrow, 8),
    end: at(new Date(Date.now() + 4 * 86400000), 18),
    useWindow: true,
    windowStart: "08:00",
    windowEnd: "11:00",
    skipWeekends: true,
    minGapMin: 10,
    shuffle: false,
  });
  const [prev, setPrev] = useState(null),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [lint, setLint] = useState(null), // pre-send check of the selected emails
    [force, setForce] = useState(false);
  useEffect(() => {
    api
      .post("/api/lint", { ids })
      .then(setLint)
      .catch(() => {});
  }, []); // eslint-disable-line
  const set = (k, v) => {
    setF((x) => ({ ...x, [k]: v }));
    setPrev(null);
    setErr("");
  };
  const body = (preview) => ({
    ids,
    preview,
    tz,
    mode: f.mode,
    at: f.at,
    start: f.start,
    end: f.end,
    shuffle: f.shuffle,
    skipWeekends: f.skipWeekends,
    minGapMin: Number(f.minGapMin) || 0,
    ...(force ? { ignoreLint: true } : {}),
    ...(f.useWindow
      ? { windowStart: f.windowStart, windowEnd: f.windowEnd }
      : {}),
  });
  const doPreview = async () => {
    setBusy(true);
    setErr("");
    try {
      setPrev(await api.post("/api/schedule", body(true)));
    } catch (e) {
      setErr(e.message);
      setPrev(null);
    }
    setBusy(false);
  };
  const confirm_ = async () => {
    setBusy(true);
    try {
      const r = await api.post("/api/schedule", body(false));
      onDone(`Scheduled ${r.count} emails`);
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Schedule ${ids.length} email(s)`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          {f.mode === "now" || prev ? (
            <button
              className="btn primary"
              disabled={busy || (lint?.withErrors > 0 && !force)}
              onClick={confirm_}
            >
              <Send size={16} />{" "}
              {f.mode === "now" ? "Send now" : "Confirm schedule"}
            </button>
          ) : (
            <button className="btn primary" disabled={busy} onClick={doPreview}>
              Preview times
            </button>
          )}
        </>
      }
    >
      <div className="seg">
        {[
          ["range", "Random in a date range"],
          ["at", "Specific time"],
          ["now", "Send now"],
        ].map(([k, l]) => (
          <button
            key={k}
            className={f.mode === k ? "on" : ""}
            onClick={() => set("mode", k)}
          >
            {l}
          </button>
        ))}
      </div>
      <p className="hint">
        All times are in <b>{tz}</b>. Emails are sent one by one with a short
        pause between them.
      </p>
      {f.mode === "at" && (
        <Field
          label="Send at"
          hint="The first email goes out at this time; the others follow one by one with the pause set in Settings."
        >
          <input
            type="datetime-local"
            value={f.at}
            onChange={(e) => set("at", e.target.value)}
          />
        </Field>
      )}
      {f.mode === "range" && (
        <>
          <div className="form-grid">
            <Field label="Range start">
              <input
                type="datetime-local"
                value={f.start}
                onChange={(e) => set("start", e.target.value)}
              />
            </Field>
            <Field label="Range end">
              <input
                type="datetime-local"
                value={f.end}
                onChange={(e) => set("end", e.target.value)}
              />
            </Field>
            <Field label="Minimum gap between emails (min)">
              <input
                type="number"
                min="0"
                value={f.minGapMin}
                onChange={(e) => set("minGapMin", e.target.value)}
              />
            </Field>
          </div>
          <Toggle
            checked={f.useWindow}
            onChange={(v) => set("useWindow", v)}
            label="Only send inside a daily time window"
          />
          {f.useWindow && (
            <div className="form-grid">
              <Field label="Window start">
                <input
                  type="time"
                  value={f.windowStart}
                  onChange={(e) => set("windowStart", e.target.value)}
                />
              </Field>
              <Field label="Window end">
                <input
                  type="time"
                  value={f.windowEnd}
                  onChange={(e) => set("windowEnd", e.target.value)}
                />
              </Field>
            </div>
          )}
          <Toggle
            checked={f.skipWeekends}
            onChange={(v) => set("skipWeekends", v)}
            label="Skip Saturdays and Sundays"
          />
          <Toggle
            checked={f.shuffle}
            onChange={(v) => set("shuffle", v)}
            label={
              <span className="inline">
                <Shuffle size={14} /> Shuffle order (otherwise top rows go
                first)
              </span>
            }
          />
        </>
      )}
      <LintSummary lint={lint} force={force} onForce={setForce} />
      {err && <div className="form-err">{err}</div>}
      {prev && (
        <div className="preview-times">
          <p>
            <CheckCheck size={16} /> <b>{prev.count}</b> emails from{" "}
            <b>{fmtTime(prev.first, tz)}</b> to <b>{fmtTime(prev.last, tz)}</b>
          </p>
          <ul>
            {prev.plan.map((p) => (
              <li key={p.id}>
                <span>{p.toName || p.to}</span>
                <b>{fmtTime(p.sendAt, tz)}</b>
              </li>
            ))}
          </ul>
          {prev.count > prev.plan.length && (
            <p className="muted small">
              …and {prev.count - prev.plan.length} more
            </p>
          )}
          <button className="btn small" onClick={doPreview}>
            <Shuffle size={14} /> Re-roll times
          </button>
        </div>
      )}
    </Modal>
  );
}

function TagModal({ rows, all, onClose, onApply }) {
  const [add, setAdd] = useState([]),
    [rem, setRem] = useState([]),
    [txt, setTxt] = useState("");
  const present = [...new Set(rows.flatMap((e) => e.tags || []))];
  const push = (t) => {
    t = t.trim().slice(0, 30);
    if (t && !add.includes(t)) setAdd([...add, t]);
    setTxt("");
  };
  return (
    <Modal
      title={`Tags for ${rows.length} email(s)`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!add.length && !rem.length}
            onClick={() => onApply(add, rem)}
          >
            Apply
          </button>
        </>
      }
    >
      <Field label="Add a tag">
        <input
          autoFocus
          value={txt}
          placeholder="Type a tag and press Enter"
          onChange={(e) => setTxt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              push(txt);
            }
          }}
        />
      </Field>
      <div className="tagrow">
        {add.map((t) => (
          <TagChip
            key={t}
            t={t}
            onX={() => setAdd(add.filter((x) => x !== t))}
          />
        ))}
      </div>
      <p className="hint">Suggestions</p>
      <div className="tagrow">
        {[...new Set([...SUGGEST, ...all.map(([t]) => t)])]
          .filter((t) => !add.includes(t))
          .map((t) => (
            <button
              key={t}
              className="tagchip btn-like"
              style={{ "--tc": tagColor(t) }}
              onClick={() => push(t)}
            >
              + {t}
            </button>
          ))}
      </div>
      {present.length > 0 && (
        <>
          <h4>Remove from the selected emails</h4>
          <div className="tagrow">
            {present.map((t) => (
              <button
                key={t}
                className={`tagchip btn-like ${rem.includes(t) ? "off" : ""}`}
                style={{ "--tc": tagColor(t) }}
                onClick={() =>
                  setRem(
                    rem.includes(t) ? rem.filter((x) => x !== t) : [...rem, t],
                  )
                }
              >
                {rem.includes(t) ? "✕ " : ""}
                {t}
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

// used only until the server answers (it sends its own generic default text)
const FOLLOW_TXT =
  "Dear Professor {{name}},\n\nI hope you are doing well. I am following up on my previous email below, in case it was missed. I would be very grateful for any update when you have a moment.\n\nThank you very much for your time.\n\nBest regards,";
const FALLBACK_PLACEHOLDERS = [
  { key: "name", label: "Name" },
  { key: "university", label: "University" },
  { key: "subject", label: "Subject" },
  { key: "email", label: "Email" },
  { key: "date", label: "Date sent" },
  { key: "days", label: "Days ago" },
];
function FollowUpModal({ rows, docs, onClose, onCreate }) {
  const toast = useToast();
  const [body, setBody] = useState(FOLLOW_TXT),
    [quote, setQuote] = useState(true),
    [att, setAtt] = useState(new Set()),
    [sig, setSig] = useState(null);
  // saved follow-up messages
  const [tpls, setTpls] = useState([]),
    [tplId, setTplId] = useState(""),
    [newName, setNewName] = useState(""),
    [phs, setPhs] = useState(FALLBACK_PLACEHOLDERS),
    [sigList, setSigList] = useState([]),
    [pv, setPv] = useState(null); // preview of the first person's follow-up
  const area = useRef(null),
    touched = useRef(false); // true once the person edited / picked a text: then the built-in default must not overwrite it
  const loadTpls = () =>
    api
      .get("/api/followup-templates")
      .then((r) => {
        setTpls(r.items || []);
        if (r.placeholders?.length) setPhs(r.placeholders);
        if (r.builtin) setBody((b) => (touched.current ? b : r.builtin));
      })
      .catch(() => {});
  useEffect(() => {
    loadTpls();
    api
      .get("/api/signatures")
      .then(setSigList)
      .catch(() => {});
  }, []); // eslint-disable-line
  // live preview with the first selected person's details + typo check for {{placeholders}}
  const firstId = rows[0]?.id;
  useEffect(() => {
    const t = setTimeout(
      () =>
        api
          .post("/api/followup-templates/preview", {
            text: body,
            emailId: firstId,
            quote,
          })
          .then(setPv)
          .catch(() => {}),
      350,
    );
    return () => clearTimeout(t);
  }, [body, quote, firstId]);
  const pick = (id) => {
    setTplId(id);
    const t = tpls.find((x) => x.id === id);
    if (!t) return;
    touched.current = true;
    setBody(t.text);
    // a template can carry its documents and signature
    setAtt(new Set((t.attachments || []).filter((d) => docs.some((x) => x.id === d))));
    const sg = sigList.find((x) => x.id === t.sigId);
    if (sg) setSig({ id: sg.id, html: adaptSignature(sg).html, css: "" });
  };
  const tplPayload = () => ({
    text: body,
    attachments: [...att],
    sigId: sig?.id || "",
    sigHtml: sig?.html || "",
  });
  const saveNew = async () => {
    try {
      const t = await api.post("/api/followup-templates", {
        name: newName,
        ...tplPayload(),
      });
      await loadTpls();
      setTplId(t.id);
      setNewName("");
      toast("Template saved");
    } catch (e) {
      toast(e.message, "err");
    }
  };
  const updateTpl = async () => {
    const cur = tpls.find((x) => x.id === tplId);
    if (!cur) return;
    try {
      await api.post("/api/followup-templates", {
        id: cur.id,
        name: cur.name,
        ...tplPayload(),
      });
      await loadTpls();
      toast("Template updated");
    } catch (e) {
      toast(e.message, "err");
    }
  };
  const delTpl = async () => {
    try {
      await api.del(`/api/followup-templates/${tplId}`);
      setTplId("");
      await loadTpls();
      toast("Template deleted");
    } catch (e) {
      toast(e.message, "err");
    }
  };
  // put {{placeholder}} where the cursor is
  const insert = (key) => {
    touched.current = true;
    const tok = `{{${key}}}`,
      el = area.current;
    if (!el) return setBody((b) => b + tok);
    const s = el.selectionStart ?? body.length,
      e = el.selectionEnd ?? s;
    setBody(body.slice(0, s) + tok + body.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + tok.length, s + tok.length);
    });
  };
  return (
    <Modal
      title={`Follow up with ${rows.length} ${rows.length === 1 ? "person" : "people"}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!rows.length || !body.trim()}
            onClick={() =>
              onCreate({
                body,
                quote,
                attachments: [...att],
                sigHtml: sig?.html || "",
              })
            }
          >
            <CornerUpLeft size={16} /> Create {rows.length} draft
            {rows.length === 1 ? "" : "s"}
          </button>
        </>
      }
    >
      <p className="muted">
        Creates a <b>reply in the same conversation</b> (subject “Re: …”) for
        each sent email without a reply. You can edit every draft, then schedule
        them like any other email. Use <code>{"{{name}}"}</code> for the
        person's name.
      </p>
      <Field label="Saved follow-ups">
        <div className="sig-head">
          <select value={tplId} onChange={(e) => pick(e.target.value)}>
            <option value="">Write my own (not saved)</option>
            {tpls.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={!tplId}
            onClick={updateTpl}
            title="Save the text below into the selected template"
          >
            Update
          </button>
          <button
            type="button"
            className="btn"
            disabled={!tplId}
            onClick={delTpl}
            title="Delete the selected template"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </Field>
      <Field
        label="Follow-up message"
        hint="Click a placeholder to insert it where your cursor is. Each person's own details are filled in when the drafts are created."
      >
        <textarea
          ref={area}
          rows={10}
          value={body}
          onChange={(e) => {
            touched.current = true;
            setBody(e.target.value);
          }}
        />
        <div className="btn-row" style={{ flexWrap: "wrap", marginTop: 6 }}>
          {phs.map((p) => (
            <button
              key={p.key}
              type="button"
              className="btn small"
              title={p.hint || ""}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(p.key)}
            >
              {`{{${p.key}}}`}
            </button>
          ))}
        </div>
      </Field>
      {pv?.unknown?.length > 0 && (
        <p className="hint" style={{ color: "var(--warn, #d97706)" }}>
          ⚠ Unknown placeholder{pv.unknown.length > 1 ? "s" : ""}:{" "}
          {pv.unknown.map((u) => (
            <code key={u}>{u} </code>
          ))}
          — check the spelling, it would be sent as written.
        </p>
      )}
      {pv?.text && (
        <Field
          label={`Preview${pv.to ? ` — for ${pv.name || pv.to}` : ""}`}
          hint="How the first follow-up will read. Everyone else gets their own details."
        >
          <div
            className="sig-preview"
            style={{ whiteSpace: "pre-wrap", maxHeight: 200, overflow: "auto" }}
          >
            {pv.text}
          </div>
        </Field>
      )}
      <div className="sig-head" style={{ marginBottom: 10 }}>
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Name this message to save it as a template"
          aria-label="Template name"
        />
        <button
          type="button"
          className="btn"
          disabled={!newName.trim() || !body.trim()}
          onClick={saveNew}
        >
          <Bookmark size={14} /> Save as template
        </button>
      </div>
      <p className="hint" style={{ marginTop: -4 }}>
        A template also remembers the signature and documents selected below.
      </p>
      <Toggle
        checked={quote}
        onChange={setQuote}
        label="Quote my original email below the message"
      />
      <SignaturePicker sig={sig} onChange={setSig} />
      {docs.length > 0 && (
        <>
          <span className="lbl">Attach again (optional)</span>
          <div className="chips">
            {docs.map((d) => (
              <label key={d.id} className={`chip ${att.has(d.id) ? "on" : ""}`}>
                <input
                  type="checkbox"
                  hidden
                  checked={att.has(d.id)}
                  onChange={() =>
                    setAtt((s) => {
                      const n = new Set(s);
                      n.has(d.id) ? n.delete(d.id) : n.add(d.id);
                      return n;
                    })
                  }
                />
                <Paperclip size={13} /> {d.name}
              </label>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

function Thread({ email, tz, onFollowUp, onChanged, docs = [] }) {
  const [data, setData] = useState(null),
    [open, setOpen] = useState({});
  const toast = useToast();
  const load = () =>
    api
      .get(`/api/emails/${email.id}/thread`)
      .then(setData)
      .catch((e) => toast(e.message, "err"));
  useEffect(() => {
    load();
    if (email.unread)
      api
        .post(`/api/emails/${email.id}/read`)
        .then(onChanged)
        .catch(() => {});
  }, [email.id]); // eslint-disable-line
  if (!data) return <div className="spinner" />;
  const hasReply = data.items.some((i) => i.type === "in");
  return (
    <div className="thread">
      {data.items.map((i) => (
        <div key={i.id} className={`bubble ${i.type}`}>
          <div className="bhead">
            <b>
              {i.type === "in"
                ? i.fromName || i.from
                : i.kind === "original"
                  ? "You · first email"
                  : i.kind === "reply"
                    ? "You · reply"
                    : "You · follow-up"}
            </b>
            <span className="muted small">
              {i.status && i.status !== "sent" && i.status !== "replied"
                ? `${i.status} · `
                : ""}
              {fmtTime(i.at, tz)}
              {i.auto ? " · automatic reply" : ""}
            </span>
            {i.type === "in" && !i.auto && <CategoryChip id={i.category} />}
          </div>
          <div className="bsub small muted">{i.subject}</div>
          {i.html ? (
            <div
              className="bhtml"
              style={{ whiteSpace: "normal" }}
              dangerouslySetInnerHTML={{ __html: i.html }}
              onClick={(ev) => {
                const a = ev.target.closest && ev.target.closest("a");
                if (a) {
                  ev.preventDefault();
                  window.open(a.href, "_blank");
                }
              }}
            />
          ) : (
            <div className="btext">
              {i.text || <span className="muted">(empty)</span>}
            </div>
          )}
          {i.quoted && (
            <>
              <button
                className="linkbtn small"
                onClick={() => setOpen({ ...open, [i.id]: !open[i.id] })}
              >
                {open[i.id] ? "Hide" : "Show"} quoted text
              </button>
              {open[i.id] && <pre className="quoted">{i.quoted}</pre>}
            </>
          )}
          {i.attachments?.length > 0 && Array.isArray(i.attachments) && (
            <div className="small muted">
              <Paperclip size={12} />{" "}
              {i.attachments.map((a) => a.filename).join(", ")}
            </div>
          )}
          {i.error && <div className="form-err">{i.error}</div>}
        </div>
      ))}
      {!hasReply && (
        <div className="banner info">
          <BellRing size={16} />
          <span>
            No reply yet.{" "}
            <button className="linkbtn" onClick={() => onFollowUp(email.id)}>
              Create a follow-up
            </button>
          </span>
        </div>
      )}
      {["sent", "replied"].includes(email.status) && (
        <ReplyComposer
          emailId={email.id}
          docs={docs}
          onSent={async () => {
            await load();
            onChanged();
          }}
        />
      )}
    </div>
  );
}

export function EditModal({
  email,
  docs,
  tz,
  cfg,
  onClose,
  onChanged,
  onDone,
  onFollowUp,
}) {
  const [f, setF] = useState({
    to: email.to,
    toName: email.toName,
    subject: email.subject,
    body: email.body,
    attachments: email.attachments || [],
  });
  const [tags, setTags] = useState(email.tags || []),
    [tagTxt, setTagTxt] = useState("");
  const sentLike = ["sent", "replied"].includes(email.status);
  const [tab, setTab] = useState(
    sentLike && (email.replyCount || email.unread) ? "thread" : "email",
  );
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const locked = ["sent", "replied", "sending"].includes(email.status);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const act = async (fn, msg, close) => {
    setBusy(true);
    try {
      await fn();
      close ? onDone(msg) : (toast(msg), onChanged());
    } catch (e) {
      toast(e.message, "err");
    }
    setBusy(false);
  };
  const saveTags = (t) => {
    setTags(t);
    api
      .patch(`/api/emails/${email.id}`, { tags: t })
      .then(onChanged)
      .catch((e) => toast(e.message, "err"));
  };
  const addTag = (t) => {
    t = t.trim().slice(0, 30);
    if (t && !tags.includes(t)) saveTags([...tags, t]);
    setTagTxt("");
  };
  const save = () =>
    act(() => api.patch(`/api/emails/${email.id}`, f), "Saved", true);
  return (
    <Modal
      title={email.kind === "followup" ? "Follow-up" : "Email details"}
      onClose={onClose}
      wide
      footer={
        tab === "email" ? (
          <>
            {!locked && (
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await api.patch(`/api/emails/${email.id}`, f);
                    await api.post(`/api/emails/${email.id}/test`);
                  }, "Test sent to your own inbox")
                }
              >
                Send test to me
              </button>
            )}
            {!locked && (
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  act(
                    async () => {
                      await api.patch(`/api/emails/${email.id}`, f);
                      await api.post("/api/schedule", {
                        ids: [email.id],
                        mode: "now",
                      });
                    },
                    "Queued to send now",
                    true,
                  )
                }
              >
                <Send size={16} />{" "}
                {["failed", "bounced"].includes(email.status)
                  ? "Resend now"
                  : "Send now"}
              </button>
            )}
            {email.status === "sent" && (
              <button
                className="btn"
                onClick={() =>
                  act(
                    () =>
                      api.patch(`/api/emails/${email.id}`, {
                        status: "replied",
                      }),
                    "Marked as replied",
                    true,
                  )
                }
              >
                Mark replied
              </button>
            )}
            {email.status === "replied" && (
              <button
                className="btn"
                onClick={() =>
                  act(
                    () =>
                      api.patch(`/api/emails/${email.id}`, { status: "sent" }),
                    "Marked as sent",
                    true,
                  )
                }
              >
                Unmark replied
              </button>
            )}
            {!locked && (
              <button className="btn primary" disabled={busy} onClick={save}>
                Save
              </button>
            )}
          </>
        ) : (
          <button className="btn primary" onClick={onClose}>
            Close
          </button>
        )
      }
    >
      <div className="row-between">
        <div className="btn-row">
          <Badge status={email.status} />
          {email.replyCount > 0 && (
            <span className="reply-pill">
              <MessageCircle size={12} /> {email.replyCount}
            </span>
          )}
        </div>
        <span className="muted small">
          {email.batchName}
          {email.sendAt && !email.sentAt
            ? ` · scheduled ${fmtTime(email.sendAt, tz)}`
            : ""}
          {email.sentAt ? ` · sent ${fmtTime(email.sentAt, tz)}` : ""}
        </span>
      </div>
      {sentLike && (
        <div className="seg">
          <button
            className={tab === "email" ? "on" : ""}
            onClick={() => setTab("email")}
          >
            Email
          </button>
          <button
            className={tab === "thread" ? "on" : ""}
            onClick={() => setTab("thread")}
          >
            Conversation{email.replyCount ? ` (${email.replyCount})` : ""}
          </button>
        </div>
      )}
      <div className="taged">
        <Tag size={14} />
        {tags.map((t) => (
          <TagChip
            key={t}
            t={t}
            onX={() => saveTags(tags.filter((x) => x !== t))}
          />
        ))}
        <input
          className="taginput"
          placeholder="Add tag…"
          value={tagTxt}
          list="tag-suggest"
          onChange={(e) => setTagTxt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              addTag(tagTxt);
            }
          }}
          onBlur={() => tagTxt && addTag(tagTxt)}
        />
        <datalist id="tag-suggest">
          {SUGGEST.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </div>
      {tab === "thread" ? (
        <Thread
          email={email}
          tz={tz}
          docs={docs}
          onFollowUp={onFollowUp}
          onChanged={onChanged}
        />
      ) : (
        <>
          <FailurePanel email={email} to={f.to} tz={tz} />
          <div className="form-grid">
            <Field label="To">
              <input
                value={f.to}
                disabled={locked}
                onChange={(e) => set("to", e.target.value)}
              />
            </Field>
            <Field label="Name">
              <input
                value={f.toName}
                disabled={locked}
                onChange={(e) => set("toName", e.target.value)}
              />
            </Field>
          </div>
          <Field label="Subject">
            <input
              value={f.subject}
              disabled={locked}
              onChange={(e) => set("subject", e.target.value)}
            />
          </Field>
          <Field label="Body">
            <textarea
              rows={13}
              value={f.body}
              disabled={locked}
              onChange={(e) => set("body", e.target.value)}
            />
          </Field>
          {email.html && (
            <>
              <span className="lbl">Preview with signature</span>
              <EmailHtml
                id={email.id}
                html={email.html}
                className="mail-preview"
              />
              {f.body !== email.body && (
                <p className="muted small">
                  Save to refresh this preview after editing the message.
                </p>
              )}
            </>
          )}
          <span className="lbl">Attachments</span>
          {docs.length === 0 ? (
            <p className="muted small">No documents uploaded yet.</p>
          ) : (
            <div className="chips">
              {docs.map((d) => (
                <label
                  key={d.id}
                  className={`chip ${f.attachments.includes(d.id) ? "on" : ""}`}
                >
                  <input
                    type="checkbox"
                    hidden
                    disabled={locked}
                    checked={f.attachments.includes(d.id)}
                    onChange={() =>
                      set(
                        "attachments",
                        f.attachments.includes(d.id)
                          ? f.attachments.filter((a) => a !== d.id)
                          : [...f.attachments, d.id],
                      )
                    }
                  />
                  <Paperclip size={13} /> {d.name}
                </label>
              ))}
            </div>
          )}
          {email.status === "sent" && !email.replyCount && !email.parentId && (
            <div className="followbar">
              <span className="muted small">
                No reply yet. Follow-up is due {cfg.followUpDays} days after
                sending.
              </span>
              <div className="btn-row">
                <button
                  className="btn small"
                  onClick={() => onFollowUp(email.id)}
                >
                  <CornerUpLeft size={14} /> Create follow-up
                </button>
                <button
                  className="btn small"
                  onClick={() =>
                    act(
                      () =>
                        api.patch(`/api/emails/${email.id}`, {
                          noFollowUp: !email.noFollowUp,
                        }),
                      email.noFollowUp
                        ? "Follow-up reminders back on"
                        : "Will not remind about this one",
                    )
                  }
                >
                  {email.noFollowUp ? "Remind me again" : "No follow-up needed"}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

function AttachModal({ docs, count, onClose, onSave }) {
  const [pick, setPick] = useState(new Set(docs.map((d) => d.id)));
  return (
    <Modal
      title={`Attachments for ${count} email(s)`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => onSave([...pick])}>
            Apply
          </button>
        </>
      }
    >
      <p className="muted">
        This replaces the attachments on every selected email (sent ones are
        left alone).
      </p>
      {docs.length === 0 ? (
        <p className="muted">Upload documents first.</p>
      ) : (
        <div className="chips">
          {docs.map((d) => (
            <label key={d.id} className={`chip ${pick.has(d.id) ? "on" : ""}`}>
              <input
                type="checkbox"
                hidden
                checked={pick.has(d.id)}
                onChange={() =>
                  setPick((s) => {
                    const n = new Set(s);
                    n.has(d.id) ? n.delete(d.id) : n.add(d.id);
                    return n;
                  })
                }
              />
              <Paperclip size={13} /> {d.name}
            </label>
          ))}
        </div>
      )}
    </Modal>
  );
}

const LIB_KEY = "om_subjects";
const loadLib = () => {
  try {
    const v = JSON.parse(localStorage.getItem(LIB_KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const nameOf = (e) => e.toName || (e.to || "").split("@")[0];
const firstOf = (e) => nameOf(e).trim().split(/\s+/)[0] || "";
const fillSubject = (t, e) =>
  t
    .replace(/\{name\}/gi, nameOf(e))
    .replace(/\{first(?:name)?\}/gi, firstOf(e))
    .replace(/\{email\}/gi, e.to || "");
const MODES = [
  ["replace", "Replace"],
  ["prefix", "Add before"],
  ["suffix", "Add after"],
  ["find", "Find & replace"],
];

// Subject manager: a saved library of subject lines, {name} / {firstName} / {email} placeholders and bulk changes
function SubjectModal({ rows, onClose, onApply }) {
  const toast = useToast();
  const [lib, setLib] = useState(loadLib),
    [mode, setMode] = useState("replace");
  const [a, setA] = useState(""),
    [b, setB] = useState("");
  const save = (next) => {
    setLib(next);
    try {
      localStorage.setItem(LIB_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };
  const editable = rows.filter(
    (e) => !["sent", "replied", "sending"].includes(e.status),
  );
  const skipped = rows.length - editable.length;
  const result = (e) => {
    const cur = e.subject || "";
    if (mode === "replace") return fillSubject(a, e).trim();
    if (mode === "prefix")
      return `${fillSubject(a, e).trimEnd()} ${cur}`.trim();
    if (mode === "suffix")
      return `${cur} ${fillSubject(a, e).trimStart()}`.trim();
    return a ? cur.split(a).join(fillSubject(b, e)) : cur;
  };
  const pairs = editable.map((e) => ({
    id: e.id,
    subject: result(e),
    was: e.subject || "",
  }));
  const changed = pairs.filter((p) => p.subject.trim() && p.subject !== p.was);
  const add = (tok) => setA((x) => x + tok);
  const remember = () => {
    const t = a.trim();
    if (!t || mode !== "replace") return;
    save(
      [
        { id: Date.now().toString(36), text: t, pinned: false },
        ...lib.filter((x) => x.text !== t),
      ].slice(0, 40),
    );
    toast("Saved to your subjects");
  };
  const sorted = [...lib].sort(
    (x, y) => Number(!!y.pinned) - Number(!!x.pinned),
  );
  const apply = () => {
    if (mode === "replace" && a.trim() && !lib.some((x) => x.text === a.trim()))
      save(
        [
          { id: Date.now().toString(36), text: a.trim(), pinned: false },
          ...lib,
        ].slice(0, 40),
      );
    onApply(changed);
  };
  return (
    <Modal
      wide
      title={
        rows.length
          ? `Subjects · ${rows.length} email${rows.length === 1 ? "" : "s"}`
          : "Subjects"
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Close
          </button>
          <button
            className="btn primary"
            disabled={!changed.length}
            onClick={apply}
          >
            Apply to {changed.length} email{changed.length === 1 ? "" : "s"}
          </button>
        </>
      }
    >
      <div className="sm-grid">
        <div className="sm-edit">
          {rows.length === 0 && (
            <p className="muted small">
              Tick emails in the list to apply a subject. You can still build
              your library here.
            </p>
          )}
          <div
            className="seg wide"
            role="tablist"
            aria-label="How to change the subject"
          >
            {MODES.map(([k, l]) => (
              <button
                key={k}
                className={mode === k ? "on" : ""}
                onClick={() => setMode(k)}
                role="tab"
                aria-selected={mode === k}
              >
                {l}
              </button>
            ))}
          </div>
          <Field
            label={
              mode === "find"
                ? "Find"
                : mode === "replace"
                  ? "New subject"
                  : "Text to add"
            }
          >
            <input
              autoFocus
              value={a}
              onChange={(e) => setA(e.target.value)}
              placeholder={
                mode === "replace" ? "Prospective PhD student: {firstName}" : ""
              }
            />
          </Field>
          {mode === "find" && (
            <Field label="Replace with">
              <input value={b} onChange={(e) => setB(e.target.value)} />
            </Field>
          )}
          <div className="sm-tokens">
            <span className="muted small">Insert</span>
            {["{name}", "{firstName}", "{email}"].map((t) => (
              <button
                key={t}
                type="button"
                className="tagchip btn-like"
                onClick={() => add(t)}
              >
                {t}
              </button>
            ))}
            {mode === "replace" && (
              <button
                type="button"
                className="btn small"
                disabled={!a.trim()}
                onClick={remember}
              >
                <Bookmark size={13} /> Save to library
              </button>
            )}
          </div>
          {skipped > 0 && (
            <p className="muted small">
              {skipped} already sent email{skipped === 1 ? " is" : "s are"}{" "}
              skipped: sent subjects cannot change.
            </p>
          )}
          {editable.length > 0 && (
            <div className="sm-preview">
              <strong className="small">Preview</strong>
              {pairs.slice(0, 4).map((p) => (
                <div key={p.id}>
                  <s className="muted small">{p.was || "(none)"}</s>
                  <span>
                    {p.subject || (
                      <span className="muted">(empty: will not change)</span>
                    )}
                  </span>
                </div>
              ))}
              {pairs.length > 4 && (
                <span className="muted small">+ {pairs.length - 4} more</span>
              )}
            </div>
          )}
        </div>
        <div className="sm-lib">
          <strong>Saved subjects</strong>
          {sorted.length === 0 ? (
            <p className="muted small">
              Subjects you apply or save appear here. Click one to use it.
            </p>
          ) : (
            <ul>
              {sorted.map((x) => (
                <li key={x.id}>
                  <button
                    className="sm-use"
                    onClick={() => {
                      setMode("replace");
                      setA(x.text);
                    }}
                    title="Use this subject"
                  >
                    {x.text}
                  </button>
                  <button
                    className={`icon-btn ${x.pinned ? "on" : ""}`}
                    aria-label={x.pinned ? "Unpin" : "Pin to top"}
                    title={x.pinned ? "Unpin" : "Pin to top"}
                    onClick={() =>
                      save(
                        lib.map((y) =>
                          y.id === x.id ? { ...y, pinned: !y.pinned } : y,
                        ),
                      )
                    }
                  >
                    <Star size={14} />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label="Copy"
                    title="Copy"
                    onClick={async () =>
                      (await copyText(x.text))
                        ? toast("Copied")
                        : toast("Could not copy", "err")
                    }
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    className="icon-btn danger"
                    aria-label="Remove"
                    title="Remove from library"
                    onClick={() => save(lib.filter((y) => y.id !== x.id))}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
