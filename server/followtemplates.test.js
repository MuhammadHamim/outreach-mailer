// Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "outreach-test-")); // never touch the real data folder
const { renderFollow, unknownPlaceholders, quoteOriginal } = await import("./followtemplates.js");

const person = { toName: "Smith", to: "s@eth.ch", subject: "Thesis", batchName: "ETH", sentAt: Date.UTC(2030, 0, 1) };
const NOW = Date.UTC(2030, 0, 10);

test("fills every placeholder", () => {
  const out = renderFollow("{{name}}|{{university}}|{{subject}}|{{email}}|{{days}}|{{ Date }}", person, NOW);
  assert.equal(out, `Smith|ETH|Thesis|s@eth.ch|9|${new Date(person.sentAt).toDateString()}`);
});

test("no name: 'Dear Professor ,' becomes 'Dear Professor,'", () => {
  assert.equal(renderFollow("Dear Professor {{name}},", { ...person, toName: "" }, NOW), "Dear Professor,");
});

test("unknown placeholders stay and are reported", () => {
  assert.equal(renderFollow("Hi {{foo}}", person, NOW), "Hi {{foo}}");
  assert.deepEqual(unknownPlaceholders("{{name}} {{ univrsity }} {{foo}} {{foo}}"), ["{{univrsity}}", "{{foo}}"]);
  assert.deepEqual(unknownPlaceholders("{{name}} {{batch}}"), []);
});

test("quoted original", () => {
  assert.match(quoteOriginal({ sentAt: person.sentAt, body: "a\nb" }, "Me"), /Me wrote:\n> a\n> b$/);
});
