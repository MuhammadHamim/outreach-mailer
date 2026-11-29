import { useEffect, useState } from "react";
import { CalendarClock, Download, Trash2 } from "lucide-react";
import { api } from "./api.js";
import { Field, Modal, useToast } from "./ui.jsx";

export const KIND_LABEL = {
  application: "Application deadline",
  scholarship: "Scholarship",
  call: "Call",
  interview: "Interview",
  "follow-up": "Follow-up",
  other: "Other",
};
const REMIND = [
  [0, "On the day"],
  [1, "1 day before"],
  [2, "2 days before"],
  [3, "3 days before"],
  [5, "5 days before"],
  [7, "1 week before"],
  [14, "2 weeks before"],
];

// "Tue, 15 Dec" or "Tue, 15 Dec, 15:00" in the time zone the deadline was saved in
export const whenLabel = (d) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: d.tz,
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(d.allDay ? {} : { hour: "2-digit", minute: "2-digit" }),
  }).format(d.due);

export const DeadlineChip = ({ d }) => (
  <span className={`dl-chip ${d.state}`} title={whenLabel(d)}>
    {d.label}
  </span>
);

export function DeadlineRow({ d, onChange, showWho }) {
  const toast = useToast();
  const run = (fn) => fn().then(onChange).catch((e) => toast(e.message, "err"));
  return (
    <li className={`dl-row ${d.state}`}>
      <input
        type="checkbox"
        checked={!!d.done}
        title={d.done ? "Mark as not done" : "Mark as done"}
        aria-label={`Done: ${d.title}`}
        onChange={() => run(() => api.patch(`/api/deadlines/${d.id}`, { done: !d.done }))}
      />
      <div className="dl-main">
        <b className={d.done ? "struck" : ""}>{d.title}</b>
        <div className="muted small">
          {KIND_LABEL[d.kind] || "Other"} · {whenLabel(d)}
          {showWho && (d.name || d.address) ? ` · ${d.name || d.address}` : ""}
          {d.notes ? ` · ${d.notes}` : ""}
        </div>
      </div>
      <DeadlineChip d={d} />
      <a className="icon-btn" href={`/api/deadlines/${d.id}/ics`} download title="Add to my calendar (.ics)" aria-label="Add to my calendar">
        <CalendarClock size={15} />
      </a>
      <button className="icon-btn" title="Delete" aria-label={`Delete ${d.title}`} onClick={() => run(() => api.del(`/api/deadlines/${d.id}`))}>
        <Trash2 size={15} />
      </button>
    </li>
  );
}

// address given = the deadline belongs to that person; otherwise the person is optional
export function DeadlineForm({ address, name, onSaved }) {
  const toast = useToast();
  const empty = { title: "", kind: "application", date: "", time: "", remindDays: 3, notes: "", address: "" };
  const [f, setF] = useState(empty),
    [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const add = async () => {
    setBusy(true);
    try {
      await api.post("/api/deadlines", { ...f, ...(address ? { address, name } : { name: "" }) });
      setF(empty);
      onSaved?.();
    } catch (e) {
      toast(e.message, "err");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="dl-form">
      <div className="dl-grid">
        <Field label="What">
          <input value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Send transcript, DAAD deadline" />
        </Field>
        <Field label="Type">
          <select value={f.kind} onChange={(e) => set("kind", e.target.value)}>
            {Object.entries(KIND_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Date">
          <input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} />
        </Field>
        <Field label="Time (optional)">
          <input type="time" value={f.time} onChange={(e) => set("time", e.target.value)} />
        </Field>
        <Field label="Remind me">
          <select value={f.remindDays} onChange={(e) => set("remindDays", e.target.value)}>
            {REMIND.map(([n, l]) => (
              <option key={n} value={n}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        {!address && (
          <Field label="Professor email (optional)">
            <input value={f.address} onChange={(e) => set("address", e.target.value)} placeholder="links it to their card" />
          </Field>
        )}
      </div>
      <Field label="Note (optional)">
        <input value={f.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Zoom link, documents needed…" />
      </Field>
      <button className="btn primary" disabled={busy || !f.title.trim() || !f.date} onClick={add}>
        Add deadline
      </button>
    </div>
  );
}

// all deadlines, plus the calendar download
export function DeadlinesModal({ onClose, onChanged }) {
  const [list, setList] = useState(null),
    [showDone, setShowDone] = useState(false);
  const toast = useToast();
  const load = (all = showDone) =>
    api
      .get(`/api/deadlines?all=${all ? 1 : 0}`)
      .then((r) => setList(r.items))
      .catch((e) => toast(e.message, "err"));
  useEffect(() => {
    load();
  }, []); // eslint-disable-line
  const changed = () => {
    load();
    onChanged?.();
  };
  return (
    <Modal
      title="Deadlines & reminders"
      onClose={onClose}
      wide
      footer={
        <>
          <label className="small lint-force" style={{ marginRight: "auto" }}>
            <input
              type="checkbox"
              checked={showDone}
              onChange={(e) => {
                setShowDone(e.target.checked);
                load(e.target.checked);
              }}
            />{" "}
            Show finished ones
          </label>
          <a className="btn" href="/api/deadlines.ics" download title="Open the file in Google, Apple or Outlook calendar">
            <Download size={15} /> Download calendar (.ics)
          </a>
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      {!list ? (
        <div className="spinner" />
      ) : list.length === 0 ? (
        <p className="muted">No deadlines yet. Add one below. You get a reminder on the Dashboard and as a desktop notification.</p>
      ) : (
        <ul className="dl-list">
          {list.map((d) => (
            <DeadlineRow key={d.id} d={d} onChange={changed} showWho />
          ))}
        </ul>
      )}
      <h4 style={{ margin: "18px 0 6px" }}>Add a deadline</h4>
      <DeadlineForm onSaved={changed} />
    </Modal>
  );
}
