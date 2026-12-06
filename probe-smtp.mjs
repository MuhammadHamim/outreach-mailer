// Finds WHICH part of an email makes the SMTP server answer "550 ... inappropriate words or content".
// It sends several variants of your email, to YOUR OWN address by default, and prints OK / the exact reply.
//
//   (reads QQ_EMAIL and QQ_AUTH_CODE from your .env)
//   node scripts/probe-smtp.mjs --body email.txt --pdf cv.pdf --pdf transcript.pdf [--to someone@x.com] [--subject "..."]
//
// Optional: SMTP_HOST (default smtp.qq.com), SMTP_PORT (default 465), FROM_NAME.
import "dotenv/config"; // same .env the app uses
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";

const args = process.argv.slice(2);
const opt = (k) => args.flatMap((v, i) => (v === `--${k}` ? [args[i + 1]] : []));
const user = process.env.MAIL_EMAIL || process.env.QQ_EMAIL,
  pass = process.env.MAIL_PASSWORD || process.env.QQ_AUTH_CODE;
if (!user || !pass || !opt("body")[0]) {
  console.error("Need QQ_EMAIL + QQ_AUTH_CODE in .env (or MAIL_EMAIL + MAIL_PASSWORD) and --body <file.txt>");
  process.exit(1);
}
const to = opt("to")[0] || user;
const subject = opt("subject")[0] || "Prospective master's student inquiry";
const body = fs.readFileSync(opt("body")[0], "utf8");
const pdfs = opt("pdf").map((f) => ({ filename: path.basename(f), path: f }));
const host = process.env.SMTP_HOST || "smtp.qq.com";
const port = Number(process.env.SMTP_PORT) || 465;
const proxy = process.env.SMTP_PROXY || undefined; // same setting the app uses
let target = host;
if (!proxy) {
  // nodemailer's own DNS resolver times out on some networks/VPNs; the operating system's resolver is what the browser uses
  try { target = (await dns.lookup(host, { family: 4 })).address; }
  catch (e) { console.log(`(OS DNS lookup failed: ${e.code}; falling back to nodemailer's resolver)`); }
}
const t = nodemailer.createTransport({
  host: target,
  port,
  secure: port === 465,
  auth: { user, pass },
  family: 4,
  proxy,
  tls: { servername: host },
  connectionTimeout: 20000,
  greetingTimeout: 20000,
});
const from = { name: process.env.FROM_NAME || "Muhammad Hamim", address: user };
const noContact = body
  .replace(/https?:\/\/\S+/g, "")
  .replace(/^(Email|Phone.*|GitHub):.*$/gim, "");

const variants = [
  ["A  tiny text, no attachments", { subject: "test A", text: "Hello, this is a short test." }],
  ["B  full body, no attachments", { subject, text: body }],
  ["C  full body, no phone / links / contact lines", { subject, text: noContact }],
  ...pdfs.map((p) => [`D  full body + ${p.filename} only`, { subject, text: body, attachments: [p] }]),
  ...(pdfs.length > 1 ? [["E  full body + all PDFs", { subject, text: body, attachments: pdfs }]] : []),
];

let first = true;
for (const [label, msg] of variants) {
  if (!first) await new Promise((r) => setTimeout(r, Number(process.env.PROBE_DELAY_MS ?? 15000))); // be gentle: rapid sending is itself a spam signal
  first = false;
  try {
    await t.sendMail({ from, to, ...msg, subject: `[probe] ${msg.subject}` });
    console.log(`OK    ${label}`);
  } catch (e) {
    console.log(`FAIL  ${label}\n      -> ${e.responseCode || e.code} ${String(e.response || e.message).slice(0, 200)}`);
  }
}
t.close();
console.log(`
How to read it:
  A fails                -> the account/sender itself is throttled or flagged (wait, or use a fresh authorization code)
  B fails, A ok          -> the wording/phone/links of the text trips the filter (compare with C)
  C ok, B fails          -> the phone number or GitHub link is the trigger
  D/E fail, B ok         -> the PDF attachments trigger it
  everything OK to yourself but fails to professors -> it is the recipient's server or your sending speed/volume`);
