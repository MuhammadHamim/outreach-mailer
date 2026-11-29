import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search, MessageCircle, CornerUpLeft, RotateCcw, ExternalLink, CalendarClock, StickyNote, PenLine, EyeOff } from "lucide-react";
import { api } from "../api.js";
import { Empty, useToast } from "../ui.jsx";
import { CategoryChip } from "../Insights.jsx";
import PersonModal from "../PersonModal.jsx";
import { DeadlineChip, DeadlinesModal } from "../Deadlines.jsx";

const DAY = 86400000;
const ago = (ms) => {
  if (!ms) return "";
  const d = Math.floor((Date.now() - ms) / DAY);
  return d < 1 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};
const stop = (e) => e.stopPropagation();
const composeUrl = (email, name) => `/emails?compose=1&to=${encodeURIComponent(email)}&name=${encodeURIComponent(name || "")}`;

// small row of "has notes / log entries / next deadline" under a card
const Extras = ({ c }) =>
  c.hasNotes || c.logCount || c.nextDeadline ? (
    <div className="bchips">
      {c.hasNotes && (
        <span className="kindchip muted-chip" title="Has notes">
          <StickyNote size={11} /> notes
        </span>
      )}
      {c.logCount > 0 && (
        <span className="kindchip muted-chip" title="Entries in the call log">
          {c.logCount} in log
        </span>
      )}
      {c.nextDeadline && <DeadlineChip d={c.nextDeadline} />}
    </div>
  ) : null;

export default function Pipeline() {
  const [data, setData] = useState(null),
    [q, setQ] = useState(""),
    [over, setOver] = useState(""),
    [dragId, setDragId] = useState(""),
    [person, setPerson] = useState(null),
    [dlOpen, setDlOpen] = useState(false);
  const toast = useToast();

  const load = (silent) =>
    api
      .get("/api/pipeline")
      .then(setData)
      .catch((e) => !silent && toast(e.message, "err"));
  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && !dragId && !person && !dlOpen && load(true), 10000);
    return () => clearInterval(t);
  }, [dragId, person, dlOpen]); // eslint-disable-line

  const move = async (id, stage) => {
    // show the move at once, then confirm with the server
    setData((d) => ({
      ...d,
      cards: d.cards.map((c) => (c.id === id ? { ...c, stage: stage || c.stage, manual: !!stage } : c)),
    }));
    try {
      await api.patch(`/api/emails/${id}`, { stage: stage || null });
      if (["meeting", "offer", "declined"].includes(stage)) toast("Moved. Follow-ups for this person are now off.");
    } catch (e) {
      toast(e.message, "err");
    }
    load(true);
  };
  const skip = async (p) => {
    try {
      await api.patch(`/api/professors/${p.id}`, { status: "skip" });
      toast(`${p.name || p.email} removed from the shortlist`);
      load(true);
    } catch (e) {
      toast(e.message, "err");
    }
  };

  const cols = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    const hit = (s) => !needle || s.toLowerCase().includes(needle);
    const cards = data.cards.filter((c) => hit(`${c.to} ${c.toName} ${c.subject} ${c.batchName} ${c.tags.join(" ")}`));
    const prospects = data.prospects.filter((p) => hit(`${p.name} ${p.email} ${p.university} ${p.department} ${p.topics.join(" ")}`));
    return data.stages.map((s) => ({
      ...s,
      prospects: s.virtual ? prospects : [],
      cards: s.virtual
        ? []
        : cards
            .filter((c) => c.stage === s.id)
            .sort((a, b) => (b.lastReplyAt || b.lastContactAt || b.createdAt) - (a.lastReplyAt || a.lastContactAt || a.createdAt)),
    }));
  }, [data, q]);

  const total = (data?.cards.length || 0) + (data?.prospects.length || 0);
  const rem = data?.reminders;
  return (
    <div className="page wide">
      <header className="page-head">
        <div>
          <h1>Pipeline</h1>
          <p className="muted">
            {data ? `${data.prospects.length} shortlisted · ${data.cards.length} contacted or queued` : "Loading…"} · cards move by themselves when you send, follow up or get a reply. Drag a card to set the stage yourself. Click a card for notes, call log and deadlines.
          </p>
        </div>
        <div className="pipe-tools">
          <button className="btn" onClick={() => setDlOpen(true)}>
            <CalendarClock size={15} /> Deadlines{rem?.count > 0 && <span className="bcount warn">{rem.count}</span>}
          </button>
          <div className="input-icon">
            <Search size={16} />
            <input placeholder="Search name, email, tag" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </header>

      {rem?.count > 0 && (
        <div className="rem-strip" role="status">
          <b>Needs attention:</b>
          {rem.items.map((r) => (
            <button key={r.id} className={`dl-chip ${r.state} as-btn`} onClick={() => setDlOpen(true)} title={r.name || ""}>
              {r.title} · {r.label}
            </button>
          ))}
          {rem.count > rem.items.length && <span className="muted small">+{rem.count - rem.items.length} more</span>}
        </div>
      )}

      {!data ? (
        <div className="spinner" />
      ) : total === 0 ? (
        <Empty icon={<CornerUpLeft size={28} />} title="Nothing in the pipeline yet">
          Shortlist professors on the Professors page, or import a list and send your first emails. Everyone you shortlist or contact shows up here.
        </Empty>
      ) : (
        <div className="board" role="list">
          {cols.map((col) => (
            <section
              key={col.id}
              role="listitem"
              className={`bcol s-${col.id} ${over === col.id ? "over" : ""}`}
              onDragOver={(e) => {
                if (col.virtual) return; // nothing can be dropped into "Shortlisted"
                e.preventDefault();
                setOver(col.id);
              }}
              onDragLeave={() => setOver((o) => (o === col.id ? "" : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver("");
                const id = e.dataTransfer.getData("text/plain") || dragId;
                const card = data.cards.find((c) => c.id === id);
                if (card && !col.virtual && card.stage !== col.id) move(id, col.id);
                setDragId("");
              }}
            >
              <div className="bcol-head">
                <b>{col.label}</b>
                <span className="bcount">{col.virtual ? col.prospects.length : col.cards.length}</span>
              </div>
              <div className="bcol-body">
                {col.virtual && col.prospects.length === 0 && (
                  <div className="bempty muted small">
                    Shortlist professors on the <Link to="/professors">Professors</Link> page and they appear here.
                  </div>
                )}
                {!col.virtual && col.cards.length === 0 && <div className="bempty muted small">Empty</div>}

                {col.prospects.map((p) => (
                  <article key={p.id} className="bcard prospect" onClick={() => p.email && setPerson({ address: p.email, name: p.name, sub: [p.department, p.university].filter(Boolean).join(", ") })}>
                    <div className="bcard-top">
                      <strong title={p.email}>{p.name || p.email || "(unknown)"}</strong>
                    </div>
                    <div className="muted small bc-sub" title={`${p.department} ${p.university}`}>
                      {[p.department, p.university].filter(Boolean).join(", ") || "No university saved"}
                    </div>
                    {p.research && <div className="bsnip small">{p.research}</div>}
                    {p.topics.length > 0 && (
                      <div className="bchips">
                        {p.topics.map((t) => (
                          <span key={t} className="kindchip muted-chip">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    <Extras c={p} />
                    <div className="bcard-foot">
                      {p.email ? (
                        <Link className="btn small primary" to={composeUrl(p.email, p.name)} onClick={stop}>
                          <PenLine size={13} /> Write email
                        </Link>
                      ) : (
                        <span className="muted small">No email found</span>
                      )}
                      <button
                        className="icon-btn"
                        title="Remove from shortlist"
                        aria-label="Remove from shortlist"
                        onClick={(e) => {
                          stop(e);
                          skip(p);
                        }}
                      >
                        <EyeOff size={14} />
                      </button>
                    </div>
                  </article>
                ))}

                {col.cards.map((c) => (
                  <article
                    key={c.id}
                    className={`bcard ${c.unread ? "unread" : ""} ${dragId === c.id ? "dragging" : ""}`}
                    draggable
                    onClick={() => setPerson({ address: c.to, name: c.toName, sub: c.subject })}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", c.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragId(c.id);
                    }}
                    onDragEnd={() => {
                      setDragId("");
                      setOver("");
                    }}
                  >
                    <div className="bcard-top">
                      <strong title={c.to}>{c.toName || c.to}</strong>
                      <Link to={`/emails?focus=${c.id}`} className="icon-btn" title="Open conversation" aria-label="Open conversation" onClick={stop}>
                        <ExternalLink size={14} />
                      </Link>
                    </div>
                    <div className="muted small bc-sub" title={c.subject}>
                      {c.subject}
                    </div>
                    {c.snippet && <div className="bsnip small">“{c.snippet}”</div>}
                    <div className="bchips">
                      <CategoryChip id={c.category} />
                      {c.replyCount > 0 && (
                        <span className={`reply-pill ${c.unread ? "new" : ""}`}>
                          <MessageCircle size={12} /> {c.replyCount}
                        </span>
                      )}
                      {c.followUps > 0 && <span className="kindchip">{c.followUps}× follow-up</span>}
                      {c.tags.slice(0, 2).map((t) => (
                        <span key={t} className="kindchip muted-chip">
                          {t}
                        </span>
                      ))}
                    </div>
                    <Extras c={c} />
                    <div className="bcard-foot">
                      <span className="muted small">{c.lastReplyAt ? `Replied ${ago(c.lastReplyAt)}` : c.lastContactAt ? `Sent ${ago(c.lastContactAt)}` : "Not sent yet"}</span>
                      <span className="bmove" onClick={stop}>
                        {c.manual && (
                          <button className="icon-btn" title="Back to automatic stage" aria-label="Back to automatic stage" onClick={() => move(c.id, "")}>
                            <RotateCcw size={13} />
                          </button>
                        )}
                        <select aria-label={`Move ${c.toName || c.to} to…`} value="" onChange={(e) => e.target.value && move(c.id, e.target.value)}>
                          <option value="">Move to…</option>
                          {data.stages
                            .filter((s) => !s.virtual && s.id !== c.stage)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label}
                              </option>
                            ))}
                        </select>
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {person && <PersonModal {...person} onClose={() => setPerson(null)} onChanged={() => load(true)} />}
      {dlOpen && <DeadlinesModal onClose={() => setDlOpen(false)} onChanged={() => load(true)} />}
    </div>
  );
}
