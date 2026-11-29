import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search, MessageCircle, CornerUpLeft, RotateCcw, ExternalLink } from "lucide-react";
import { api } from "../api.js";
import { Empty, useToast } from "../ui.jsx";
import { CategoryChip } from "../Insights.jsx";

const DAY = 86400000;
const ago = (ms) => {
  if (!ms) return "";
  const d = Math.floor((Date.now() - ms) / DAY);
  return d < 1 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

export default function Pipeline() {
  const [data, setData] = useState(null),
    [q, setQ] = useState(""),
    [over, setOver] = useState(""),
    [dragId, setDragId] = useState("");
  const toast = useToast();

  const load = (silent) =>
    api
      .get("/api/pipeline")
      .then(setData)
      .catch((e) => !silent && toast(e.message, "err"));
  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && !dragId && load(true), 10000);
    return () => clearInterval(t);
  }, [dragId]); // eslint-disable-line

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

  const cols = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    const cards = data.cards.filter(
      (c) => !needle || `${c.to} ${c.toName} ${c.subject} ${c.batchName} ${c.tags.join(" ")}`.toLowerCase().includes(needle),
    );
    return data.stages.map((s) => ({
      ...s,
      cards: cards
        .filter((c) => c.stage === s.id)
        .sort((a, b) => (b.lastReplyAt || b.lastContactAt || b.createdAt) - (a.lastReplyAt || a.lastContactAt || a.createdAt)),
    }));
  }, [data, q]);

  const total = data?.cards.length || 0;
  return (
    <div className="page wide">
      <header className="page-head">
        <div>
          <h1>Pipeline</h1>
          <p className="muted">
            {data ? `${total} professors contacted or queued` : "Loading…"} · cards move by themselves when you send,
            follow up or get a reply. Drag a card to set the stage yourself.
          </p>
        </div>
        <div className="input-icon">
          <Search size={16} />
          <input placeholder="Search name, email, tag" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </header>
      {!data ? (
        <div className="spinner" />
      ) : total === 0 ? (
        <Empty icon={<CornerUpLeft size={28} />} title="Nothing in the pipeline yet">
          Import a list and send your first emails. Every professor you contact shows up here.
        </Empty>
      ) : (
        <div className="board" role="list">
          {cols.map((col) => (
            <section
              key={col.id}
              role="listitem"
              className={`bcol s-${col.id} ${over === col.id ? "over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(col.id);
              }}
              onDragLeave={() => setOver((o) => (o === col.id ? "" : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver("");
                const id = e.dataTransfer.getData("text/plain") || dragId;
                const card = data.cards.find((c) => c.id === id);
                if (card && card.stage !== col.id) move(id, col.id);
                setDragId("");
              }}
            >
              <div className="bcol-head">
                <b>{col.label}</b>
                <span className="bcount">{col.cards.length}</span>
              </div>
              <div className="bcol-body">
                {col.cards.length === 0 && <div className="bempty muted small">Empty</div>}
                {col.cards.map((c) => (
                  <article
                    key={c.id}
                    className={`bcard ${c.unread ? "unread" : ""} ${dragId === c.id ? "dragging" : ""}`}
                    draggable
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
                      <Link to={`/emails?focus=${c.id}`} className="icon-btn" title="Open conversation" aria-label="Open conversation">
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
                    <div className="bcard-foot">
                      <span className="muted small">
                        {c.lastReplyAt
                          ? `Replied ${ago(c.lastReplyAt)}`
                          : c.lastContactAt
                            ? `Sent ${ago(c.lastContactAt)}`
                            : "Not sent yet"}
                      </span>
                      <span className="bmove">
                        {c.manual && (
                          <button className="icon-btn" title="Back to automatic stage" aria-label="Back to automatic stage" onClick={() => move(c.id, "")}>
                            <RotateCcw size={13} />
                          </button>
                        )}
                        <select
                          aria-label={`Move ${c.toName || c.to} to…`}
                          value=""
                          onChange={(e) => e.target.value && move(c.id, e.target.value)}
                        >
                          <option value="">Move to…</option>
                          {data.stages
                            .filter((s) => s.id !== c.stage)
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
    </div>
  );
}
