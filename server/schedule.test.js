// Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { computeTimes } from "./schedule.js";

const NOW = Date.UTC(2030, 0, 1, 0, 0, 0);
const base = { tz: "UTC", now: NOW, graceMs: 3600000 };
const future = "2030-01-02T09:00"; // 1 day after NOW

test("send now: everything at `now`", () => {
  const t = computeTimes({ ...base, n: 3, mode: "now" });
  assert.equal(t.length, 3);
  assert.ok(t.every((x) => x.at === NOW));
});

test("specific time does not throw (regression: 'Cannot access at before initialization')", () => {
  assert.doesNotThrow(() => computeTimes({ ...base, n: 1, mode: "at", at: future }));
});

test("specific time: first email at the chosen time", () => {
  const [t] = computeTimes({ ...base, n: 1, mode: "at", at: future });
  assert.equal(t.at, Date.UTC(2030, 0, 2, 9));
  assert.equal(t.until, t.at + base.graceMs);
});

test("specific time: several emails are spaced by minGapMin", () => {
  const t = computeTimes({ ...base, n: 3, mode: "at", at: future, minGapMin: 20 });
  assert.equal(t[1].at - t[0].at, 20 * 60000);
  assert.equal(t[2].at - t[1].at, 20 * 60000);
  assert.ok(t.every((x) => x.until === x.at + base.graceMs));
});

test("specific time in the past is moved to now", () => {
  const [t] = computeTimes({ ...base, n: 1, mode: "at", at: "2020-01-01T09:00" });
  assert.equal(t.at, NOW);
});

test("invalid date / unknown mode / n = 0", () => {
  assert.throws(() => computeTimes({ ...base, n: 1, mode: "at", at: "nope" }), /Invalid date/);
  assert.throws(() => computeTimes({ ...base, n: 1, mode: "weird" }), /Unknown schedule mode/);
  assert.deepEqual(computeTimes({ ...base, n: 0, mode: "now" }), []);
});

test("range: inside the range, daily window and gap respected, weekends skipped", () => {
  const t = computeTimes({
    ...base, n: 5, mode: "range",
    start: "2030-01-02T00:00", end: "2030-01-09T23:00", // Wed .. next Wed
    windowStart: "08:00", windowEnd: "11:00", skipWeekends: true, minGapMin: 10,
  });
  assert.equal(t.length, 5);
  for (const [i, x] of t.entries()) {
    const d = new Date(x.at);
    assert.ok(d.getUTCHours() >= 8 && d.getUTCHours() < 11 || (d.getUTCHours() === 11 && d.getUTCMinutes() === 0));
    assert.ok(d.getUTCDay() !== 0 && d.getUTCDay() !== 6, "no weekends");
    if (i) assert.ok(x.at - t[i - 1].at >= 10 * 60000 - 1, "gap");
  }
});

test("range: too short for the gaps is rejected", () => {
  assert.throws(
    () => computeTimes({ ...base, n: 50, mode: "range", start: "2030-01-02T09:00", end: "2030-01-02T10:00", minGapMin: 10 }),
    /Range too short/,
  );
});
