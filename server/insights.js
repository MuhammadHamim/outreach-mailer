// Extra read-only views over the data: pre-send check, application pipeline, reply analytics.
import { DateTime } from "luxon";
import * as db from "./db.js";
import { lintEmail, summarize } from "./lint.js";
import { CATEGORIES, classifyReply } from "./classify.js";
import { contactsMap, nextDeadlines, upcomingReminders } from "./tracker.js";

const norm = (s) => String(s || "").trim().toLowerCase();
const isRoot = (e) => !e.parentId && e.kind !== "reply" && e.kind !== "followup";
const DAY = 86400000;

export const STAGES = [
  { id: "queued", label: "Queued" },
  { id: "sent", label: "Sent" },
  { id: "followed", label: "Followed up" },
  { id: "replied", label: "Replied" },
  { id: "meeting", label: "Call / meeting" },
  { id: "offer", label: "Accepted" },
  { id: "declined", label: "Declined / closed" },
];
export const STAGE_IDS = STAGES.map((s) => s.id);

// ---------- board layout: custom stages, column order / widths / names, card order ----------
const BOARD_ID = "pipelineBoard";
const CUSTOM_RE = /^c_[a-z0-9]{4,12}$/;
const cleanLabel = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 40);

async function loadBoard() {
  const b = (await db.get("settings", BOARD_ID)) || {};
  return {
    custom: (b.custom || []).filter((c) => CUSTOM_RE.test(c.id) && cleanLabel(c.label)).map((c) => ({ id: c.id, label: cleanLabel(c.label) })),
    labels: b.labels || {},
    order: b.order || [],
    widths: b.widths || {},
    cardOrder: b.cardOrder || {},
  };
}
/** Built-in stage ids plus the ones you added yourself. */
export async function stageIds() {
  return [...STAGE_IDS, ...(await loadBoard()).custom.map((c) => c.id)];
}
function sanitizeBoard(body) {
  const custom = [],
    seen = new Set();
  for (const c of Array.isArray(body?.custom) ? body.custom.slice(0, 12) : []) {
    const label = cleanLabel(c?.label);
    if (CUSTOM_RE.test(c?.id) && label && !seen.has(c.id)) {
      seen.add(c.id);
      custom.push({ id: c.id, label });
    }
  }
  const valid = new Set(["shortlist", ...STAGE_IDS, ...custom.map((c) => c.id)]);
  const labels = {};
  for (const [k, v] of Object.entries(body?.labels || {}))
    if (k === "shortlist" || STAGE_IDS.includes(k)) {
      const l = cleanLabel(v);
      if (l) labels[k] = l;
    }
  const order = [...new Set((Array.isArray(body?.order) ? body.order : []).filter((x) => valid.has(x)))];
  const widths = {};
  for (const [k, v] of Object.entries(body?.widths || {}))
    if (valid.has(k) && Number.isFinite(+v)) widths[k] = Math.min(640, Math.max(220, Math.round(+v)));
  const cardOrder = {};
  for (const [k, v] of Object.entries(body?.cardOrder || {}))
    if (valid.has(k) && Array.isArray(v)) cardOrder[k] = [...new Set(v.map(String))].slice(0, 2000);
  return { custom, labels, order, widths, cardOrder };
}

// ---------- pre-send check ----------
/** Lint stored emails. Also looks up earlier emails to the same address. */
export async function lintRows(rows) {
  const all = await db.list("emails");
  const sentBy = new Map();
  for (const e of all)
    if (["sent", "replied"].includes(e.status) && isRoot(e))
      (sentBy.get(norm(e.to)) || sentBy.set(norm(e.to), []).get(norm(e.to))).push(e);
  const out = rows.map((r) => ({
    id: r.id,
    to: r.to,
    toName: r.toName || "",
    issues: lintEmail(r, {
      priorSent: (sentBy.get(norm(r.to)) || [])
        .filter((x) => x.id !== r.id)
        .sort((a, b) => b.sentAt - a.sentAt),
    }),
  }));
  return { rows: out, ...summarize(out) };
}

/** One readable sentence for the error shown when sending is blocked. */
export const blockMessage = (lint) => {
  const bad = lint.rows.filter((r) => r.issues.some((i) => i.level === "error")).slice(0, 3);
  const detail = bad
    .map((r) => `${r.toName || r.to}: ${r.issues.find((i) => i.level === "error").msg}`)
    .join("; ");
  return `Fix ${lint.withErrors} email${lint.withErrors === 1 ? "" : "s"} before sending. ${detail}${lint.withErrors > 3 ? "…" : ""}`;
};

// ---------- pipeline ----------
function buildThreads(emails, replies) {
  const byId = new Map(emails.map((e) => [e.id, e]));
  const kids = new Map();
  for (const e of emails)
    if (e.parentId) (kids.get(e.parentId) || kids.set(e.parentId, []).get(e.parentId)).push(e);
  const rootOf = (id) => {
    const e = byId.get(id);
    return e?.parentId && byId.has(e.parentId) ? e.parentId : id;
  };
  const repliesOf = new Map();
  for (const r of replies) {
    const root = rootOf(r.emailId);
    (repliesOf.get(root) || repliesOf.set(root, []).get(root)).push({
      ...r,
      category: r.category || classifyReply({ text: r.text, subject: r.subject, auto: r.auto }),
    });
  }
  return { kids, repliesOf };
}

function deriveStage(root, kids, replies, valid) {
  if (valid.has(root.stage)) return root.stage;
  const real = replies.filter((r) => !r.auto).sort((a, b) => b.date - a.date);
  if (real.length || root.status === "replied" || kids.some((k) => k.status === "replied"))
    return real[0]?.category === "declined" ? "declined" : "replied";
  if (root.status === "sent")
    return kids.some((k) => k.kind === "followup" && k.status === "sent") ? "followed" : "sent";
  return "queued";
}

async function pipeline() {
  const board = await loadBoard();
  const valid = new Set([...STAGE_IDS, ...board.custom.map((c) => c.id)]);
  const emails = await db.list("emails");
  const { kids, repliesOf } = buildThreads(emails, await db.list("replies"));
  const [contacts, nextDl] = await Promise.all([contactsMap(), nextDeadlines()]);
  const roots = emails.filter(isRoot);
  const cards = roots.map((root) => {
    const ks = kids.get(root.id) || [],
      rs = repliesOf.get(root.id) || [],
      real = rs.filter((r) => !r.auto).sort((a, b) => b.date - a.date),
      person = contacts.get(norm(root.to));
    const outgoing = [root, ...ks].filter((m) => m.sentAt);
    return {
      id: root.id,
      to: root.to,
      toName: root.toName || "",
      subject: root.subject,
      batchName: root.batchName || "",
      tags: root.tags || [],
      status: root.status,
      stage: deriveStage(root, ks, rs, valid),
      manual: valid.has(root.stage),
      category: real[0]?.category || root.replyCategory || "",
      replyCount: rs.filter((r) => !r.auto).length,
      unread: (root.unread || 0) + ks.reduce((n, k) => n + (k.unread || 0), 0),
      followUps: ks.filter((k) => k.kind === "followup" && k.status === "sent").length,
      sentAt: root.sentAt || null,
      lastContactAt: outgoing.length ? Math.max(...outgoing.map((m) => m.sentAt)) : null,
      lastReplyAt: real[0]?.date || null,
      snippet: real[0] ? String(real[0].text || "").replace(/\s+/g, " ").slice(0, 140) : "",
      hasNotes: !!person?.notes?.trim(),
      logCount: (person?.log || []).length,
      nextDeadline: nextDl.get(norm(root.to)) || null,
      createdAt: root.createdAt || 0,
    };
  });
  // shortlisted professors nobody has written to yet
  const emailed = new Set(roots.map((r) => norm(r.to)));
  const prospects = (await db.list("professors"))
    .filter((p) => p.status === "shortlist" && !emailed.has(norm(p.email)) && !(p.otherEmails || []).some((e) => emailed.has(norm(e))))
    .map((p) => {
      const key = norm(p.email),
        person = contacts.get(key);
      return {
        id: p.id,
        name: p.name || "",
        email: p.email || "",
        university: p.university || "",
        department: p.department || "",
        title: p.title || "",
        topics: (p.topics || []).slice(0, 4),
        research: String(p.research || "").slice(0, 160),
        recruiting: p.recruiting || "",
        hasNotes: !!(person?.notes?.trim() || p.notes),
        logCount: (person?.log || []).length,
        nextDeadline: nextDl.get(key) || null,
      };
    })
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const base = [{ id: "shortlist", label: "Shortlisted", virtual: true }, ...STAGES, ...board.custom.map((c) => ({ ...c, custom: true }))].map((s) => ({
    ...s,
    label: board.labels[s.id] || s.label,
    width: board.widths[s.id] || null,
  }));
  const rank = new Map(board.order.map((id, i) => [id, i]));
  const stages = base
    .map((s, i) => ({ s, k: rank.has(s.id) ? rank.get(s.id) : 1000 + i }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.s);
  return {
    stages,
    board: { cardOrder: board.cardOrder },
    categories: CATEGORIES,
    cards,
    prospects,
    reminders: await upcomingReminders(8),
  };
}

// ---------- analytics ----------
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const DAYPARTS = [
  ["Early (5-9)", 5, 9],
  ["Morning (9-12)", 9, 12],
  ["Afternoon (12-17)", 12, 17],
  ["Evening (17-22)", 17, 22],
];
const daypart = (h) => DAYPARTS.find(([, a, b]) => h >= a && h < b)?.[0] || "Night (22-5)";
const domainGroup = (addr) => {
  const host = norm(addr).split("@")[1] || "";
  const parts = host.split(".");
  const tld = parts.at(-1) || "";
  if (tld.length === 2) return `.${tld}`; // country domains: .de .nl .cn .uk
  if (parts.includes("edu")) return ".edu";
  return "other (.com, .org...)";
};
const bump = (map, key, replied) => {
  const r = map.get(key) || { name: key, sent: 0, replied: 0 };
  r.sent++;
  if (replied) r.replied++;
  map.set(key, r);
};
const rate = (r) => ({ ...r, rate: r.sent ? r.replied / r.sent : 0 });

async function analytics(tz) {
  const emails = await db.list("emails");
  const { kids, repliesOf } = buildThreads(emails, await db.list("replies"));
  const sentRoots = emails.filter((e) => isRoot(e) && e.sentAt && ["sent", "replied"].includes(e.status));
  const zone = DateTime.fromMillis(0).setZone(tz).isValid ? tz : "UTC";
  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const byDow = dayNames.map((name) => ({ name, sent: 0, replied: 0 }));
  const byPart = new Map(),
    byBatch = new Map(),
    byDomain = new Map(),
    byAttach = new Map(),
    byCategory = {};
  const replyHours = [];
  let replied = 0,
    followUpsSent = 0,
    rootsFollowed = 0,
    repliedAfterFollowUp = 0;

  for (const r of sentRoots) {
    const ks = kids.get(r.id) || [],
      real = (repliesOf.get(r.id) || []).filter((x) => !x.auto).sort((a, b) => a.date - b.date);
    const did = real.length > 0 || r.status === "replied" || ks.some((k) => k.status === "replied");
    const t = DateTime.fromMillis(r.sentAt).setZone(zone);
    const slot = byDow[t.weekday - 1];
    slot.sent++;
    if (did) slot.replied++;
    bump(byPart, daypart(t.hour), did);
    bump(byBatch, r.batchName || "Manual", did);
    bump(byDomain, domainGroup(r.to), did);
    bump(byAttach, r.attachments?.length ? "With attachment" : "No attachment", did);
    const fu = ks.filter((k) => k.kind === "followup" && k.status === "sent");
    followUpsSent += fu.length;
    if (fu.length) rootsFollowed++;
    if (did) {
      replied++;
      const cat = real.at(-1)?.category || r.replyCategory || "other";
      byCategory[cat] = (byCategory[cat] || 0) + 1;
      if (real[0]) {
        replyHours.push((real[0].date - r.sentAt) / 3600000);
        if (fu.length && real[0].date > Math.min(...fu.map((k) => k.sentAt))) repliedAfterFollowUp++;
      }
    }
  }
  const sent = sentRoots.length;
  const med = median(replyHours.filter((h) => h >= 0));
  const order = DAYPARTS.map(([n]) => n).concat("Night (22-5)");
  const top = (m, n) => [...m.values()].sort((a, b) => b.sent - a.sent).slice(0, n).map(rate);
  return {
    tz: zone,
    totals: {
      sent,
      replied,
      replyRate: sent ? replied / sent : 0,
      awaiting: sent - replied,
      interested: (byCategory.positive || 0) + (byCategory.needs_info || 0),
      declined: byCategory.declined || 0,
      medianReplyHours: med === null ? null : Math.round(med * 10) / 10,
      followUpsSent,
      rootsFollowed,
      repliedAfterFollowUp,
    },
    byCategory: Object.entries(byCategory)
      .map(([id, n]) => ({ id, label: CATEGORIES[id]?.label || id, n }))
      .sort((a, b) => b.n - a.n),
    byDow: byDow.map(rate),
    byDaypart: order.filter((n) => byPart.has(n)).map((n) => rate(byPart.get(n))),
    byBatch: top(byBatch, 8),
    byDomain: top(byDomain, 8),
    byAttachment: [...byAttach.values()].map(rate),
  };
}

// ---------- routes ----------
export function registerInsights(app, { wrap, scheduler }) {
  // body: { ids: [...] } for stored emails, or { email: {...} } for something being typed right now
  app.post(
    "/api/lint",
    wrap(async (req, res) => {
      if (Array.isArray(req.body?.ids)) {
        const set = new Set(req.body.ids);
        const rows = (await db.list("emails")).filter((row) => set.has(row.id));
        const result = await lintRows(rows);
        const { rows: _r, ...summary } = result;
        return res.json(summary);
      }
      const e = req.body?.email || {};
      const lint = await lintRows([{ id: "_new", ...e }]);
      res.json({ issues: lint.rows[0].issues });
    }),
  );
  app.get("/api/pipeline", wrap(async (req, res) => res.json(await pipeline())));
  app.post(
    "/api/pipeline/board",
    wrap(async (req, res) => {
      await db.set("settings", BOARD_ID, sanitizeBoard(req.body));
      res.json({ ok: true });
    }),
  );
  app.get(
    "/api/analytics",
    wrap(async (req, res) => res.json(await analytics(scheduler.getSettings().tz))),
  );
}
