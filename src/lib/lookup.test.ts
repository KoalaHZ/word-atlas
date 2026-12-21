import { test } from "node:test";
import assert from "node:assert/strict";
import { lookupForm } from "./lookup";
import { glossary } from "./glossary";
test("lookup matches illustrated words and inflections without guessing unknown strings", () => {
  const words = new Set([
    "researcher",
    "child",
    "amaze",
    "study",
    "try",
    "stop",
    "run",
    "improve",
    "start",
    "surprise",
    "meeting",
    "meet",
    "magician",
    "play",
    "pay",
    "write",
  ]);
  for (const [raw, expected] of Object.entries({
    researchers: "researcher",
    Children: "child",
    running: "run",
    went: "go",
    amazed: "amaze",
    amazing: "amaze",
    studies: "study",
    tried: "try",
    stopped: "stop",
    improving: "improve",
    started: "start",
    surprises: "surprise",
    meeting: "meeting",
    "magician’s": "magician",
    played: "play",
    paid: "pay",
    wrote: "write",
    the: "the",
    "we’re": "we're",
    zxyab: "",
  }))
    assert.equal(lookupForm(raw, (w) => words.has(w) || glossary.has(w)) ?? "", expected, raw);
});
