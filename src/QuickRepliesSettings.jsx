import { useEffect, useState } from "react";
import { api } from "./api.js";
import { useToast } from "./ui.jsx";

// Settings card: the student's own wording for each quick reply
export default function QuickRepliesSettings() {
  const toast = useToast();
  const [items, setItems] = useState(null),
    [draft, setDraft] = useState({});
  const load = () =>
    api
      .get("/api/quick-replies/templates")
      .then((r) => {
        setItems(r);
        setDraft(Object.fromEntries(r.map((x) => [x.id, x.text])));
      })
      .catch((e) => toast(e.message, "err"));
  useEffect(() => {
    load();
  }, []); // eslint-disable-line
  const put = async (id, text, msg) => {
    try {
      await api.put("/api/quick-replies/templates", { id, text });
      toast(msg);
      load();
    } catch (e) {
      toast(e.message, "err");
    }
  };
  if (!items) return null;
  return (
    <section className="card pad">
      <h3>Quick replies</h3>
      <p className="muted">
        Under the reply box, the app offers ready-made answers that fit what the professor wrote (interested, wants documents, declined…). One click fills the box, you edit it and press Send. Change the wording here so it sounds like you. Use <code>{"{{name}}"}</code> for the professor's name, <code>{"{{times}}"}</code> for three suggested meeting times and <code>{"{{files}}"}</code> for the sentence about attached documents. Your signature is added in the reply box.
      </p>
      {items.map((t) => (
        <details key={t.id} className="qr-edit">
          <summary>
            {t.label} {t.custom && <span className="cat-chip needs_info">edited</span>}
          </summary>
          <textarea rows={9} value={draft[t.id] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [t.id]: e.target.value }))} />
          <div className="btn-row">
            <button className="btn primary small" disabled={draft[t.id] === t.text} onClick={() => put(t.id, draft[t.id], "Saved")}>
              Save
            </button>
            {t.custom && (
              <button className="btn small" onClick={() => put(t.id, "", "Back to the built-in text")}>
                Back to default
              </button>
            )}
          </div>
        </details>
      ))}
    </section>
  );
}
