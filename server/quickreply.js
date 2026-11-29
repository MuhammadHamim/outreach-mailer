// One-click replies: ready-made answers that match what the professor wrote (interested, wants documents,
// declined...). A click only FILLS the reply box. The student reads and edits it, then presses Send.
import { DateTime } from "luxon";
import * as db from "./db.js";
import { classifyReply } from "./classify.js";

// placeholders: {{name}} professor's name, {{times}} three meeting slots, {{files}} sentence about the documents
export const TEMPLATES = {
  propose: {
    label: "Propose meeting times",
    text: "Dear Professor {{name}},\n\nThank you very much for your kind reply. I would be glad to talk about this further. I could meet online at one of these times:\n\n{{times}}\n\nIf none of these suit you, please suggest a time that works for you and I will adapt.\n\nBest regards,",
  },
  confirm: {
    label: "Confirm a time",
    text: "Dear Professor {{name}},\n\nThank you, that time works well for me. I look forward to speaking with you. Please let me know if you would like me to prepare anything beforehand.\n\nBest regards,",
  },
  send_docs: {
    label: "Send my documents",
    text: "Dear Professor {{name}},\n\nThank you for your reply. {{files}}\n\nPlease let me know if there is anything else I can provide.\n\nBest regards,",
  },
  thank_declined: {
    label: "Thank them, ask for leads",
    text: "Dear Professor {{name}},\n\nThank you for taking the time to reply, I appreciate it. If you happen to know colleagues whose groups may have openings in this area, I would be grateful for any suggestion. I wish you all the best with your research.\n\nBest regards,",
  },
  thank_referral: {
    label: "Thank them for the referral",
    text: "Dear Professor {{name}},\n\nThank you very much for the suggestion. I will contact them as you recommended and will mention your advice.\n\nBest regards,",
  },
  next_steps: {
    label: "Ask about next steps",
    text: "Dear Professor {{name}},\n\nThank you for your reply. Could you let me know what the next steps would be from my side?\n\nBest regards,",
  },
  thanks: {
    label: "Say thank you",
    text: "Dear Professor {{name}},\n\nThank you for your reply. I appreciate your time.\n\nBest regards,",
  },
};

// which answers to offer for which kind of reply; the first one is the suggested one
const BY_CATEGORY = {
  positive: ["propose", "confirm", "next_steps", "thanks"],
  needs_info: ["send_docs", "thanks", "next_steps"],
  declined: ["thank_declined", "thanks"],
  referral: ["thank_referral", "thanks"],
  other: ["thanks", "next_steps", "propose", "send_docs"],
  auto: ["thanks", "next_steps"],
};

const TITLES = /\b(prof(?:essor)?|dr|mr|mrs|ms|miss)\b\.?/gi;
const cleanName = (s) =>
  String(s || "")
    .replace(/<[^>]*>/g, "")
    .replace(TITLES, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Three meeting slots on the next working days, in the user's time zone. */
export function slots(tz, now = DateTime.now()) {
  const hours = [10, 15, 11];
  const out = [];
  let d = now.setZone(tz).plus({ days: 1 });
  while (out.length < 3) {
    if (d.weekday < 6) out.push(`- ${d.set({ hour: hours[out.length], minute: 0 }).toFormat("cccc d LLLL, HH:mm")} (${tz} time)`);
    d = d.plus({ days: 1 });
  }
  return out.join("\n");
}

const stored = async () => (await db.get("settings", "quickReplies"))?.texts || {};

export function render(text, ctx) {
  return String(text)
    .replace(/\{\{\s*name\s*\}\}/gi, ctx.name || "")
    .replace(/\{\{\s*times\s*\}\}/gi, ctx.times || "")
    .replace(/\{\{\s*files\s*\}\}/gi, ctx.files || "")
    .replace(/Professor\s+,/g, "Professor,") // no name known: "Dear Professor ," -> "Dear Professor,"
    .trim();
}

export function registerQuickReplies(app, { wrap, scheduler }) {
  // what to offer under the reply box of one conversation
  app.get(
    "/api/emails/:id/quick-replies",
    wrap(async (req, res) => {
      const e = await db.get("emails", req.params.id);
      if (!e) throw new Error("Not found");
      const root = e.parentId ? (await db.get("emails", e.parentId)) || e : e;
      const incoming = (await db.listWhere("replies", "emailId", e.id)).filter((r) => !r.auto).sort((a, b) => a.date - b.date);
      const last = incoming.at(-1);
      if (!last) return res.json({ category: "none", items: [] }); // nobody has written back yet
      const category = last.category || classifyReply({ text: last.text, subject: last.subject });

      // the documents the first email carried (CV, transcript...) that still exist
      const have = new Map((await db.list("documents")).map((d) => [d.id, d]));
      const attachments = (root.attachments || []).filter((id) => have.has(id));
      const names = attachments.map((id) => have.get(id).name);
      const files = names.length
        ? `As requested, I have attached ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}.`
        : "I will send the documents you asked for shortly.";
      const ctx = { name: cleanName(e.toName || last?.fromName), times: slots(scheduler.getSettings().tz), files };

      const texts = await stored();
      const ids = BY_CATEGORY[category] || BY_CATEGORY.other;
      res.json({
        category,
        items: ids.map((id, i) => ({
          id,
          label: TEMPLATES[id].label,
          primary: i === 0,
          body: render(texts[id] || TEMPLATES[id].text, ctx),
          attachments: id === "send_docs" ? attachments : [],
        })),
      });
    }),
  );

  // the student's own wording of each template (Settings page)
  app.get(
    "/api/quick-replies/templates",
    wrap(async (req, res) => {
      const texts = await stored();
      res.json(
        Object.entries(TEMPLATES).map(([id, t]) => ({ id, label: t.label, default: t.text, text: texts[id] || t.text, custom: !!texts[id] })),
      );
    }),
  );
  app.put(
    "/api/quick-replies/templates",
    wrap(async (req, res) => {
      const { id, text } = req.body || {};
      if (!TEMPLATES[id]) throw new Error("Unknown template");
      const texts = { ...(await stored()) };
      const t = String(text || "").trim().slice(0, 4000);
      if (!t || t === TEMPLATES[id].text) delete texts[id]; // empty or unchanged = back to the built-in text
      else texts[id] = t;
      await db.set("settings", "quickReplies", { texts });
      res.json({ ok: true, custom: !!texts[id] });
    }),
  );
}
