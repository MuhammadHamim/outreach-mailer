import { useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { useToast } from "./ui.jsx";
import { addSubject, hasPlaceholder, loadSubjects, sortSubjects } from "./subjectLibrary.js";

export default function SubjectPicker({ value, onChange, placeholder, autoFocus }) {
  const toast = useToast();
  const [lib, setLib] = useState(loadSubjects);
  const list = sortSubjects(lib);
  const trimmed = (value || "").trim();
  const saved = !!trimmed && lib.some((x) => x.text === trimmed);
  const pick = (id) => { const hit = lib.find((x) => x.id === id); if (hit) onChange(hit.text); };
  const save = () => { setLib(addSubject(trimmed)); toast("Saved to your subjects"); };
  return (
    <>
      <div className="subj-pick">
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} />
        <select aria-label="Saved subjects" title="Use a saved subject" value="" disabled={!list.length} onChange={(e) => pick(e.target.value)}>
          <option value="">{list.length ? `Saved subjects (${list.length})` : "No saved subjects"}</option>
          {list.map((x) => (<option key={x.id} value={x.id}>{x.pinned ? "★ " : ""}{x.text}</option>))}
        </select>
        <button type="button" className="btn small" disabled={!trimmed || saved} onClick={save}
          title={saved ? "Already in your saved subjects" : "Save this subject for next time"}>
          {saved ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}{saved ? "Saved" : "Save"}
        </button>
      </div>
      {hasPlaceholder(value) && (<p className="hint">{"{name}"}, {"{firstName}"} and {"{email}"} are filled in for each recipient.</p>)}
    </>
  );
}
