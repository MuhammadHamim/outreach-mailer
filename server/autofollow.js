// Automatic follow-up sequences.
// Rule: a sent email with no reply gets a follow-up after `followUpDays` days, then another after the
// same gap, up to `autoFollowUpMax` in total. It stops by itself as soon as the professor answers, and it
// never touches emails marked "no follow-up". By default it only creates DRAFTS for you to review;
// switch on "send automatically" and it schedules them (weekday mornings, in your time zone) instead.
import { DateTime } from "luxon";
import * as db from "./db.js";
import { renderFollow, getTemplate, quoteOriginal } from "./followtemplates.js";

const DAY = 86400000;
const MAX_AGE_DAYS = 60; // never chase emails older than this (e.g. when the feature is first switched on)
const PER_RUN = 25; // safety valve: at most this many follow-ups per check
const PENDING = ["draft", "scheduled", "sending", "failed", "bounced", "missed"];

export const DEFAULT_FOLLOWUP_TEXT =
  "Dear Professor {{name}},\n\nI hope you are doing well. I am following up on my previous email below, in case it was missed. I would be very grateful for any update when you have a moment.\n\nThank you very much for your time.\n\nBest regards,";

// next weekday morning (09:00-11:00) in the user's time zone, at least 10 minutes from now
function nextMorning(tz, now = DateTime.now()) {
  let d = now.setZone(tz).startOf("day").plus({ hours: 9, minutes: Math.floor(Math.random() * 120) });
  while (d.toMillis() < now.toMillis() + 10 * 60000 || d.weekday >= 6)
    d = d.plus({ days: 1 }).startOf("day").plus({ hours: 9, minutes: Math.floor(Math.random() * 120) });
  return d.toMillis();
}

export function startAutoFollowUps({ scheduler, getAccount, prepareHtml, buildFollowHtml }) {
  let running = false;

  async function run({ force = false } = {}) {
    const s = scheduler.getSettings();
    if (running || (!force && !s.autoFollowUp)) return { created: 0, skipped: true };
    running = true;
    try {
      const all = await db.list("emails");
      const kids = new Map();
      for (const e of all)
        if (e.parentId) (kids.get(e.parentId) || kids.set(e.parentId, []).get(e.parentId)).push(e);
      const now = Date.now(),
        gap = (s.followUpDays || 7) * DAY,
        max = s.autoFollowUpMax || 2;

      const due = all
        .filter((e) => {
          if (e.status !== "sent" || e.parentId || e.kind === "reply" || e.kind === "followup") return false;
          if (e.replyCount || e.noFollowUp || !e.sentAt || now - e.sentAt > MAX_AGE_DAYS * DAY) return false;
          const ks = kids.get(e.id) || [];
          if (ks.some((k) => k.replyCount || k.status === "replied")) return false; // they answered a follow-up
          if (ks.some((k) => PENDING.includes(k.status))) return false; // one is already waiting
          if (ks.filter((k) => k.kind === "followup").length >= max) return false;
          const last = Math.max(e.sentAt, ...ks.map((k) => k.sentAt || 0));
          return now - last > gap;
        })
        .sort((a, b) => a.sentAt - b.sentAt)
        .slice(0, PER_RUN);
      if (!due.length) return { created: 0 };

      // signature: the one chosen in Settings ("" = none). Not chosen yet = the default signature, as before.
      // The Settings page stores a freshly built copy (same look as in the compose window); the saved HTML is the fallback.
      const sid = s.autoFollowUpSignatureId;
      let sigHtml = "";
      if (sid === null || sid === undefined)
        sigHtml = (await db.list("signatures")).find((x) => x.isDefault)?.html || "";
      else if (sid) {
        const copy = await db.get("settings", "autoFollowUpSig");
        sigHtml = (copy?.id === sid && copy.html) || (await db.get("signatures", sid))?.html || "";
      }
      const sigSafe = sigHtml ? await prepareHtml(sigHtml) : "";
      // attachments: only documents that still exist
      const have = new Set((await db.list("documents")).map((d) => d.id));
      const attachments = (s.autoFollowUpAttachments || []).filter((id) => have.has(id));
      const me = getAccount().name || "me";
      // Which saved template for which follow-up number: #1 uses the Settings template, #2/#3 may have their own.
      // A deleted template falls back to the plain Settings text. A template can carry its own signature + documents.
      const base = await getTemplate(s.autoFollowUpTemplateId).catch(() => null);
      const tplCache = new Map();
      const tplFor = async (n) => {
        const id = (s.autoFollowUpTemplateIds || [])[n - 1];
        if (!id) return base;
        if (!tplCache.has(id)) tplCache.set(id, (await getTemplate(id).catch(() => null)) || base);
        return tplCache.get(id);
      };
      const sigCache = new Map();
      const sigOf = async (t) => {
        if (!t?.sigId) return sigSafe;
        if (!sigCache.has(t.sigId)) {
          const html = t.sigHtml || (await db.get("signatures", t.sigId))?.html || "";
          sigCache.set(t.sigId, html ? await prepareHtml(html) : sigSafe); // signature deleted -> the Settings one
        }
        return sigCache.get(t.sigId);
      };
      let created = 0;
      for (const r of due) {
        const ks = (kids.get(r.id) || []).filter((k) => k.messageId).sort((a, b) => a.sentAt - b.sentAt);
        const refs = [r.messageId, ...ks.map((k) => k.messageId)].filter(Boolean);
        const n = (kids.get(r.id) || []).filter((k) => k.kind === "followup").length + 1;
        const tpl = await tplFor(n);
        const template = tpl?.text || s.autoFollowUpText || DEFAULT_FOLLOWUP_TEXT;
        const sigForThis = await sigOf(tpl);
        const attachForThis = [...new Set([...attachments, ...(tpl?.attachments || []).filter((id) => have.has(id))])];
        const text = renderFollow(template, r, now) + quoteOriginal(r, me);
        const send = !!s.autoFollowUpSend && !!s.autoFollowUp; // a manual "check now" with the feature off only drafts
        const sendAt = send ? nextMorning(s.tz) : null;
        await db.set("emails", db.newId(), {
          batchId: r.batchId,
          batchName: r.batchName,
          to: r.to,
          toName: r.toName,
          subject: /^re:/i.test(r.subject) ? r.subject : `Re: ${r.subject}`,
          body: text,
          html: await buildFollowHtml(text, sigForThis),
          sigHtml: sigForThis,
          attachments: attachForThis,
          status: send ? "scheduled" : "draft",
          kind: "followup",
          auto: true,
          sequence: n,
          parentId: r.id,
          inReplyTo: refs.at(-1),
          references: refs.join(" "),
          tags: ["Follow-up", "Auto"],
          sendAt,
          windowEnd: send ? sendAt + scheduler.graceMs() : null,
          sentAt: null,
          error: null,
          order: 0,
          createdAt: now,
        });
        created++;
      }
      if (created && s.autoFollowUpSend && s.autoFollowUp) await scheduler.reload();
      console.log(`[auto-followup] ${created} follow-up(s) ${s.autoFollowUpSend && s.autoFollowUp ? "scheduled" : "drafted"}`);
      return { created, mode: s.autoFollowUpSend && s.autoFollowUp ? "scheduled" : "draft" };
    } finally {
      running = false;
    }
  }

  const safe = () => run().catch((e) => console.error("[auto-followup]", e.message));
  setTimeout(safe, 60000);
  setInterval(safe, 15 * 60000);
  return { run };
}
