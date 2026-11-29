import { useEffect, useRef, useState } from "react";
import { ExternalLink, Mail, MoreHorizontal, Phone, StickyNote, Trash2, Users } from "lucide-react";
import { api } from "./api.js";
import { Field, Modal, useToast } from "./ui.jsx";
import { DeadlineForm, DeadlineRow } from "./Deadlines.jsx";

const TYPES = {
  note: ["Note", StickyNote],
  call: ["Call", Phone],
  meeting: ["Meeting", Users],
  email: ["Email", Mail],
  other: ["Other", MoreHorizontal],
};
// value for <input type="datetime-local"> in the computer's own time zone
const nowLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const fmt = (ms) => new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

// Everything about one professor in one place: notes, call log, deadlines, and what is known about their research
export default function PersonModal({ address, name, sub, onClose, onChanged }) {
  const toast = useToast();
  const [d, setD] = useState(null),
    [tab, setTab] = useState("log"),
    [notes, setNotes] = useState(""),
    [saved, setSaved] = useState(""),
    [type, setType] = useState("note"),
    [at, setAt] = useState(nowLocal),
    [text, setText] = useState(""),
    [busy, setBusy] = useState(false);
  const first = useRef(true);

  const load = () =>
    api
      .get(`/api/people?address=${encodeURIComponent(address)}`)
      .then((r) => {
        setD(r);
        if (first.current) setNotes(r.notes); // never overwrite what is being typed
        first.current = false;
      })
      .catch((e) => toast(e.message, "err"));
  useEffect(() => {
    load();
  }, [address]); // eslint-disable-line

  const saveNotes = async () => {
    if (!d || notes === d.notes) return;
    try {
      await api.put("/api/people", { address, notes });
      setD((x) => ({ ...x, notes }));
      setSaved("Saved");
      setTimeout(() => setSaved(""), 1500);
      onChanged?.();
    } catch (e) {
      toast(e.message, "err");
    }
  };
  const addLog = async () => {
    setBusy(true);
    try {
      await api.post("/api/people/log", { address, type, text, at: new Date(at).getTime() });
      setText("");
      setAt(nowLocal());
      await load();
      onChanged?.();
    } catch (e) {
      toast(e.message, "err");
    } finally {
      setBusy(false);
    }
  };
  const delLog = async (id) => {
    try {
      await api.post("/api/people/log/delete", { address, id });
      await load();
      onChanged?.();
    } catch (e) {
      toast(e.message, "err");
    }
  };
  const changed = () => {
    load();
    onChanged?.();
  };

  const p = d?.professor;
  return (
    <Modal title={name || address} onClose={() => (saveNotes(), onClose())} wide>
      <div className="muted small" style={{ marginBottom: 10 }}>
        {address}
        {sub ? ` · ${sub}` : ""}
      </div>
      <div className="seg" style={{ marginBottom: 14 }}>
        {[
          ["log", "Notes & log"],
          ["deadlines", `Deadlines${d?.deadlines?.length ? ` (${d.deadlines.length})` : ""}`],
          ["about", "About"],
        ].map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => (saveNotes(), setTab(k))}>
            {l}
          </button>
        ))}
      </div>
      {!d ? (
        <div className="spinner" />
      ) : tab === "log" ? (
        <>
          <Field label="Notes" hint={saved || "Saved when you click away. Only you see this."}>
            <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} placeholder="Research fit, what to mention next time, how they like to be contacted…" />
          </Field>
          <h4 style={{ margin: "16px 0 6px" }}>Call &amp; meeting log</h4>
          <div className="log-add">
            <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
              {Object.entries(TYPES).map(([k, [l]]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} aria-label="When" />
          </div>
          <textarea
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && text.trim() && addLog()}
            placeholder="What happened? What was agreed? What is the next step?  (Ctrl+Enter to add)"
          />
          <button className="btn primary" style={{ marginTop: 8 }} disabled={busy || !text.trim()} onClick={addLog}>
            Add to log
          </button>
          {d.log.length === 0 ? (
            <p className="muted small">Nothing logged yet.</p>
          ) : (
            <ul className="log-list">
              {d.log.map((l) => {
                const [label, Icon] = TYPES[l.type] || TYPES.other;
                return (
                  <li key={l.id}>
                    <span className={`log-type ${l.type}`}>
                      <Icon size={12} /> {label}
                    </span>
                    <time className="muted small">{fmt(l.at)}</time>
                    <button className="icon-btn" aria-label="Delete entry" title="Delete entry" onClick={() => delLog(l.id)}>
                      <Trash2 size={14} />
                    </button>
                    <p>{l.text}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : tab === "deadlines" ? (
        <>
          {d.deadlines.length === 0 ? (
            <p className="muted small">No deadlines for this person yet.</p>
          ) : (
            <ul className="dl-list">
              {d.deadlines.map((x) => (
                <DeadlineRow key={x.id} d={x} onChange={changed} />
              ))}
            </ul>
          )}
          <h4 style={{ margin: "16px 0 6px" }}>Add a deadline, call or reminder</h4>
          <DeadlineForm address={address} name={name} onSaved={changed} />
        </>
      ) : p ? (
        <div className="about">
          <p>
            <b>{[p.title, p.name].filter(Boolean).join(" ")}</b>
            <br />
            <span className="muted">{[p.department, p.university].filter(Boolean).join(", ")}</span>
          </p>
          {p.research && (
            <>
              <h4>Research</h4>
              <p>{p.research}</p>
            </>
          )}
          {p.topics?.length > 0 && (
            <div className="bchips">
              {p.topics.map((t) => (
                <span key={t} className="kindchip muted-chip">
                  {t}
                </span>
              ))}
            </div>
          )}
          {p.recentPapers?.length > 0 && (
            <>
              <h4>Recent papers</h4>
              <ul>
                {p.recentPapers.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </>
          )}
          {p.recruitNote && (
            <>
              <h4>Recruiting</h4>
              <p>{p.recruitNote}</p>
            </>
          )}
          {p.notes && (
            <>
              <h4>Note from the Professors page</h4>
              <p>{p.notes}</p>
            </>
          )}
          <p className="small">
            {[
              [p.homepage, "Homepage"],
              [p.scholar, "Google Scholar"],
              [p.url, "Profile page"],
            ]
              .filter(([u]) => u)
              .map(([u, l]) => (
                <a key={l} href={u} target="_blank" rel="noreferrer" className="link" style={{ marginRight: 14 }}>
                  {l} <ExternalLink size={12} />
                </a>
              ))}
          </p>
        </div>
      ) : (
        <p className="muted">
          This address is not in your Professors list, so there is no research profile to show. Notes, the log and deadlines still work.
        </p>
      )}
    </Modal>
  );
}
