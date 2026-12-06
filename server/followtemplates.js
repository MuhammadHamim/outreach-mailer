// Saved follow-up messages ("templates") + the placeholders they can use.
// Used by: the Follow up window (manual), and Settings -> Automatic follow-ups.
import * as db from "./db.js";

const COLLECTION = "followTemplates";

// key -> label shown on the insert buttons in the UI
export const FOLLOW_PLACEHOLDERS = [
  { key: "name", label: "Name", hint: "Professor's name" },
  { key: "university", label: "University", hint: "Batch name of the email" },
  { key: "subject", label: "Subject", hint: "Subject of your first email" },
  { key: "email", label: "Email", hint: "Professor's email address" },
  { key: "date", label: "Date sent", hint: "When your first email was sent" },
  { key: "days", label: "Days ago", hint: "Days since your first email" },
];

/** Fill {{placeholders}} for one person. Unknown placeholders are left as they are. */
export function renderFollow(text, e = {}, now = Date.now()) {
  const sent = e.sentAt || null;
  const map = {
    name: e.toName || "",
    university: e.batchName || "",
    batch: e.batchName || "",
    subject: e.subject || "",
    email: e.to || "",
    date: sent ? new Date(sent).toDateString() : "",
    days: sent ? String(Math.max(0, Math.round((now - sent) / 86400000))) : "",
  };
  return String(text || "")
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k.toLowerCase() in map ? map[k.toLowerCase()] : m))
    .replace(/Professor\s+,/g, "Professor,"); // no name known: "Dear Professor ," -> "Dear Professor,"
}

export const getTemplate = (id) => (id ? db.get(COLLECTION, String(id)) : null);

export function registerFollowTemplates(app, { wrap, builtinText = "" }) {
  app.get(
    "/api/followup-templates",
    wrap(async (req, res) => {
      const items = (await db.list(COLLECTION)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      res.json({
        items: items.map(({ id, name, text }) => ({ id, name, text })),
        placeholders: FOLLOW_PLACEHOLDERS,
        builtin: builtinText,
      });
    }),
  );

  // create (no id) or update (id)
  app.post(
    "/api/followup-templates",
    wrap(async (req, res) => {
      const name = String(req.body?.name || "").trim().slice(0, 80);
      const text = String(req.body?.text || "").trim().slice(0, 4000);
      if (!name) throw new Error("Give the template a name");
      if (!text) throw new Error("The template message is empty");
      const old = req.body?.id ? await db.get(COLLECTION, String(req.body.id)) : null;
      const id = old?.id || db.newId();
      await db.set(COLLECTION, id, { name, text, createdAt: old?.createdAt || Date.now(), updatedAt: Date.now() });
      res.json({ id, name, text });
    }),
  );

  app.delete(
    "/api/followup-templates/:id",
    wrap(async (req, res) => {
      await db.remove(COLLECTION, req.params.id);
      res.json({ ok: true });
    }),
  );
}
