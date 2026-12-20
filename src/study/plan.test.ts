import { test } from "node:test";
import assert from "node:assert/strict";
import type { Entry } from "../atlas/types";
import { actions, cleanBook, cleanPlan, defaults, lines, quizType } from "./plan";
import { sequence, groupLines } from "./lists";
const e = {
  id: "risk",
  w: "risk",
  senses: [{ zh: "风险" }],
  col: ["assess risk｜评估风险", "risk exposure｜风险敞口", "take a risk｜冒险"],
  ex: [{ en: "This is a risk." }, { en: "Risk is unavoidable." }],
} as Entry;
test("pure playback has no record action, examples are manual only", () => {
  const a = lines(e, defaults);
  assert.deepEqual(
    a.map((l) => l.kind),
    ["word", "phrase", "phrase", "example"],
  );
  assert.deepEqual(
    a.map((l) => actions(l, "repeat").filter((x) => x === "read").length),
    [3, 2, 2, 0],
  );
  for (const l of a) {
    assert.deepEqual(actions(l, "listen"), ["play", "play", "play"]);
    assert.deepEqual(actions(l, "free"), []);
  }
  assert.deepEqual(actions(a[0], "repeat"), ["play", "read", "play", "read", "play", "read"]);
  assert.equal(sequence(e, defaults, "risk exposure")[0].zh, "风险敞口");
  assert.equal(sequence(e, defaults, "#1")[0].read, 0);
});
test("3+3 feedback is independent of learning preferences", () => {
  const clip = lines(e, { ...defaults, examples: 0, words: 1, meaning: "after" }, true);
  assert.deepEqual(
    clip.map((l) => [l.kind, l.count, l.read]),
    [
      ["word", 3, 0],
      ["example", 3, 0],
    ],
  );
  assert.deepEqual(
    lines(e, { ...defaults, meaning: "before", limit: 0, examples: 0 }).map((l) => l.kind),
    ["zh", "word"],
  );
});
test("spelling disabled or 5 percent of eligible rolls only", () => {
  for (const enabled of [false, true])
    for (const established of [false, true]) {
      assert.equal(
        Array.from({ length: 100 }, (_, i) => quizType(i, enabled, true, established, true)).filter((k) => k === "spell").length,
        enabled && established ? 5 : 0,
      );
    }
});
test("old settings have safe defaults and malformed backup cannot force recordings or change counts", () => {
  assert.deepEqual(cleanPlan({ mode: "always", words: -2, reads: 999, examples: null }), defaults);
  assert.deepEqual(cleanBook(JSON.parse('{"risk":{"score":91,"saved":true,"pcm":"secret"},"__proto__":{"heard":true}}')), {
    risk: { score: 91, saved: true },
  });
});
test("whole-group tap plays every collocation once even when regular autoplay skips them", () => {
  const group = groupLines(e, { ...defaults, limit: 0, examples: 0 }, "phrase");
  assert.deepEqual(
    group.map((x) => x.text),
    ["assess risk", "risk exposure", "take a risk"],
  );
  assert.ok(group.every((l) => actions(l, "listen").join() === "play"));
  const ex = groupLines(e, { ...defaults, examples: 0 }, "example");
  assert.deepEqual(
    ex.map((x) => x.key),
    ["risk|#work", "risk|#0", "risk|#1"],
  );
  assert.ok(ex.every((x) => !actions(x, "repeat").includes("read")));
  assert.equal(sequence(e, defaults, "#work")[0].key, "risk|#work");
});
