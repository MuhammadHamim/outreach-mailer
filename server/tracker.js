// Notes, call log and deadlines for the people in the pipeline, reminders, and the .ics calendar export.
// Everything is keyed by the professor's EMAIL ADDRESS, so a person's notes follow them from the
// "Shortlisted" column to the first email, the reply, the call and the final answer.
import { createHash } from "node:crypto";
import { DateTime } from "luxon";
import * as db from "./db.js";

const DAY = 86400000;
const norm = (s) => String(s || "").trim().toLowerCase();
const personId = (address) => `p_${createHash("sha1").update(norm(address)).digest("hex").slice(0, 22)}`;

export const LOG_TYPES = ["note", "call", "meeting", "email", "other"];
export const KINDS = {
  application: "Application deadline",
  scholarship: "Scholarship",
  call: "Call",
  interview: "Interview",
  "follow-up": "Follow-up",
  other: "Other",
};
const MAX_LOG = 300;

// ---------- deadlines ----------
function parseDue(date, time, tz) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) throw new Error("Pick a date");
  const t = /^\d{2}:\d{2}$/.test(String(time || "")) ? time : "";
  const dt = DateTime.fromISO(t ? `${date}T${t}` : date, { zone: tz });
  if (!dt.isValid) throw new Error("That date or time is not valid");
  return { date, time: t, allDay: !t, due: dt.toMillis(), tz };
}
const endOf = (d) => (d.allDay ? DateTime.fromMillis(d.due, { zone: d.tz }).plus({ days: 1 }).toMillis() : d.due);

/** A deadline as the app shows it: with its state ("overdue", "today", "soon", "later", "done") and a short label. */
export function view(d, now = Date.now()) {
  const zone = d.tz || "UTC";
  const end = endOf(d);
  const days = Math.round(
    DateTime.fromMillis(d.due, { zone }).startOf("day").diff(DateTime.fromMillis(now, { zone }).startOf("day"), "days").days,
  );
  let state = "later",
    label = days === 1 ? "tomorrow" : `in ${days} days`;
  if (d.done) {
    state = "done";
    label = "done";
  } else if (now > end) {
    const n = Math.max(1, Math.ceil((now - end) / DAY));
    state = "overdue";
    label = d.allDay || now - d.due >= DAY ? `overdue by ${n} day${n > 1 ? "s" : ""}` : "overdue";
  } else if (days <= 0) {
    state = "today";
    label = "today";
  } else if (now >= d.due - (d.remindDays || 0) * DAY) state = "soon";
  return { ...d, state, label, days };
}

const cleanDeadline = (b, tz, old = {}) => {
  const out = {};
  if ("title" in b || !old.id) {
    const title = String(b.title ?? "").trim().slice(0, 120);
    if (!title) throw new Error("Give the deadline a title");
    out.title = title;
  }
  if ("kind" in b || !old.id) out.kind = KINDS[b.kind] ? b.kind : "other";
  if ("notes" in b) out.notes = String(b.notes || "").slice(0, 1000);
  if ("remindDays" in b || !old.id) {
    const n = parseInt(b.remindDays);
    out.remindDays = Number.isFinite(n) ? Math.max(0, Math.min(30, n)) : 3;
  }
  if ("date" in b || "time" in b || !old.id)
    Object.assign(out, parseDue(b.date ?? old.date, "time" in b ? b.time : old.time, tz));
  if ("done" in b) {
    out.done = !!b.done;
    out.doneAt = b.done ? Date.now() : null;
  }
  return out;
};

/** Reminders that need attention now: overdue, today, or inside their "remind me N days before" window. */
export async function upcomingReminders(limit = 8) {
  const now = Date.now();
  const items = (await db.list("deadlines"))
    .map((d) => view(d, now))
    .filter((d) => ["overdue", "today", "soon"].includes(d.state))
    .sort((a, b) => a.due - b.due);
  return {
    count: items.length,
    items: items.slice(0, limit).map(({ id, title, kind, name, address, state, label, due, allDay, tz }) => ({ id, title, kind, name, address, state, label, due, allDay, tz })),
  };
}
export async function deadlinesFor(address) {
  const key = norm(address);
  return (await db.list("deadlines")).filter((d) => norm(d.address) === key).map((d) => view(d)).sort((a, b) => a.due - b.due);
}
/** For the pipeline cards: address -> next open deadline. */
export async function nextDeadlines() {
  const map = new Map();
  for (const d of (await db.list("deadlines")).map((x) => view(x)).filter((x) => x.state !== "done" && x.address).sort((a, b) => a.due - b.due)) {
    const k = norm(d.address);
    if (!map.has(k)) map.set(k, { id: d.id, title: d.title, due: d.due, allDay: d.allDay, tz: d.tz, state: d.state, label: d.label });
  }
  return map;
}
export async function contactsMap() {
  return new Map((await db.list("contacts")).map((c) => [norm(c.address), c]));
}

// ---------- .ics ----------
const esc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// lines may not be longer than 75 bytes; continuation lines start with one space
const fold = (line) => {
  const out = [];
  let cur = "",
    bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = ch;
      bytes = b;
    } else {
      cur += ch;
      bytes += b;
    }
  }
  out.push(cur);
  return out.join("\r\n ");
};
const utc = (ms) => DateTime.fromMillis(ms, { zone: "utc" }).toFormat("yyyyLLdd'T'HHmmss'Z'");
const ymd = (iso) => iso.replace(/-/g, "");

function alarm(d) {
  const n = d.remindDays || 0;
  let trigger;
  if (d.allDay) {
    // an all-day event starts at 00:00: fire the reminder at 09:00, n days before
    const h = n * 24 - 9;
    trigger = h >= 0 ? `-PT${h}H` : `PT${-h}H`;
  } else trigger = n > 0 ? `-P${n}D` : "-PT15M";
  return ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(d.title)}`, `TRIGGER:${trigger}`, "END:VALARM"];
}
function event(d, now) {
  const L = ["BEGIN:VEVENT", `UID:${d.id}@outreach-mailer`, `DTSTAMP:${utc(now)}`];
  if (d.allDay) {
    L.push(`DTSTART;VALUE=DATE:${ymd(d.date)}`);
    L.push(`DTEND;VALUE=DATE:${ymd(DateTime.fromISO(d.date).plus({ days: 1 }).toISODate())}`);
  } else {
    L.push(`DTSTART:${utc(d.due)}`, `DTEND:${utc(d.due + (["call", "interview"].includes(d.kind) ? 30 : 15) * 60000)}`);
  }
  const who = d.name || d.address;
  L.push(`SUMMARY:${esc(`${d.done ? "✓ " : ""}${d.title}${who ? ` (${who})` : ""}`)}`);
  const desc = [KINDS[d.kind] || "", who ? `Person: ${who}${d.address && d.name ? ` <${d.address}>` : ""}` : "", d.notes || ""].filter(Boolean).join("\n");
  if (desc) L.push(`DESCRIPTION:${esc(desc)}`);
  L.push(`CATEGORIES:${esc(KINDS[d.kind] || "Other")}`, "TRANSP:TRANSPARENT", ...alarm(d), "END:VEVENT");
  return L;
}
export function toIcs(list, now = Date.now()) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Outreach Mailer//Deadlines//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Outreach deadlines", ...list.flatMap((d) => event(d, now)), "END:VCALENDAR"];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

// ---------- routes ----------
export function registerTracker(app, { wrap, scheduler }) {
  const tz = () => scheduler.getSettings().tz;
  const address = (req) => {
    const a = norm(req.query?.address ?? req.body?.address);
    if (!/^\S+@\S+\.\S+$/.test(a)) throw new Error("That person has no email address");
    return a;
  };
  const load = async (a) => (await db.get("contacts", personId(a))) || { address: a, notes: "", log: [] };
  const save = (a, c) => db.set("contacts", personId(a), { ...c, address: a, updatedAt: Date.now() });

  async function professorFor(a) {
    const p = (await db.list("professors")).find((x) => norm(x.email) === a || (x.otherEmails || []).some((e) => norm(e) === a));
    if (!p) return null;
    const { id, name, email, university, department, title, research, topics, domains, recentPapers, recruiting, recruitNote, homepage, scholar, url, notes } = p;
    return { id, name, email, university, department, title, research, topics, domains, recentPapers, recruiting, recruitNote, homepage, scholar, url, notes };
  }

  app.get(
    "/api/people",
    wrap(async (req, res) => {
      const a = address(req),
        c = await load(a);
      res.json({
        address: a,
        notes: c.notes || "",
        log: [...(c.log || [])].sort((x, y) => y.at - x.at),
        deadlines: await deadlinesFor(a),
        professor: await professorFor(a),
        tz: tz(),
      });
    }),
  );
  app.put(
    "/api/people",
    wrap(async (req, res) => {
      const a = address(req),
        c = await load(a);
      await save(a, { ...c, notes: String(req.body.notes || "").slice(0, 8000) });
      res.json({ ok: true });
    }),
  );
  app.post(
    "/api/people/log",
    wrap(async (req, res) => {
      const a = address(req),
        c = await load(a);
      const text = String(req.body.text || "").trim().slice(0, 2000);
      if (!text) throw new Error("Write something first");
      const at = Number(req.body.at) || Date.now();
      const entry = { id: db.newId(), type: LOG_TYPES.includes(req.body.type) ? req.body.type : "note", text, at, createdAt: Date.now() };
      await save(a, { ...c, log: [...(c.log || []), entry].sort((x, y) => x.at - y.at).slice(-MAX_LOG) });
      res.json(entry);
    }),
  );
  app.post(
    "/api/people/log/delete",
    wrap(async (req, res) => {
      const a = address(req),
        c = await load(a);
      await save(a, { ...c, log: (c.log || []).filter((x) => x.id !== req.body.id) });
      res.json({ ok: true });
    }),
  );

  // deadlines
  app.get(
    "/api/deadlines",
    wrap(async (req, res) => {
      const all = req.query.all === "1";
      const list = (await db.list("deadlines")).map((d) => view(d)).filter((d) => all || d.state !== "done");
      res.json({ tz: tz(), items: list.sort((a, b) => a.due - b.due) });
    }),
  );
  app.post(
    "/api/deadlines",
    wrap(async (req, res) => {
      const b = req.body || {},
        a = norm(b.address);
      if (a && !/^\S+@\S+\.\S+$/.test(a)) throw new Error("Invalid email address");
      const doc = { ...cleanDeadline(b, tz()), address: a, name: String(b.name || "").slice(0, 120), done: false, doneAt: null, createdAt: Date.now() };
      const id = db.newId();
      await db.set("deadlines", id, doc);
      res.json(view({ id, ...doc }));
    }),
  );
  app.patch(
    "/api/deadlines/:id",
    wrap(async (req, res) => {
      const old = await db.get("deadlines", req.params.id);
      if (!old) throw new Error("Not found");
      await db.update("deadlines", old.id, cleanDeadline(req.body || {}, old.tz || tz(), old));
      res.json(view(await db.get("deadlines", old.id)));
    }),
  );
  app.delete(
    "/api/deadlines/:id",
    wrap(async (req, res) => {
      await db.remove("deadlines", req.params.id);
      res.json({ ok: true });
    }),
  );
  const sendIcs = (res, list, name) => {
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${name}.ics"`);
    res.send(toIcs(list));
  };
  app.get(
    "/api/deadlines.ics",
    wrap(async (req, res) => {
      const all = req.query.all === "1";
      const list = (await db.list("deadlines")).map((d) => view(d)).filter((d) => all || d.state !== "done");
      sendIcs(res, list.sort((a, b) => a.due - b.due), "outreach-deadlines");
    }),
  );
  app.get(
    "/api/deadlines/:id/ics",
    wrap(async (req, res) => {
      const d = await db.get("deadlines", req.params.id);
      if (!d) throw new Error("Not found");
      sendIcs(res, [view(d)], "deadline");
    }),
  );
}
