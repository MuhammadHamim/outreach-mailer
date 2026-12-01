// Rescue steps for a page that is neither one profile nor a list of professors: an index of schools / departments,
// or a list whose entries open by clicking (no real links). Kept apart from scraper.js and handed what it needs,
// so the two files never import each other.

import fs from "node:fs";
import path from "node:path";
import { renderClickThrough } from "./render.js";

const MAX_PAGES = 30; // pages opened while digging through an index
const MAX_DEPTH = 2; // index -> department -> its faculty list
const BUDGET_MS = 4 * 60_000; // stop digging after this long and keep what was found

const HUB_TEXT = /faculty|staff|people|teacher|professor|member|team|directory|department|school|college|institute|division|师资|教师|教授|导师|人才|队伍|学院|学部|研究所|研究院|单位/i;
const HUB_PATH = /faculty|staff|people|teacher|professor|member|team|directory|depart|dept|school|college|institute|shizi|szdw|jsdw|rcdw/i;
const PEOPLE = /faculty|teacher|professor|people|staff|师资|教师|教授|导师/i;
const NOT_HUB_TEXT = /^(home|about|news|contact|login|log in|sign in|search|more|read more|details?|english|chinese|next|previous|prev|back|top|首页|更多|详情|登录|搜索|联系我们|返回|下一页|上一页)$/i;
const NOT_HUB_PATH = /\/(news|notices?|login|signin|search|contact|privacy|sitemap|download|events?|articles?)(\/|$)/i;
const MANUAL_MSG = "Open the page that lists the professors (click through to a school / department yourself), then press Continue.";
const STOP = /cancelled|window was closed|within 5 minutes/i; // the person stopped it: do not keep opening pages

const squash = (s) => String(s || "").replace(/\s+/g, " ").trim();

// People read from a page whose list has no address of their own (found by clicking). discover() keeps them here under a
// made-up key and startJob() saves them from here instead of opening a page again.
const INLINE = new Map();
const remember = (key, profile) => {
  INLINE.set(key, profile);
  if (INLINE.size > 5000) INLINE.delete(INLINE.keys().next().value);
};
export const getInline = (key) => INLINE.get(String(key || ""));

// Saves what the page looked like, so a site that still fails can be looked at (data/scrape-debug/<host>.*).
function dump(url, first, last, labels) {
  try {
    const dir = path.join(process.env.DATA_DIR || path.join(process.cwd(), "data"), "scrape-debug");
    fs.mkdirSync(dir, { recursive: true });
    const stem = path.join(dir, new URL(url).hostname);
    fs.writeFileSync(`${stem}.first.html`, first || "");
    fs.writeFileSync(`${stem}.last.html`, last || "");
    fs.writeFileSync(`${stem}.clicks.txt`, labels.join("\n"));
    return `${stem}.*`;
  } catch {
    return "";
  }
}

// Links on an index page that probably lead to a list of people: same site, text or address that talks about
// faculty / schools / departments. Best guesses first. Keeps "#/route" links of single-page sites.
export function findHubLinks($, pageUrl, { baseDomain, skipExt, max = 40 }) {
  const base = new URL(pageUrl);
  const here = base.href.split("#")[0].replace(/\/$/, "");
  const bd = baseDomain(base.hostname);
  const best = new Map();
  $("a[href]").each((i, a) => {
    const raw = ($(a).attr("href") || "").trim();
    if (!raw || /^(mailto:|tel:|javascript:)/i.test(raw)) return;
    let u;
    try {
      u = new URL(raw, base);
    } catch {
      return;
    }
    if (!/^https?:$/.test(u.protocol)) return;
    if (!/^#\//.test(u.hash)) u.hash = "";
    if (skipExt.test(u.pathname) || baseDomain(u.hostname) !== bd) return;
    if (!u.hash && u.href.replace(/\/$/, "") === here) return;
    const text = squash($(a).text()) || squash($(a).attr("title")) || squash($(a).find("img").attr("alt"));
    if (!text || text.length > 90 || NOT_HUB_TEXT.test(text) || NOT_HUB_PATH.test(u.pathname)) return;
    const where = `${u.pathname}${u.search}${u.hash}`;
    const score = (HUB_PATH.test(where) ? 2 : 0) + (HUB_TEXT.test(text) ? 2 : 0) + (PEOPLE.test(`${text} ${where}`) ? 2 : 0);
    if (score < 2) return;
    const old = best.get(u.href);
    if (!old || score > old.score) best.set(u.href, { url: u.href, text, score, order: old ? old.order : i });
  });
  return [...best.values()].sort((a, b) => b.score - a.score || a.order - b.order).slice(0, max);
}

// Called by discover() when a page showed no professors and no profile links.
// 1) follow the page's school / department / faculty links (two levels) and collect people from each;
// 2) if that finds nothing, open the page in the visible browser and let the person click to the list themselves,
//    then read whatever page they are on when they press Continue.
// Returns { count, pages, pageUrls, manual }; count 0 means nothing was found.
export async function rescue(ctx, deps) {
  const { page, cls, start, mode, selector, assist, limit, add } = ctx;
  const { loadParsed, classify, findCandidates, findNext, extractCards, assertPublic, cheerio, baseDomain, skipExt, manual } = deps;
  const opts = { baseDomain, skipExt };
  const seen = new Set([page.url]);
  const out = { count: 0, pages: 0, pageUrls: [], manual: false, note: "" };
  const deadline = Date.now() + BUDGET_MS;

  // adds everything one opened page offers (profile / cards / links, following its pager); returns how many
  const collect = async (pg, c) => {
    const base = { sourceUrl: start, sourceTitle: squash(c.$("title").first().text()), render: !!pg.rendered };
    if (c.kind === "profile") {
      add({ ...base, key: pg.url, url: pg.url, text: c.prof.name, confidence: "high", direct: true });
      return 1;
    }
    let n = 0;
    if (c.kind === "cards") {
      for (const card of c.cards) {
        if (!card.name && !card.email) continue;
        n++;
        add({
          ...base,
          key: pg.url.includes("#") ? `${pg.url}#card-${card.i}` : card.url,
          url: pg.url,
          card: card.i,
          text: card.name || card.email,
          confidence: "high",
        });
      }
      return n;
    }
    let cands = c.kind === "directory" ? c.hi : findCandidates(c.$, pg.url, { selector });
    let cur = pg,
      $ = c.$;
    const got = new Set();
    for (let i = 1; ; i++) {
      for (const x of cands) {
        if (got.has(x.url)) continue;
        got.add(x.url);
        n++;
        add({ ...base, key: x.url, url: x.url, text: x.text, confidence: x.confidence });
      }
      const next = i < limit ? findNext($, cur.url) : null;
      if (!next || seen.has(next)) break;
      seen.add(next);
      const np = await loadParsed(next, pg.rendered ? "always" : mode, () => true, { assist });
      const nc = findCandidates(cheerio.load(np.html), np.url, { selector });
      if (!nc.some((x) => !got.has(x.url))) break; // nothing new on that page: stop
      cur = np;
      $ = cheerio.load(np.html);
      cands = nc;
    }
    return n;
  };

  // 1) dig through the index
  const todo = findHubLinks(cls.$, page.url, opts).map((h) => ({ ...h, depth: 1 }));
  for (const h of todo) seen.add(h.url);
  while (todo.length && out.pages < MAX_PAGES && Date.now() < deadline) {
    const h = todo.shift();
    try {
      const pg = await loadParsed(h.url, mode, (r) => classify(r, { selector }).kind !== "unknown", { assist });
      out.pages++;
      const c = classify(pg, { selector });
      const n = await collect(pg, c);
      if (n) {
        out.count += n;
        out.pageUrls.push(pg.url);
        continue; // a list was found here: no need to go deeper
      }
      if (h.depth < MAX_DEPTH)
        for (const x of findHubLinks(c.$, pg.url, opts))
          if (!seen.has(x.url)) {
            seen.add(x.url);
            todo.push({ ...x, depth: h.depth + 1 });
          }
    } catch (e) {
      if (STOP.test(e?.message || "")) throw e;
      // this page failed: carry on with the next one
    }
  }

  // 2) a single-page site: the lists appear when a campus / school button is clicked and the address never changes.
  //    Click through those buttons in the background browser and read the page after each click.
  let first = "",
    last = "";
  const labels = [];
  if (!out.count && mode !== "never") {
    const seenPeople = new Set();
    let n = 0;
    const readSnapshot = (snap) => {
      const $ = cheerio.load(snap.html);
      const base = { sourceUrl: start, sourceTitle: squash($("title").first().text()), render: true };
      let fresh = 0;
      const people = findCandidates($, snap.url, { selector }).filter((x) => x.confidence === "high");
      for (const x of people) {
        if (seenPeople.has(x.url)) continue;
        seenPeople.add(x.url);
        fresh++;
        add({ ...base, key: x.url, url: x.url, text: x.text, confidence: "high" });
      }
      if (!people.length)
        for (const card of extractCards($, snap.url, { sourceTitle: base.sourceTitle })) {
          if (!card.name && !card.email) continue;
          const sig = (card.email || card.name).toLowerCase();
          if (seenPeople.has(sig)) continue;
          seenPeople.add(sig);
          fresh++;
          const id = `${snap.url.split("#")[0]}#snap-${n}-card-${card.i}`;
          remember(id, { ...card, url: id });
          add({ ...base, key: id, url: id, text: card.name || card.email, confidence: "high" });
        }
      return fresh;
    };
    try {
      await renderClickThrough(start, {
        guard: assertPublic,
        onSnapshot: async (snap) => {
          n++;
          if (n === 1) first = snap.html;
          last = snap.html;
          labels.push(snap.label || "(page as loaded)");
          out.count += readSnapshot(snap);
        },
      });
    } catch (e) {
      if (STOP.test(e?.message || "")) throw e;
    }
    if (out.count) {
      out.pages += n;
      out.pageUrls.push(start);
    }
  }

  // 3) nothing found: ask the person to open the list themselves
  if (!out.count && assist && mode !== "never" && manual) {
    const got = await manual(start, MANUAL_MSG);
    const pg = { ...got, rendered: true, verified: true };
    const n = await collect(pg, classify(pg, { selector }));
    if (n) {
      out.count = n;
      out.manual = true;
      out.pageUrls.push(pg.url);
    }
  }
  if (!out.count) {
    const where = dump(start, first, last, labels);
    if (where) out.note = `A copy of what the browser saw was saved to ${where}`;
  }
  return out;
}
