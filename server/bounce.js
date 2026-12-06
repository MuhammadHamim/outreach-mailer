// Bounce & failure handling.
// Turns (a) raw SMTP errors thrown while sending and (b) bounce messages ("delivery status
// notifications") that arrive in the mailbox into ONE structured "failure" record, plus a plain-text
// log that can be copied. The record is stored on the email as `failure` (latest) and `failures` (history).

const CATS = {
  no_mailbox: {
    title: "Mailbox does not exist",
    hard: true,
    fix: "The address is probably misspelled or the person left. Correct the address in the To field and resend, or find the current address on the university / company page.",
  },
  bad_domain: {
    title: "Recipient domain not found",
    hard: true,
    fix: "The part after the @ does not exist or has no mail server. Check it for typos (e.g. .edu vs .edu.cn) and resend.",
  },
  bad_address: {
    title: "Invalid email address",
    hard: true,
    fix: "The address is not written correctly. Fix it in the To field and resend.",
  },
  mailbox_full: {
    title: "Recipient mailbox is full",
    hard: false,
    fix: "The recipient's mailbox is over quota. Try again in a few days, or contact them another way.",
  },
  mailbox_off: {
    title: "Recipient mailbox is disabled",
    hard: true,
    fix: "The account exists but is disabled or inactive. Look for another address for this person.",
  },
  too_large: {
    title: "Message too large",
    hard: true,
    fix: "The email (attachments included) is larger than the recipient's server accepts. Remove or shrink attachments and resend.",
  },
  spam: {
    title: "Rejected as spam / content filter",
    hard: true,
    fix: "The server's content filter blocked this message. Shorten the signature, remove icon images, keep links to 3 or fewer, avoid identical text to many people in a row, then resend.",
  },
  blocked: {
    title: "Blocked by recipient server (policy / reputation)",
    hard: true,
    fix: "The recipient's server refuses mail from your address or IP (policy, blocklist or sender reputation). Try another sending account, or ask the recipient to whitelist you.",
  },
  relay: {
    title: "Relay / sender not permitted",
    hard: true,
    fix: "The server refused to relay this message. Check that you are sending through your own provider's SMTP server with the correct login.",
  },
  rate: {
    title: "Sending limit reached",
    hard: false,
    fix: "Your provider limits how many emails you can send. Wait a day or lower the daily cap in Settings, then resend.",
  },
  temporary: {
    title: "Temporary failure",
    hard: false,
    fix: "The server asked to try again later (busy, greylisting or a temporary fault). Resend in a little while.",
  },
  auth: {
    title: "Login to your mail account failed",
    hard: false,
    fix: "Check the email address and the app password / authorization code in Settings.",
  },
  network: {
    title: "Could not reach the mail server",
    hard: false,
    fix: "Check your internet connection, firewall or VPN, then resend.",
  },
  account: {
    title: "Email account is not set up",
    hard: false,
    fix: "Open Settings, choose your provider and enter your email and password.",
  },
  attachment: {
    title: "Attachment is missing",
    hard: false,
    fix: "An attached document was deleted. Open the email, re-attach the file and resend.",
  },
  interrupted: {
    title: "Sending was interrupted",
    hard: false,
    fix: "The app stopped while this email was being sent. Check the Sent folder of your mailbox first, then resend only if it is not there.",
  },
  rejected: {
    title: "Rejected by the mail server",
    hard: true,
    fix: "Read the server response below: it states the exact reason.",
  },
  unknown: {
    title: "Delivery failed",
    hard: false,
    fix: "No specific reason was given. Copy the log and check the server response below.",
  },
};

// categories whose problem is on OUR side: the provider's own advice (explainError) is more useful than a generic fix
const OWN_SIDE = new Set(["auth", "network", "rate", "spam", "account"]);
const RECIPIENT_CATS = new Set([
  "no_mailbox",
  "bad_domain",
  "bad_address",
  "mailbox_full",
  "mailbox_off",
]);

const ENHANCED = {
  "5.1.1": "no_mailbox",
  "5.1.2": "bad_domain",
  "5.1.3": "bad_address",
  "5.1.6": "no_mailbox",
  "5.1.10": "no_mailbox",
  "5.2.1": "mailbox_off",
  "5.2.2": "mailbox_full",
  "4.2.2": "mailbox_full",
  "5.2.3": "too_large",
  "5.3.4": "too_large",
  "5.4.1": "no_mailbox", // Exchange Online: recipient does not exist
  "5.4.4": "bad_domain",
};

const RX = {
  relay: /relay(?:ing)? (?:access )?(?:denied|not permitted)|not permitted to relay|unable to relay|relay not allowed/i,
  full: /mailbox (?:is )?full|over ?quota|quota exceeded|exceeded (?:its|the) (?:storage|disk) quota|insufficient (?:system )?storage|mailbox size limit|邮箱已满|空间不足/i,
  rate: /daily (?:sending )?limit|too many (?:messages|emails|recipients|connections)|rate limit|sending limit|limit exceeded|frequency|发送.{0,6}(?:频繁|限制|上限)|超过.{0,6}(?:限制|上限)/i,
  domain: /domain (?:not found|does not exist|name not found|has no mx)|host or domain name not found|no mx (?:record|host)|nxdomain|unable to route|unrouteable|name service error|bad destination system|domain.{0,20}(?:invalid|unknown)/i,
  badaddr: /invalid (?:email )?address|address syntax|malformed|bad (?:recipient )?address|no recipients defined|not a valid (?:email|address)/i,
  off: /mailbox (?:is )?(?:disabled|inactive|suspended|deactivated)|account (?:is )?(?:disabled|inactive|suspended|deactivated)|账号.{0,6}(?:停用|禁用)/i,
  nobox: /user unknown|unknown user|no such user|no such (?:mailbox|recipient|address)|mailbox (?:not found|unavailable|does not exist|doesn'?t exist)|recipient (?:address )?(?:rejected|not found|unknown|invalid|does not exist)|does ?n[o']t exist|invalid recipient|address (?:rejected|not found|unknown)|no mailbox|user not found|account (?:does not exist|not found)|not a valid mailbox|couldn'?t find any host|wasn'?t found|用户不存在|收件人不存在|邮箱不存在|无此用户|不存在/i,
  large: /message (?:is )?too (?:large|big)|size limit|exceeds .{0,40}size|message size|too large/i,
  blist: /black ?list|block ?list|dnsbl|spamhaus|reputation|(?:ip|sender|host)(?: address)?.{0,30}(?:blocked|rejected|denied)|blocked (?:using|by)/i,
  spam: /\bspam\b|\bjunk\b|DT:SPM|inappropriate|illegal content|content (?:denied|rejected|blocked)|垃圾邮件/i,
  blocked: /policy|not allowed|access denied|refused|denied|prohibited|banned|被拒绝|拒收/i,
  nobox_strong: /user unknown|unknown user|no such user|no such (?:mailbox|recipient|address)|mailbox (?:not found|unavailable|does not exist|doesn'?t exist)|recipient (?:not found|unknown|does not exist)|does ?n[o']t exist|invalid recipient|user not found|account (?:does not exist|not found)|用户不存在|收件人不存在|邮箱不存在|无此用户/i,
  temp: /grey ?list|try again later|temporar(?:y|ily)|deferred|service (?:is )?unavailable|too busy|please retry/i,
  auth: /\b(?:535|534|530)\b|authentication (?:failed|required|unsuccessful)|auth(?:orization)? (?:failed|required)|invalid login|application-specific|basic authentication is disabled|username and password not accepted/i,
  net: /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|ESOCKET|ECONNECTION|EDNS|getaddrinfo|timed? ?out|socket (?:hang up|closed)|connection (?:closed|refused|timeout)/i,
};

function categorize({ code, enhanced, text, errCode, own }) {
  const t = String(text || "");
  if (own === "account") return "account";
  if (own === "attachment") return "attachment";
  if (own === "interrupted") return "interrupted";
  if (errCode === "EAUTH" || (!enhanced && RX.auth.test(t))) return "auth";
  if (
    ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "ENOTFOUND", "ECONNREFUSED", "ECONNRESET", "EDNS"].includes(errCode) ||
    (!code && RX.net.test(t))
  )
    return "network";
  if (ENHANCED[enhanced]) return ENHANCED[enhanced];
  if (RX.relay.test(t)) return "relay";
  if (RX.full.test(t)) return "mailbox_full";
  if (RX.off.test(t)) return "mailbox_off";
  if (RX.domain.test(t)) return "bad_domain";
  if (RX.large.test(t)) return "too_large";
  if (RX.rate.test(t)) return "rate";
  if (RX.blist.test(t)) return "blocked";
  if (RX.spam.test(t)) return "spam";
  if (/^5\.7\./.test(enhanced)) return RX.nobox_strong.test(t) ? "no_mailbox" : "blocked";
  if (RX.nobox.test(t)) return "no_mailbox";
  if (RX.badaddr.test(t)) return "bad_address";
  if (RX.blocked.test(t)) return "blocked";
  if (/^4/.test(String(code || "")) || /^4\./.test(enhanced) || RX.temp.test(t)) return "temporary";
  if (/^5/.test(String(code || "")) || /^5\./.test(enhanced)) return "rejected";
  return "unknown";
}

const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
const iso = (ms) => new Date(ms).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");

/** The plain-text log shown in the app and copied with one click. */
export function formatLog(f) {
  const lines = [
    "=== DELIVERY FAILURE LOG ===",
    `Time:            ${iso(f.at)}`,
    `Result:          ${f.kind === "bounce" ? "BOUNCED - the recipient's server sent the email back" : f.kind === "interrupted" ? "INTERRUPTED - result unknown" : "SEND FAILED - the email could not be handed over"}${f.hard ? " (permanent)" : " (may work if retried)"}`,
    `Problem:         ${f.title}`,
    `Details:         ${f.problem}`,
    `Recipient:       ${f.recipient || "-"}`,
    `Subject:         ${f.subject || "-"}`,
    `Sent from:       ${f.account || "-"}${f.provider ? ` (${f.provider})` : ""}`,
    `SMTP code:       ${f.code || "-"}`,
    `Status code:     ${f.enhanced || "-"}`,
    `Failed step:     ${f.command || "-"}`,
    `Remote server:   ${f.remoteServer || "-"}`,
  ];
  if (f.reportingServer) lines.push(`Reported by:     ${f.reportingServer}`);
  if (f.bounceFrom) lines.push(`Bounce from:     ${f.bounceFrom}${f.bounceSubject ? ` - "${f.bounceSubject}"` : ""}`);
  lines.push("Server response:", `  ${f.diagnostic || "(none)"}`);
  if (f.attempts?.length) {
    lines.push("Attempts:");
    f.attempts.forEach((a, i) => lines.push(`  ${i + 1}. ${a.label}: ${a.result}`));
  }
  lines.push(`How to fix:      ${f.fix}`);
  return lines.join("\n");
}

/** Build the record. `kind`: "send-error" | "bounce" | "interrupted". */
export function makeFailure(p) {
  const cat = CATS[p.category] || CATS.unknown;
  const codes = [p.code, p.enhanced].filter(Boolean).join(" ");
  const who = p.recipient ? ` ${p.recipient}` : "";
  const host = p.host ? ` (${p.host})` : "";
  const SELF = {
    network: `Could not connect to your mail server${host}`,
    auth: `Your mail server${host} rejected the login`,
    account: "No email account is set up",
    attachment: "An attached document no longer exists",
  };
  const via =
    p.kind === "bounce"
      ? `The recipient's mail server${p.remoteServer ? ` (${p.remoteServer})` : ""} bounced the message`
      : p.kind === "interrupted"
        ? "The app stopped while sending"
        : `Your mail server${host} refused the message${p.command ? ` at the "${p.command}" step` : ""}`;
  const reason = clip(p.diagnostic, 260);
  const problem =
    p.problemOverride ||
    (SELF[p.category]
      ? `${SELF[p.category]}${reason ? ` - "${reason}"` : ""}.`
      : `${via}${who ? ` for${who}` : ""}: ${cat.title.toLowerCase()}${reason ? ` - "${reason}"` : ""}.`);
  const f = {
    at: p.at || Date.now(),
    kind: p.kind,
    category: p.category,
    title: cat.title,
    hard: cat.hard,
    summary: RECIPIENT_CATS.has(p.category)
      ? `${cat.title}:${who}${codes ? ` (${codes})` : ""}`
      : `${cat.title}${codes ? ` (${codes})` : ""}${p.category === "unknown" && reason ? `: ${reason.slice(0, 120)}` : ""}`,
    problem,
    fix: OWN_SIDE.has(p.category) && p.advice ? p.advice : cat.fix,
    recipient: p.recipient || "",
    subject: p.subject || "",
    code: p.code || null,
    enhanced: p.enhanced || "",
    command: p.command || "",
    remoteServer: p.remoteServer || "",
    reportingServer: p.reportingServer || "",
    diagnostic: clip(p.diagnostic, 1000),
    account: p.account || "",
    provider: p.provider || "",
    attempts: p.attempts || [],
    bounceFrom: p.bounceFrom || "",
    bounceSubject: p.bounceSubject || "",
  };
  f.log = formatLog(f);
  return f;
}

/** SMTP / network / app error thrown while sending -> failure record. */
export function describeSendError(err, ctx = {}) {
  const rej = err?.rejectedErrors?.[0];
  const response = String(rej?.response || err?.response || "").trim();
  const raw = response || String(err?.message || err || "");
  const code = Number(rej?.responseCode || err?.responseCode) || (raw.match(/^\s*([245]\d\d)\b/) || [])[1] || null;
  const enhanced = (raw.match(/\b([245]\.\d{1,3}\.\d{1,3})\b/) || [])[1] || "";
  const msg = String(err?.message || "");
  let own = "";
  if (/Email account is not set up/i.test(msg)) own = "account";
  else if (/^Attachment .* no longer exists/i.test(msg)) own = "attachment";
  const category = categorize({
    code,
    enhanced,
    text: `${raw} ${msg}`,
    errCode: String(err?.code || ""),
    own,
  });
  return makeFailure({
    kind: "send-error",
    category,
    code: code ? Number(code) : null,
    enhanced,
    command: String(rej?.command || err?.command || ""),
    diagnostic: raw,
    recipient: err?.rejected?.[0] || ctx.to || "",
    subject: ctx.subject,
    account: ctx.account,
    provider: ctx.provider,
    host: ctx.host,
    attempts: ctx.attempts,
    advice: ctx.advice,
  });
}

/** Failure record for an email that was mid-send when the app stopped. */
export const interruptedFailure = (email) =>
  makeFailure({
    kind: "interrupted",
    category: "interrupted",
    recipient: email.to,
    subject: email.subject,
    diagnostic: "The app was closed or crashed while this email was being sent.",
    problemOverride:
      "The app was closed or crashed while this email was being sent, so it may or may not have gone out.",
  });

// ---------- reading bounce messages from the mailbox ----------
const DSN_FROM =
  /^(?:mailer-?daemon|postmaster|mail-daemon|mail\.?delivery|delivery[-_.]?(?:status|notification)|bounces?[-+_.@]|microsoftexchange[0-9a-f]*@)/i;
const DSN_SUBJECT =
  /undeliver|delivery (?:status|failure|has failed|incomplete)|returned mail|mail delivery (?:failed|system|subsystem)|failure notice|could not be delivered|couldn'?t be delivered|not delivered|address not found|\bbounce|退信|投递失败|发送失败|未能送达|无法送达/i;

/** strong = very likely a bounce on its own; weak = only the subject says so (confirmed later by parseBounce). */
export function bounceSignal({ from = "", subject = "", headers = "" }) {
  if (
    DSN_FROM.test(from) ||
    /report-type=delivery-status/i.test(headers) ||
    /^x-failed-recipients:/im.test(headers)
  )
    return "strong";
  return DSN_SUBJECT.test(subject) ? "weak" : "";
}

/**
 * Read a parsed bounce message (mailparser result). Returns null when it is not a real failure notice
 * (a delay warning, a success receipt, or just a normal mail).
 */
export function parseBounce(mail, { exclude = [] } = {}) {
  const part = (mail.attachments || []).find((a) => /delivery-status/i.test(a.contentType || ""));
  const dsn = part?.content ? part.content.toString("utf8") : "";
  const text = String(mail.text || "");
  const hay = (dsn || text).replace(/\r?\n[ \t]+/g, " ");
  const field = (n) => ((hay.match(new RegExp(`^${n}:[ \\t]*(.+)$`, "im")) || [])[1] || "").trim();
  const action = field("Action").toLowerCase();
  if (action && action !== "failed") return null; // delayed / delivered / relayed: not a bounce
  const skip = new Set(exclude.map((x) => String(x).toLowerCase()));
  const emailIn = (s) =>
    (String(s).match(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g) || [])
      .map((x) => x.toLowerCase())
      .find((x) => !skip.has(x) && !DSN_FROM.test(x));
  const recipient =
    emailIn(field("Final-Recipient")) ||
    emailIn(field("Original-Recipient")) ||
    emailIn(field("X-Failed-Recipients")) ||
    emailIn(text) ||
    "";
  let diag = field("Diagnostic-Code").replace(/^[a-z-]+;\s*/i, "");
  if (!diag) {
    const m = hay.match(/^.*\b[45]\d\d[ -]+(?:[245]\.\d{1,3}\.\d{1,3}\s+)?[A-Za-z<].*$/m);
    if (m) diag = m[0].trim();
  }
  const enhanced =
    (field("Status").match(/^[245]\.\d{1,3}\.\d{1,3}$/) || [])[0] ||
    (diag.match(/\b([245]\.\d{1,3}\.\d{1,3})\b/) || [])[1] ||
    (text.match(/\b([245]\.\d{1,3}\.\d{1,3})\b/) || [])[1] ||
    "";
  const code = Number((diag.match(/\b([45]\d\d)\b/) || [])[1]) || null;
  if (!(action === "failed" || enhanced || (diag && code))) return null; // no evidence of a failure
  const dns = (s) => s.replace(/^[a-z-]+;\s*/i, "");
  const reason = diag || clip(text, 400);
  return {
    recipient,
    code,
    enhanced,
    diagnostic: reason,
    remoteServer: dns(field("Remote-MTA")),
    reportingServer: dns(field("Reporting-MTA")),
    category: categorize({ code, enhanced, text: `${diag} ${text.slice(0, 1500)}` }),
  };
}

/** Failure record for a bounce found by the inbox sync. */
export const bounceFailure = (b, ctx) =>
  makeFailure({
    kind: "bounce",
    ...b,
    recipient: b.recipient || ctx.to,
    subject: ctx.subject,
    account: ctx.account,
    provider: ctx.provider,
    bounceFrom: ctx.bounceFrom,
    bounceSubject: ctx.bounceSubject,
    at: ctx.at,
  });
