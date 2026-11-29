// Sorts a reply from a professor into a category using plain keyword rules (no AI service, works offline).
// Categories (also used as the label shown in the app):
//   auto        out-of-office / automatic reply
//   declined    "no capacity", "not taking students", "unable to"
//   needs_info  asks you to send something (CV, transcript, research proposal...) or to answer a question
//   positive    interested, happy to meet / talk / supervise
//   referral    points you to another person
//   other       anything else
export const CATEGORIES = {
  auto: { label: "Automatic reply", tag: "" },
  declined: { label: "Declined", tag: "Declined" },
  needs_info: { label: "Wants more info", tag: "Waiting" },
  positive: { label: "Interested", tag: "Interested" },
  referral: { label: "Referred", tag: "" },
  other: { label: "Replied", tag: "" },
};

const AUTO =
  /auto(matic)?[ -]?reply|out of (the )?office|away from (my|the) (email|office)|on (annual )?leave|on vacation|currently (travell?ing|away)|will (be )?(back|return|respond|reply)[^.]{0,40}(on|in|after|by)|自动回复|自动答复|外出|休假/i;
const DECLINE = [
  /\b(unfortunately|regret(tably)?|sorry)\b[^.]{0,120}\b(not|unable|cannot|can't|no)\b/i,
  /\b(not|no longer|am not|are not)\s+(currently\s+)?(taking|accepting|recruiting|looking for|hiring|able to (take|supervise|accept))\b/i,
  /\b(no|do not have (any )?|don't have (any )?)\s*(open|available|vacant)?\s*(positions?|openings?|spots?|slots?|funding|capacity|vacanc)/i,
  /\b(fully|already) (booked|committed|occupied)|at (full )?capacity|too many students|(can ?not|can't|unable to) (supervise|take on|accept|offer)/i,
  /\bwill not be (able|recruiting|taking)|won'?t be (able|recruiting|taking)/i,
  /很遗憾|不招|名额已满|无法接收|不再招/,
];
const NEEDS = [
  /\bplease (send|share|provide|attach|submit|forward|email me|upload|include)\b/i,
  /\b(could|can|would) you (please )?(send|share|provide|tell|let me know|attach|clarify|explain)\b/i,
  /\b(send|share|provide|attach)\s+(me\s+)?(your|a|an|the)\s+(cv|c\.v\.|resume|résumé|transcript|grades?|research (proposal|statement|plan)|statement|portfolio|publications?|reference|recommendation|thesis)/i,
  /\b(i would|i'd) (need|like|want) (to see|to know|more)|more (information|details)\b/i,
  /请(发送|提供|附上)|发(一下)?(简历|成绩单)/,
];
const POSITIVE = [
  /\b(happy|glad|pleased|delighted|would be (glad|happy|pleased))\b[^.]{0,60}\b(to|that)\b/i,
  /\b(interested|interesting|impressive|strong|good) (in|profile|background|application|candidate|fit)/i,
  /\b(let'?s|let us|we can|we could|would you be available|are you available|available for)\b[^.]{0,60}\b(meet|talk|chat|call|discuss|zoom|teams|interview|schedule)/i,
  /\b(schedule|arrange|set up)\b[^.]{0,30}\b(a |an )?(meeting|call|zoom|interview|chat|time)/i,
  /\b(i (would|am|'m) (be )?(happy|willing|open) to (supervise|advise|host|take|consider|meet|talk))|(have|has) (an )?(open|available) (position|spot|opening)|(is|are) (currently )?(recruiting|looking for|hiring|accepting)/i,
  /\b(apply|application) (through|via|on|at|to) |please apply|encourage you to apply/i,
  /欢迎|有兴趣|感兴趣|可以(聊|面谈|视频)|约个时间/,
];
const REFERRAL =
  /\b(you (may|might|could|should) (want to )?(contact|reach out to|email|write to|ask)|i (would )?(suggest|recommend) (you )?(contact|writing to|emailing|asking)|(please )?(contact|reach out to) (prof|professor|dr)\b|forwarding (your|this) (email|message)|cc'?(ing|ed) )/i;

const any = (list, t) => list.some((re) => re.test(t));

/** @returns {"auto"|"declined"|"needs_info"|"positive"|"referral"|"other"} */
export function classifyReply({ text = "", subject = "", auto = false } = {}) {
  const t = String(text || "").slice(0, 6000);
  if (auto || AUTO.test(`${subject}\n${t.slice(0, 600)}`)) return "auto";
  if (!t.trim()) return "other";
  // a decline wins over positive words ("I am glad you wrote, but unfortunately ...")
  if (any(DECLINE, t)) return "declined";
  const pos = any(POSITIVE, t),
    need = any(NEEDS, t);
  if (pos) return "positive"; // "happy to talk, please send your CV" is still good news
  if (need) return "needs_info";
  if (REFERRAL.test(t)) return "referral";
  return "other";
}
