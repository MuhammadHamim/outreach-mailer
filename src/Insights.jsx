import { useEffect, useState } from "react";
import { BarChart3, Info } from "lucide-react";
import { api } from "./api.js";

export const CATEGORY = {
  positive: "Interested",
  needs_info: "Wants more info",
  declined: "Declined",
  referral: "Referred you",
  auto: "Automatic reply",
};

// small coloured label for a reply category (nothing for plain "other")
export const CategoryChip = ({ id }) =>
  CATEGORY[id] ? <span className={`cat-chip ${id}`}>{CATEGORY[id]}</span> : null;

const pct = (r) => `${Math.round(r * 100)}%`;

// horizontal bars: width = reply rate, label = "replied / sent"
function Bars({ rows, minSent = 1 }) {
  const shown = rows.filter((r) => r.sent >= minSent);
  if (!shown.length) return <p className="muted small">Not enough data yet.</p>;
  return (
    <div className="bars">
      {shown.map((r) => (
        <div className="bar-row" key={r.name} title={`${r.replied} replies from ${r.sent} emails`}>
          <span className="bar-name">{r.name}</span>
          <span className="bar-track">
            <i style={{ width: `${Math.max(r.replied ? 4 : 0, r.rate * 100)}%` }} />
          </span>
          <span className="bar-val">
            {r.replied}/{r.sent} <small>{pct(r.rate)}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

// the best option, but only when each option has enough emails to mean something
const best = (rows, min = 3) => {
  const ok = rows.filter((r) => r.sent >= min);
  if (ok.length < 2) return null;
  const top = [...ok].sort((a, b) => b.rate - a.rate || b.sent - a.sent)[0];
  const rest = ok.filter((r) => r !== top);
  const avg = rest.reduce((n, r) => n + r.replied, 0) / Math.max(1, rest.reduce((n, r) => n + r.sent, 0));
  return top.rate > avg && top.replied > 0 ? top : null;
};

export function Analytics() {
  const [d, setD] = useState(null);
  useEffect(() => {
    api.get("/api/analytics").then(setD).catch(() => {});
  }, []);
  if (!d || !d.totals.sent) return null;
  const t = d.totals;
  const tips = [
    [best(d.byDow), (r) => `${r.name}: ${r.replied} of ${r.sent} emails sent that day got a reply`],
    [best(d.byDaypart), (r) => `${r.name}: ${pct(r.rate)} reply rate`],
    [best(d.byDomain), (r) => `Professors with ${r.name} addresses replied most (${pct(r.rate)})`],
  ]
    .map(([r, f]) => (r ? f(r) : null))
    .filter(Boolean);
  const kpi = [
    ["Reply rate", pct(t.replyRate), `${t.replied} of ${t.sent} emails`],
    ["Interested", t.interested, "positive or asking for more"],
    ["Still waiting", t.awaiting, "no answer yet"],
    ["Typical reply time", t.medianReplyHours === null ? "–" : t.medianReplyHours < 48 ? `${t.medianReplyHours} h` : `${Math.round(t.medianReplyHours / 24)} days`, "median"],
  ];
  return (
    <section className="card pad analytics">
      <div className="row-between">
        <h3 style={{ margin: 0 }}>
          <BarChart3 size={17} style={{ verticalAlign: "-3px" }} /> What works
        </h3>
        <span className="muted small">Based on {t.sent} sent emails · times in {d.tz}</span>
      </div>
      <div className="kpis">
        {kpi.map(([l, v, s]) => (
          <div className="kpi" key={l}>
            <div className="kpi-v">{v}</div>
            <div className="kpi-l">{l}</div>
            <div className="muted small">{s}</div>
          </div>
        ))}
      </div>
      {tips.length > 0 && (
        <ul className="an-tips">
          {tips.map((x) => (
            <li key={x}>
              <Info size={14} /> {x}
            </li>
          ))}
        </ul>
      )}
      {t.sent < 20 && <p className="muted small">With fewer than about 20 emails these numbers can swing a lot. Treat them as hints.</p>}
      <div className="an-grid">
        <div>
          <h4>By weekday sent</h4>
          <Bars rows={d.byDow} />
        </div>
        <div>
          <h4>By time of day</h4>
          <Bars rows={d.byDaypart} />
        </div>
        <div>
          <h4>By batch</h4>
          <Bars rows={d.byBatch} />
        </div>
        <div>
          <h4>By country / domain</h4>
          <Bars rows={d.byDomain} />
        </div>
        <div>
          <h4>Attachment</h4>
          <Bars rows={d.byAttachment} />
        </div>
        <div>
          <h4>What they answered</h4>
          {d.byCategory.length ? (
            <ul className="catlist">
              {d.byCategory.map((c) => (
                <li key={c.id}>
                  <CategoryChip id={c.id} />
                  {!CATEGORY[c.id] && <span className="cat-chip other">{c.label}</span>} <b>{c.n}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No replies yet.</p>
          )}
          {t.followUpsSent > 0 && (
            <p className="muted small" style={{ marginTop: 8 }}>
              Follow-ups: {t.followUpsSent} sent to {t.rootsFollowed} people, {t.repliedAfterFollowUp} answered afterwards.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
