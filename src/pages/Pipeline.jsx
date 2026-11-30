import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Search, MessageCircle, CornerUpLeft, RotateCcw, ExternalLink, CalendarClock, StickyNote, PenLine, EyeOff,
  GripVertical, ChevronLeft, ChevronRight, Pencil, Trash2, Plus, LayoutTemplate, Eye,
} from "lucide-react";
import { api } from "../api.js";
import { Empty, useToast } from "../ui.jsx";
import { CategoryChip } from "../Insights.jsx";
import PersonModal from "../PersonModal.jsx";
import { DeadlineChip, DeadlinesModal } from "../Deadlines.jsx";
import { EditModal } from "./Emails.jsx";

const DAY = 86400000;
const ago = (ms) => {
  if (!ms) return "";
  const d = Math.floor((Date.now() - ms) / DAY);
  return d < 1 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};
const stop = (e) => e.stopPropagation();
const composeUrl = (email, name) => `/emails?compose=1&to=${encodeURIComponent(email)}&name=${encodeURIComponent(name || "")}`;

const MIN_W = 220,
  MAX_W = 640;
const clampW = (w) => Math.min(MAX_W, Math.max(MIN_W, Math.round(w)));
const newStageId = () => `c_${(Math.random().toString(36) + "0000000").slice(2, 8)}`;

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
    [overCard, setOverCard] = useState(""),
    [overCol, setOverCol] = useState(""),
    [dragId, setDragId] = useState(""),
    [dragCol, setDragCol] = useState(""),
    [resizing, setResizing] = useState(false),
    [liveW, setLiveW] = useState({}),
    [edit, setEdit] = useState(""),
    [adding, setAdding] = useState(false),
    [person, setPerson] = useState(null),
    [dlOpen, setDlOpen] = useState(false),
    [view, setView] = useState(null);
  const toast = useToast();
  const nav = useNavigate();
  const clickTimer = useRef(null);
  useEffect(() => () => clearTimeout(clickTimer.current), []);
  const dataRef = useRef(null);
  dataRef.current = data;

  const load = (silent) =>
    api
      .get("/api/pipeline")
      .then(setData)
      .catch((e) => !silent && toast(e.message, "err"));
  useEffect(() => {
    load();
    const t = setInterval(
      () => document.visibilityState === "visible" && !dragId && !dragCol && !resizing && !edit && !adding && !person && !dlOpen && !view && load(true),
      10000,
    );
    return () => clearInterval(t);
  }, [dragId, dragCol, resizing, edit, adding, person, dlOpen, view]); // eslint-disable-line

  // save the board layout (stage names, order, widths, custom stages, card order) and show it at once
  const persist = (stages, cardOrder) => {
    const body = {
      custom: stages.filter((s) => s.custom).map(({ id, label }) => ({ id, label })),
      labels: Object.fromEntries(stages.filter((s) => !s.custom).map((s) => [s.id, s.label])),
      order: stages.map((s) => s.id),
      widths: Object.fromEntries(stages.filter((s) => s.width).map((s) => [s.id, s.width])),
      cardOrder,
    };
    setData((d) => ({ ...d, stages, board: { cardOrder } }));
    return api.post("/api/pipeline/board", body).catch((e) => {
      // most often the server is still the old version (it has no save route yet): restart it
      toast(`Could not save the board layout (${e.message}). Restart the server so the new version is running, then try again.`, "err");
      load(true);
    });
  };
  const stagesNow = () => dataRef.current.stages;
  const orderNow = () => dataRef.current.board?.cardOrder || {};

  const addStage = async (name) => {
    const label = name.trim().slice(0, 40);
    setAdding(false);
    if (!label) return;
    await persist([...stagesNow(), { id: newStageId(), label, custom: true, width: null }], orderNow());
    load(true);
  };
  const renameStage = async (id, value) => {
    setEdit("");
    const label = value.trim().slice(0, 40);
    const cur = stagesNow().find((s) => s.id === id);
    if (!label || !cur || label === cur.label) return;
    await persist(stagesNow().map((s) => (s.id === id ? { ...s, label } : s)), orderNow());
  };
  const removeStage = async (col) => {
    if (!confirm(`Delete the “${col.label}” stage? Its cards go back to the automatic stage.`)) return;
    const co = { ...orderNow() };
    delete co[col.id];
    await persist(stagesNow().filter((s) => s.id !== col.id), co);
    load(true);
  };
  const resetLayout = async () => {
    if (!confirm("Reset the board layout? Stage order, names, widths, card order and your own stages are cleared.")) return;
    await api.post("/api/pipeline/board", {}).catch((e) => toast(e.message, "err"));
    load(true);
  };
  const reorderCols = (from, to) => {
    if (!from || from === to) return;
    const list = [...stagesNow()];
    const a = list.findIndex((s) => s.id === from),
      b = list.findIndex((s) => s.id === to);
    if (a < 0 || b < 0) return;
    const [m] = list.splice(a, 1);
    list.splice(b, 0, m);
    persist(list, orderNow());
  };
  const nudgeCol = (id, dir) => {
    const list = stagesNow(),
      i = list.findIndex((s) => s.id === id);
    if (list[i + dir]) reorderCols(id, list[i + dir].id);
  };
  const startResize = (e, col) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX,
      startW = e.currentTarget.closest(".bcol").getBoundingClientRect().width;
    setResizing(true);
    const onMove = (ev) => setLiveW((w) => ({ ...w, [col.id]: clampW(startW + ev.clientX - startX) }));
    const onUp = (ev) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const w = clampW(startW + ev.clientX - startX);
      setLiveW({});
      setResizing(false);
      persist(stagesNow().map((s) => (s.id === col.id ? { ...s, width: w } : s)), orderNow());
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const autoWidth = (col) => persist(stagesNow().map((s) => (s.id === col.id ? { ...s, width: null } : s)), orderNow());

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
  // drop a card (or a shortlisted professor) into a column, before `beforeId`, or at the end
  const dropCard = async (id, stageId, beforeId) => {
    const d = dataRef.current;
    const prospect = d.prospects.some((p) => p.id === id),
      card = d.cards.find((c) => c.id === id),
      target = cols.find((c) => c.id === stageId);
    if (!target || (!prospect && !card) || prospect !== !!target.virtual) return;
    if (q.trim()) {
      if (!card || card.stage !== stageId) { if (card) move(id, stageId); }
      else toast("Clear the search to change the order of cards", "err");
      return;
    }
    const ids = (target.virtual ? target.prospects : target.cards).map((x) => x.id).filter((x) => x !== id);
    const at = beforeId ? ids.indexOf(beforeId) : -1;
    if (at < 0) ids.push(id);
    else ids.splice(at, 0, id);
    const co = { ...orderNow() };
    for (const k of Object.keys(co)) if (k !== stageId) co[k] = co[k].filter((x) => x !== id);
    co[stageId] = ids;
    await persist(stagesNow(), co);
    if (card && card.stage !== stageId) move(id, stageId);
  };
  const openEmail = async (id) => {
    try {
      const [t, docs, cfg] = await Promise.all([
        api.get(`/api/emails/${id}/thread`), api.get("/api/documents"), api.get("/api/settings"),
      ]);
      setView({ email: t.email, docs, cfg });
    } catch (e) { toast(e.message, "err"); }
  };
  const refreshView = (id) =>
    api.get(`/api/emails/${id}/thread`)
      .then((t) => setView((v) => (v ? { ...v, email: t.email } : v))).catch(() => {});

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
    const saved = data.board?.cardOrder || {};
    // cards you placed by hand keep their order; anything new comes first, newest activity on top
    const arrange = (list, sid) => {
      const rank = new Map((saved[sid] || []).map((id, i) => [id, i]));
      return [...list.filter((x) => !rank.has(x.id)), ...list.filter((x) => rank.has(x.id)).sort((a, b) => rank.get(a.id) - rank.get(b.id))];
    };
    return data.stages.map((s) => ({
      ...s,
      prospects: s.virtual ? arrange(prospects, s.id) : [],
      cards: s.virtual
        ? []
        : arrange(
            cards
              .filter((c) => c.stage === s.id)
              .sort((a, b) => (b.lastReplyAt || b.lastContactAt || b.createdAt) - (a.lastReplyAt || a.lastContactAt || a.createdAt)),
            s.id,
          ),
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
          <button className="btn" onClick={() => setAdding(true)} title="Add your own stage to the board">
            <Plus size={15} /> Add stage
          </button>
          <button className="btn" onClick={resetLayout} title="Back to the default stages, order and widths">
            <LayoutTemplate size={15} /> Reset layout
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
        <div className={`board ${resizing ? "resizing" : ""}`} role="list">
          {cols.map((col) => (
            <section
              key={col.id}
              role="listitem"
              className={`bcol s-${col.id} ${col.custom ? "s-custom" : ""} ${over === col.id ? "over" : ""} ${overCol === col.id && dragCol !== col.id ? "col-over" : ""} ${dragCol === col.id ? "col-dragging" : ""}`}
              style={liveW[col.id] || col.width ? { flex: `0 0 ${liveW[col.id] || col.width}px` } : undefined}
              onDragOver={(e) => {
                if (dragCol) {
                  e.preventDefault();
                  setOverCol(col.id);
                  return;
                }
                if (!dragId) return;
                const isProspect = data.prospects.some((p) => p.id === dragId);
                if (isProspect !== !!col.virtual) return; // shortlisted people only reorder inside "Shortlisted"
                e.preventDefault();
                setOver(col.id);
              }}
              onDragLeave={() => {
                setOver((o) => (o === col.id ? "" : o));
                setOverCol((o) => (o === col.id ? "" : o));
              }}
              onDrop={(e) => {
                e.preventDefault();
                setOver("");
                setOverCol("");
                setOverCard("");
                if (dragCol) {
                  reorderCols(dragCol, col.id);
                  setDragCol("");
                  return;
                }
                const id = e.dataTransfer.getData("text/plain") || dragId;
                if (id) dropCard(id, col.id, null);
                setDragId("");
              }}
            >
              <div className="bcol-head">
                <span
                  className="bcol-grip"
                  draggable
                  title="Drag to move this column"
                  aria-label={`Move ${col.label} column`}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("application/x-col", col.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setDragImage(e.currentTarget.closest(".bcol"), 24, 18);
                    setDragCol(col.id);
                  }}
                  onDragEnd={() => {
                    setDragCol("");
                    setOverCol("");
                  }}
                >
                  <GripVertical size={15} />
                </span>
                {edit === col.id ? (
                  <input
                    className="bcol-rename"
                    autoFocus
                    defaultValue={col.label}
                    maxLength={40}
                    aria-label="Stage name"
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") renameStage(col.id, e.target.value);
                      if (e.key === "Escape") setEdit("");
                    }}
                    onBlur={(e) => renameStage(col.id, e.target.value)}
                  />
                ) : (
                  <b className="bcol-title" title="Double-click to rename" onDoubleClick={() => setEdit(col.id)}>
                    {col.label}
                  </b>
                )}
                <span className="bcount">{col.virtual ? col.prospects.length : col.cards.length}</span>
                <span className="bcol-tools">
                  <button className="icon-btn" onClick={() => nudgeCol(col.id, -1)} title="Move left" aria-label="Move column left">
                    <ChevronLeft size={14} />
                  </button>
                  <button className="icon-btn" onClick={() => nudgeCol(col.id, 1)} title="Move right" aria-label="Move column right">
                    <ChevronRight size={14} />
                  </button>
                  <button className="icon-btn" onClick={() => setEdit(col.id)} title="Rename" aria-label="Rename stage">
                    <Pencil size={13} />
                  </button>
                  {col.custom && (
                    <button className="icon-btn danger" onClick={() => removeStage(col)} title="Delete this stage" aria-label="Delete stage">
                      <Trash2 size={13} />
                    </button>
                  )}
                </span>
              </div>
              <div className="bcol-body">
                {col.virtual && col.prospects.length === 0 && (
                  <div className="bempty muted small">
                    Shortlist professors on the <Link to="/professors">Professors</Link> page and they appear here.
                  </div>
                )}
                {!col.virtual && col.cards.length === 0 && <div className="bempty muted small">Empty</div>}

                {col.prospects.map((p) => (
                  <article
                    key={p.id}
                    className={`bcard prospect ${dragId === p.id ? "dragging" : ""} ${overCard === p.id && dragId !== p.id ? "card-over" : ""}`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", p.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragId(p.id);
                    }}
                    onDragEnd={() => {
                      setDragId("");
                      setOver("");
                      setOverCard("");
                    }}
                    onDragOver={(e) => {
                      if (!dragId || dragCol || !data.prospects.some((x) => x.id === dragId)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setOver(col.id);
                      setOverCard(p.id);
                    }}
                    onDrop={(e) => {
                      if (!dragId || dragCol) return;
                      e.preventDefault();
                      e.stopPropagation();
                      dropCard(dragId, col.id, p.id);
                      setDragId("");
                      setOver("");
                      setOverCard("");
                    }}
                    onClick={() => p.email && setPerson({ address: p.email, name: p.name, sub: [p.department, p.university].filter(Boolean).join(", ") })}>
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
                    className={`bcard ${c.unread ? "unread" : ""} ${dragId === c.id ? "dragging" : ""} ${overCard === c.id && dragId !== c.id ? "card-over" : ""}`}
                    draggable
                    onDragOver={(e) => {
                      if (!dragId || dragCol || data.prospects.some((x) => x.id === dragId)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setOver(col.id);
                      setOverCard(c.id);
                    }}
                    onDrop={(e) => {
                      if (!dragId || dragCol) return;
                      e.preventDefault();
                      e.stopPropagation();
                      dropCard(dragId, col.id, c.id);
                      setDragId("");
                      setOver("");
                      setOverCard("");
                    }}
                    onClick={() => {
                      clearTimeout(clickTimer.current);
                      clickTimer.current = setTimeout(() => setPerson({ address: c.to, name: c.toName, sub: c.subject }), 220);
                    }}
                    onDoubleClick={(e) => {
                      if (e.target.closest("a,button,select,input")) return;
                      clearTimeout(clickTimer.current);
                      openEmail(c.id);
                    }}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", c.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragId(c.id);
                    }}
                    onDragEnd={() => {
                      setDragId("");
                      setOver("");
                      setOverCard("");
                    }}
                  >
                    <div className="bcard-top">
                      <strong title={c.to}>{c.toName || c.to}</strong>
                      <span className="bcard-icons">
                        <button className="icon-btn" title="View the email (or double-click the card)" aria-label="View email"
                          onClick={(e) => { stop(e); openEmail(c.id); }}><Eye size={14} /></button>
                        <Link to={`/emails?focus=${c.id}`} className="icon-btn" title="Open conversation" aria-label="Open conversation" onClick={stop}>
                          <ExternalLink size={14} />
                        </Link>
                      </span>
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
              <span
                className="bcol-resize"
                role="separator"
                aria-orientation="vertical"
                aria-label={`Resize ${col.label} column`}
                title="Drag to resize, double-click for automatic width"
                onPointerDown={(e) => startResize(e, col)}
                onDoubleClick={() => autoWidth(col)}
              />
            </section>
          ))}
          <div className="bcol-add">
            {adding ? (
              <input
                autoFocus
                maxLength={40}
                placeholder="Stage name, then Enter"
                aria-label="New stage name"
                onKeyDown={(e) => {
                  if (e.key === "Enter") addStage(e.target.value);
                  if (e.key === "Escape") setAdding(false);
                }}
                onBlur={(e) => addStage(e.target.value)}
              />
            ) : (
              <button className="btn" onClick={() => setAdding(true)}>
                <Plus size={15} /> Add stage
              </button>
            )}
          </div>
        </div>
      )}

      {person && <PersonModal {...person} onClose={() => setPerson(null)} onChanged={() => load(true)} />}
      {dlOpen && <DeadlinesModal onClose={() => setDlOpen(false)} onChanged={() => load(true)} />}
      {view && (
        <EditModal email={view.email} docs={view.docs} tz={view.cfg.tz} cfg={view.cfg}
          onClose={() => setView(null)}
          onChanged={() => { load(true); refreshView(view.email.id); }}
          onDone={(m) => { toast(m); setView(null); load(true); }}
          onFollowUp={(id) => nav(`/emails?followup=${id}`)} />
      )}
    </div>
  );
}
