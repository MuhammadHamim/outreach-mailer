// Pre-send checker: finds problems in an email BEFORE it goes out.
// "error"   = blocks sending (the email would look broken, e.g. a {{placeholder}} was never filled in)
// "warning" = worth a look, never blocks
const WORDS = (s) => String(s || "").trim().split(/\s+/).filter(Boolean).length;

// {{name}}, {name}, [Professor Name], <Name>, "XXX", "TODO" left in the text
const PLACEHOLDERS = [
  /\{\{[^}]{1,60}\}\}/g,
  /\[(?:professor|prof\.?|dr\.?|name|first name|last name|university|school|department|research|area|topic|field|paper|lab|insert|your)[^\]]{0,40}\]/gi,
  /<(?:professor|name|first name|last name|university|insert)[^>]{0,30}>/gi,
  /\b(?:XXX+|TODO|FIXME|LOREM IPSUM)\b/g,
];
const ATTACH_WORDS =
  /\b(attach(?:ed|ment|ments)?|enclosed|enclose|please find (?:my|the|our)|find (?:my|the) (?:cv|resume|résumé|transcript))\b|附件|附上|随信/i;
const SPAM_WORDS =
  /\b(free money|guarantee[d]?|act now|click here|winner|100% free|limited time|risk[- ]free|buy now|make money|no obligation|urgent!+)\b|\${2,}/i;
const GENERIC_SUBJECT =
  /^(hi|hello|hey|inquiry|enquiry|question|questions|application|regarding|request|query|help|info|information|opportunity|greetings?)[\s!.?]*$/i;
const GENERIC_GREETING = /^\s*(dear sir|dear madam|to whom it may concern|dear sir\/madam|dear sir or madam)/i;
const TITLES = /\b(prof(?:essor)?|dr|mr|mrs|ms|miss|sir|madam|assoc|assistant|associate)\b\.?/gi;

const tokens = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(TITLES, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1);

export function lintEmail(e, { priorSent = null } = {}) {
  const issues = [];
  const add = (level, code, msg) => issues.push({ level, code, msg });
  const subject = String(e.subject || "").trim();
  const body = String(e.body || "").trim();
  const isFollow = e.kind === "followup" || e.kind === "reply";
  const attachCount = Array.isArray(e.attachments) ? e.attachments.length : 0;

  // ---- blocking problems ----
  const left = new Set();
  for (const re of PLACEHOLDERS)
    for (const m of `${subject}\n${body}`.matchAll(re)) left.add(m[0].slice(0, 40));
  if (left.size)
    add(
      "error",
      "placeholder",
      `Unfilled placeholder${left.size > 1 ? "s" : ""}: ${[...left].slice(0, 3).join(", ")}${left.size > 3 ? "…" : ""}`,
    );
  if (!subject) add("error", "no-subject", "The subject is empty");
  if (!body) add("error", "no-body", "The message is empty");

  // ---- warnings ----
  if (!isFollow && ATTACH_WORDS.test(body) && !attachCount)
    add("warning", "forgot-attachment", "The text mentions an attachment, but no file is attached");

  if (subject) {
    const letters = subject.replace(/[^A-Za-z]/g, "");
    if (subject.length > 90) add("warning", "subject-long", `Subject is long (${subject.length} characters). Under about 70 is safer, it gets cut off in inboxes`);
    else if (!isFollow && subject.length < 10) add("warning", "subject-short", "Subject is very short. Say what the email is about");
    if (GENERIC_SUBJECT.test(subject)) add("warning", "subject-generic", `“${subject}” is too generic. Mention your goal or the professor's research area`);
    if (letters.length > 6 && letters === letters.toUpperCase()) add("warning", "subject-caps", "Subject is ALL CAPS, which looks like spam");
    if (/[!?]{2,}/.test(subject)) add("warning", "subject-punct", "Avoid repeated !! or ?? in the subject");
  }

  const words = WORDS(body.split(/\n\n\nOn [^\n]+ wrote:\n/)[0]);
  if (!isFollow) {
    if (words > 350) add("warning", "body-long", `The email is long (${words} words). Professors reply more often to short emails, aim for under 200`);
    else if (words > 250) add("warning", "body-longish", `The email is ${words} words. Under 200 is ideal`);
    else if (words > 0 && words < 40) add("warning", "body-short", `Only ${words} words. Add a sentence on why you are writing to this person`);
  }
  if (SPAM_WORDS.test(`${subject} ${body}`)) add("warning", "spam-words", "Contains wording that spam filters dislike (e.g. “guarantee”, “act now”, “click here”)");
  if ((body.match(/https?:\/\/\S+/g) || []).length > 3) add("warning", "many-links", "More than 3 links can trigger spam filters");

  // greeting vs recipient name
  const first = body.split("\n").find((l) => l.trim()) || "";
  if (GENERIC_GREETING.test(first)) add("warning", "generic-greeting", "Generic greeting. Using the professor's name gets more replies");
  const g = first.match(/^\s*(?:dear|hi|hello|hey)\s+(.{1,60}?)\s*[,:!]?\s*$/i);
  if (g && e.toName) {
    const gt = tokens(g[1]),
      nt = new Set(tokens(e.toName));
    if (gt.length && nt.size && !gt.some((t) => nt.has(t)))
      add("warning", "greeting-mismatch", `Greeting says “${g[1].trim()}” but the recipient is “${String(e.toName).trim()}”`);
  }

  // same person already contacted
  if (priorSent?.length && !isFollow) {
    const p = priorSent[0];
    add("warning", "already-contacted", `You already emailed this address on ${new Date(p.sentAt).toDateString()} (“${String(p.subject).slice(0, 50)}”)`);
  }
  return issues;
}

export const summarize = (rows) => {
  let errors = 0,
    warnings = 0,
    clean = 0;
  const emails = [];
  for (const r of rows) {
    const e = r.issues.filter((i) => i.level === "error").length,
      w = r.issues.length - e;
    errors += e;
    warnings += w;
    if (!r.issues.length) clean++;
    else emails.push(r);
  }
  // problems first, then by name
  emails.sort(
    (a, b) =>
      b.issues.filter((i) => i.level === "error").length - a.issues.filter((i) => i.level === "error").length,
  );
  return { total: rows.length, clean, errors, warnings, withErrors: emails.filter((x) => x.issues.some((i) => i.level === "error")).length, emails: emails.slice(0, 40) };
};
