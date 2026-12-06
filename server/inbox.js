// Reads replies from the mailbox over IMAP (same account as sending) and connects them to the sent emails.
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { createHash } from "node:crypto";
import * as db from "./db.js";
import { imapCredentials, mailMode, allAccounts } from "./mailer.js";
import { explainImapError, byId } from "./providers.js";
import { bounceSignal, parseBounce, bounceFailure } from "./bounce.js";
import { classifyReply, CATEGORIES } from "./classify.js";

let running = false;
export const status = { lastSync: 0, error: "", syncing: false };

const norm = (id) =>
  String(id || "")
    .replace(/[<>\s]/g, "")
    .toLowerCase();
const AUTO =
  /auto(matic)?[ -]?reply|out of office|automatic reply|vacation|自动回复|自动答复|外出/i;
const QUOTE_START = [
  /^\s*On .{5,200}wrote:\s*$/i,
  /^\s*-{2,}\s*(Original Message|Forwarded message)/i,
  /^\s*_{5,}\s*$/,
  /^\s*(From|发件人|寄件者):\s.+$/i,
  /^\s*在 .{3,80}写道[:：]\s*$/,
  /^\s*>/,
];

// add the tag that goes with a reply category ("Interested", "Declined"...) without touching other tags
const withTag = (tags, tag) => {
  const t = Array.isArray(tags) ? tags : [];
  return !tag || t.includes(tag) ? t : [...t, tag].slice(0, 12);
};

/** Split a reply into what the person wrote and the quoted history below it. */
export function splitQuoted(text) {
  const lines = String(text || "")
    .replace(/\r/g, "")
    .split("\n");
  const i = lines.findIndex(
    (l, n) => n > 0 && QUOTE_START.some((re) => re.test(l)),
  );
  if (i < 0) return { text: lines.join("\n").trim(), quoted: "" };
  return {
    text: lines.slice(0, i).join("\n").trim(),
    quoted: lines.slice(i).join("\n").trim().slice(0, 12000),
  };
}

async function syncAccount(a) {
  if (running) return { skipped: true };
  const cred = imapCredentials(a);
  if (mailMode === "dry" || !cred.ready)
    return { checked: 0, newReplies: 0, skipped: true };
  const sent = (await db.list("emails")).filter(
    (e) =>
      ["sent", "replied"].includes(e.status) &&
      e.sentAt &&
      e.to &&
      (!e.accountId || e.accountId === a.id),
  );
  if (!sent.length) {
    status.lastSync = Date.now();
    return { checked: 0, newReplies: 0 };
  }
  running = true;
  status.syncing = true;
  status.error = "";
  const me = cred.address.toLowerCase();
  const byMsg = new Map(
    sent.filter((e) => e.messageId).map((e) => [norm(e.messageId), e]),
  );
  const byAddr = new Map();
  for (const e of sent.sort((x, y) => x.sentAt - y.sentAt)) {
    const k = e.to.toLowerCase();
    (byAddr.get(k) || byAddr.set(k, []).get(k)).push(e);
  }
  const state = (await db.get("settings", `inbox_${a.id}`)) || {};
  const client = new ImapFlow({
    host: cred.host,
    port: cred.port,
    secure: true,
    auth: { user: cred.user, pass: cred.pass },
    logger: false,
    clientInfo: { name: "OutreachMailer", version: "1.0" },
    socketTimeout: 90000,
    tls: { rejectUnauthorized: process.env.IMAP_TLS_INSECURE !== "1" },
  });
  client.on("error", () => {});
  let newReplies = 0,
    newBounces = 0,
    checked = 0;
  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    try {
      const validity = String(client.mailbox.uidValidity);
      const since = new Date(Math.min(...sent.map((e) => e.sentAt)) - 86400000);
      let uids = (await client.search({ since }, { uid: true })) || [];
      if (state.validity === validity && state.lastUid)
        uids = uids.filter((u) => u > state.lastUid);
      checked = uids.length;
      const candidates = [];
      const bounces = []; // UIDs of delivery-failure notices (mailer-daemon, postmaster...)
      if (uids.length) {
        for await (const m of client.fetch(
          uids.join(","),
          {
            uid: true,
            envelope: true,
            internalDate: true,
            headers: ["references", "in-reply-to", "content-type", "x-failed-recipients"],
          },
          { uid: true },
        )) {
          const from = (m.envelope.from?.[0]?.address || "").toLowerCase();
          if (!from || from === me) continue;
          const hdr = m.headers ? m.headers.toString() : "";
          // only the References / In-Reply-To lines hold message ids (Content-Type etc. must not be scanned)
          const refHdr = hdr
            .replace(/\r?\n[ \t]+/g, " ")
            .split(/\r?\n/)
            .filter((l) => /^(references|in-reply-to):/i.test(l))
            .join(" ");
          const refs = [m.envelope.inReplyTo, ...(refHdr.match(/<[^>]+>/g) || [])]
            .map(norm)
            .filter(Boolean);
          let parent = refs.map((r) => byMsg.get(r)).find(Boolean);
          // a delivery-failure notice is not a reply: collect it and handle it below
          const sig = bounceSignal({ from, subject: m.envelope.subject, headers: hdr });
          if (sig === "strong" || (sig === "weak" && !parent)) {
            bounces.push(m.uid);
            continue;
          }
          const date = m.envelope.date
            ? +new Date(m.envelope.date)
            : +m.internalDate;
          if (!parent) {
            const list = (byAddr.get(from) || []).filter(
              (e) => e.sentAt <= date + 60000,
            );
            parent = list[list.length - 1];
          }
          if (parent) candidates.push({ uid: m.uid, parent });
        }
      }
      for (const c of candidates) {
        const msg = await client.fetchOne(
          String(c.uid),
          { source: true },
          { uid: true },
        );
        if (!msg?.source) continue;
        const mail = await simpleParser(msg.source);
        const id = createHash("sha1")
          .update(String(mail.messageId || `${validity}-${c.uid}`))
          .digest("hex")
          .slice(0, 24);
        if (await db.get("replies", id)) continue;
        const { text, quoted } = splitQuoted(
          mail.text || (mail.html || "").replace(/<[^>]+>/g, " "),
        );
        const auto =
          AUTO.test(
            `${mail.subject || ""} ${mail.headers?.get("auto-submitted") || ""}`,
          ) ||
          /auto-(replied|generated)/i.test(
            String(mail.headers?.get("auto-submitted") || ""),
          );
        const category = classifyReply({ text, subject: mail.subject, auto });
        await db.set("replies", id, {
          emailId: c.parent.id,
          direction: "in",
          messageId: mail.messageId || "",
          from: mail.from?.value?.[0]?.address || "",
          fromName: mail.from?.value?.[0]?.name || "",
          subject: mail.subject || "",
          date: +new Date(mail.date || Date.now()),
          text: text.slice(0, 20000),
          quoted,
          auto,
          category,
          attachments: (mail.attachments || []).map((att) => ({
            filename: att.filename || "file",
            size: att.size || 0,
          })),
          read: false,
          createdAt: Date.now(),
        });
        const cur = await db.get("emails", c.parent.id);
        if (cur)
          await db.update("emails", cur.id, {
            replyCount: (cur.replyCount || 0) + 1,
            unread: (cur.unread || 0) + 1,
            lastReplyAt: Date.now(),
            ...(cur.status === "sent" && !auto ? { status: "replied" } : {}),
            ...(!auto
              ? {
                  replyCategory: category,
                  tags: withTag(cur.tags, CATEGORIES[category].tag),
                }
              : {}),
          });
        // an answer to a follow-up belongs to the first email of the conversation too
        if (cur?.parentId && !auto) {
          const root = await db.get("emails", cur.parentId);
          if (root)
            await db.update("emails", root.id, {
              replyCategory: category,
              lastReplyAt: Date.now(),
              tags: withTag(root.tags, CATEGORIES[category].tag),
              ...(root.status === "sent" ? { status: "replied" } : {}),
            });
        }
        newReplies++;
      }
      // ----- bounces: connect each failure notice to the email it is about and mark that email "bounced" -----
      for (const uid of bounces) {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg?.source) continue;
        const mail = await simpleParser(msg.source);
        const bid = createHash("sha1")
          .update(String(mail.messageId || `${validity}-${uid}`))
          .digest("hex")
          .slice(0, 24);
        if (await db.get("bounces", bid)) continue; // already handled
        const info = parseBounce(mail, { exclude: [me] });
        if (!info) continue; // delay warning, receipt or not a failure notice
        // which email? 1) our Message-ID quoted inside the notice  2) the recipient address that failed
        let target;
        for (const mm of msg.source.toString("utf8").matchAll(/<([^<>\s]+)>/g)) {
          target = byMsg.get(norm(mm[1]));
          if (target) break;
        }
        const when = +new Date(mail.date || Date.now());
        if (!target && info.recipient) {
          const list = (byAddr.get(info.recipient) || []).filter((e) => e.sentAt <= when + 60000);
          target = list[list.length - 1];
        }
        if (!target) continue;
        const cur = await db.get("emails", target.id);
        if (!cur || cur.status !== "sent") continue; // only an email still marked "sent" can turn into "bounced"
        const failure = bounceFailure(info, {
          to: cur.to,
          subject: cur.subject,
          account: cred.address,
          provider: byId(cred.provider).name,
          bounceFrom: mail.from?.value?.[0]?.address || "",
          bounceSubject: mail.subject || "",
          at: Date.now(),
        });
        await db.update("emails", cur.id, {
          status: "bounced",
          bouncedAt: failure.at,
          error: failure.summary.slice(0, 300),
          failure,
          failures: [...(cur.failures || []), failure].slice(-20),
        });
        await db.set("bounces", bid, { emailId: cur.id, at: Date.now() });
        newBounces++;
        console.log(`[bounce] ${cur.to}: ${failure.summary}`);
      }
      await db.set("settings", `inbox_${a.id}`, {
        validity,
        lastUid: uids.length ? Math.max(...uids) : state.lastUid || 0,
      });
    } finally {
      lock.release();
    }
    await client.logout();
    status.lastSync = Date.now();
  } catch (e) {
    status.error = explainImapError(e, cred.provider);
    try {
      await client.close();
    } catch {
      /* ignore */
    }
    throw new Error(status.error);
  } finally {
    running = false;
    status.syncing = false;
  }
  return { checked, newReplies, newBounces };
}

export async function syncReplies() {
  let checked = 0,
    newReplies = 0,
    newBounces = 0,
    skipped = true,
    ran = 0;
  const errors = [];
  for (const a of allAccounts().filter((x) => x.enabled !== false)) {
    ran++;
    try {
      const r = await syncAccount(a);
      if (!r.skipped) skipped = false;
      checked += r.checked || 0;
      newReplies += r.newReplies || 0;
      newBounces += r.newBounces || 0;
    } catch (e) {
      errors.push(`${a.email}: ${e.message}`);
    }
  }
  if (ran && errors.length === ran) throw new Error(errors.join(" | "));
  return {
    checked,
    newReplies,
    newBounces,
    ...(skipped ? { skipped: true } : {}),
    ...(errors.length ? { errors } : {}),
  };
}

/** Give replies that were stored before categories existed a category (runs once at start-up, cheap). */
export async function backfillCategories() {
  const replies = (await db.list("replies")).filter((r) => !r.category);
  if (!replies.length) return 0;
  await db.updateMany(
    "replies",
    replies.map((r) => [
      r.id,
      { category: classifyReply({ text: r.text, subject: r.subject, auto: r.auto }) },
    ]),
  );
  // newest real answer decides the category shown on the email
  const latest = new Map();
  for (const r of (await db.list("replies")).filter((x) => !x.auto && x.category))
    if (!latest.has(r.emailId) || latest.get(r.emailId).date < r.date) latest.set(r.emailId, r);
  const emails = new Map((await db.list("emails")).map((e) => [e.id, e]));
  const pairs = [];
  for (const [emailId, r] of latest) {
    const e = emails.get(emailId);
    if (e && !e.replyCategory) pairs.push([emailId, { replyCategory: r.category }]);
  }
  await db.updateMany("emails", pairs);
  return replies.length;
}
