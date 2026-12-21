import { test } from "node:test";
import assert from "node:assert/strict";
import type { Entry } from "../atlas/types";
import { actions, cleanBook, cleanPlan, defaults, lines, quizType } from "./plan";
import { sequence, groupLines } from "./lists";
const e = {
  id: "risk",
  w: "risk",
  senses: [
    { zh: "风险", en: "The possibility of harm." },
    { zh: "冒险", en: "To take a chance." },
  ],
  col: ["assess risk｜评估风险", "risk exposure｜风险敞口", "take a risk｜冒险"],
  ex: [{ en: "This is a risk." }, { en: "Risk is unavoidable." }],
} as Entry;
test("pure playback has no record action, examples are manual only", () => {
  const a = lines(e, defaults);
  assert.deepEqual(
    a.map((l) => l.kind),
    ["word", "definition", "phrase", "phrase", "phrase", "example"],
  );
  assert.deepEqual(
    a.map((l) => actions(l, "repeat").filter((x) => x === "read").length),
    [3, 0, 2, 2, 2, 0],
  );
  assert.deepEqual(
    a.map((x) => x.count),
    [3, 1, 2, 2, 2, 2],
  );
  assert.equal(a[1].text, e.senses[0].en);
  assert.equal(a.at(-1)?.clip, "ex");
  for (const l of a) {
    assert.deepEqual(actions(l, "listen"), Array(l.count).fill("play"));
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
    ["zh", "word", "definition"],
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
test("previous default imports play all pairs, intentional limits still work", () => {
  assert.deepEqual(cleanPlan({ limit: 2, examples: 3, phrases: 3 }), defaults);
  assert.equal(cleanPlan({ ...defaults, limit: 2, examples: 3, phrases: 3 }).limit, 2);
  assert.equal(lines({ ...e, senses: [] }, defaults)[1].kind, "phrase");
  assert.equal(lines({ ...e, col: Array(14).fill("a risk｜风险") }, defaults).filter((l) => l.kind === "phrase").length, 14);
});
