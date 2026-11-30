export const LIB_KEY = "om_subjects";
const MAX = 40;
export const loadSubjects = () => {
  try { const v = JSON.parse(localStorage.getItem(LIB_KEY) || "[]"); return Array.isArray(v) ? v : []; }
  catch { return []; }
};
export const saveSubjects = (list) => { try { localStorage.setItem(LIB_KEY, JSON.stringify(list)); } catch {} };
export const sortSubjects = (lib) => [...lib].sort((x, y) => Number(!!y.pinned) - Number(!!x.pinned));
export function addSubject(text) {
  const t = String(text || "").trim();
  const lib = loadSubjects();
  if (!t) return lib;
  const old = lib.find((x) => x.text === t);
  const next = [{ id: Date.now().toString(36), text: t, pinned: !!old?.pinned }, ...lib.filter((x) => x.text !== t)].slice(0, MAX);
  saveSubjects(next); return next;
}
const nameOf = (e) => e.toName || (e.to || "").split("@")[0];
const firstOf = (e) => nameOf(e).trim().split(/\s+/)[0] || "";
export const hasPlaceholder = (t) => /\{(name|first(?:name)?|email)\}/i.test(t || "");
export const fillSubject = (t, e) =>
  String(t || "").replace(/\{name\}/gi, nameOf(e)).replace(/\{first(?:name)?\}/gi, firstOf(e)).replace(/\{email\}/gi, e.to || "");
