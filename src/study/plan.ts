import type { Entry } from "../atlas/types";
import { splitPair } from "../lib/text";

export type Mode = "listen" | "repeat" | "free";
export type Plan = {
  preset: 4;
  mode: Mode;
  words: number;
  phrases: number;
  examples: number;
  reads: number;
  echoes: number;
  limit: number;
  gap: number;
  order: "once" | "loop" | "one" | "shuffle";
  meaning: "none" | "before" | "after";
  quizWords: number;
  quizExamples: number;
  quizPhrases: number;
  autoNext: boolean;
  speed: number;
};
export const defaults: Plan = {
  preset: 4,
  mode: "listen",
  words: 3,
  phrases: 2,
  examples: 2,
  reads: 3,
  echoes: 2,
  limit: 10,
  gap: 800,
  order: "once",
  meaning: "none",
  quizWords: 3,
  quizExamples: 3,
  quizPhrases: 0,
  autoNext: true,
  speed: 1,
};
export type Mark = {
  score?: number;
  last?: number;
  saved?: boolean;
  heard?: boolean;
  understood?: boolean;
  named?: boolean;
  weak?: boolean;
  sound?: string;
};
export type RecordBook = Record<string, Mark>;
export function cleanPlan(value: unknown): Plan {
  const plan = { ...defaults };
  if (!value || typeof value !== "object") return plan;
  const choices = {
    mode: ["listen", "repeat", "free"],
    order: ["once", "loop", "one", "shuffle"],
    meaning: ["none", "before", "after"],
    gap: [300, 500, 800, 1200, 2000],
    speed: [0.75, 0.9, 1, 1.1],
  };
  for (const [k, v] of Object.entries(value)) {
    if (k === "preset" || !Object.hasOwn(plan, k)) continue;
    if (Object.hasOwn(choices, k)) {
      if ((choices[k as keyof typeof choices] as unknown[]).includes(v)) Object.assign(plan, { [k]: v });
    } else if (k === "autoNext") {
      if (typeof v === "boolean") plan.autoNext = v;
    } else if (Number.isInteger(v) && v >= (["limit", "examples", "quizPhrases", "echoes"].includes(k) ? 0 : 1) && v <= 10)
      Object.assign(plan, { [k]: v });
  }
  // A v3 default preset in an imported backup should still play the full card.
  if (!("preset" in value) && plan.limit === 2 && plan.phrases === 3 && plan.examples === 3) {
    plan.limit = defaults.limit;
    plan.phrases = defaults.phrases;
    plan.examples = defaults.examples;
  }
  return plan;
}
export function cleanBook(value: unknown): RecordBook {
  const res: RecordBook = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return res;
  for (const [id, v] of Object.entries(value)) {
    if (!id || id.length > 500 || Object.hasOwn(Object.prototype, id) || !v || typeof v !== "object") continue;
    const m: Mark = {};
    for (const [k, x] of Object.entries(v)) {
      if (["heard", "understood", "named", "weak", "saved"].includes(k) && typeof x === "boolean") Object.assign(m, { [k]: x });
      if (k === "score" && Number.isInteger(x) && Number(x) >= 0 && Number(x) <= 100) m.score = Number(x);
      if (k === "last" && Number.isSafeInteger(x) && Number(x) > 0) m.last = Number(x);
      if (k === "sound" && typeof x === "string" && x.length <= 60) m.sound = x;
    }
    if (Object.keys(m).length) res[id] = m;
  }
  return res;
}
export type Line = {
  kind: "definition" | "word" | "phrase" | "example" | "zh";
  text: string;
  zh: string;
  key: string;
  clip?: "ex" | "ex2";
  count: number;
  read: number;
};
export const keyFor = (id: string, en: string) => id + "|" + en;
export function definition(e: Entry, index: number): Line {
  return {
    kind: "definition",
    text: e.senses[index]?.en?.trim() || "",
    zh: e.senses[index]?.zh || "",
    key: keyFor(e.id, "#def" + index),
    count: 1,
    read: 0,
  };
}
export function lines(e: Entry, s: Plan, quiz = false): Line[] {
  const zh = e.senses[0]?.zh || "";
  const word: Line = { kind: "word", text: e.w, key: e.id, zh, count: quiz ? s.quizWords : s.words, read: quiz ? 0 : s.reads };
  const meaning: Line = { kind: "zh", text: zh, key: e.id, zh: "", count: 1, read: 0 };
  const result: Line[] = [word];
  const core = definition(e, 0);
  if (!quiz && core.text) result.push(core);
  if (!quiz && zh && s.meaning !== "none") s.meaning === "before" ? result.unshift(meaning) : result.push(meaning);
  const count = quiz ? s.quizPhrases : s.phrases;
  if (count)
    for (const c of e.col.slice(0, quiz ? 1 : s.limit === 10 ? undefined : s.limit)) {
      const { en, zh } = splitPair(c);
      result.push({ kind: "phrase", text: en, key: keyFor(e.id, en), zh, count, read: quiz ? 0 : s.echoes });
    }
  const n = quiz ? s.quizExamples : s.examples;
  if (n && e.ex[0])
    result.push({ kind: "example", text: e.ex[0].en, key: keyFor(e.id, "#0"), zh: e.ex[0].zh, clip: "ex", count: n, read: 0 });
  return result;
}
export function actions(line: Line, mode: Mode) {
  const steps: ("play" | "read")[] = [];
  if (mode === "free") return steps;
  for (let i = 0; i < Math.max(line.count, mode === "repeat" ? line.read : 0); i++) {
    if (i < line.count) steps.push("play");
    if (mode === "repeat" && i < line.read) steps.push("read");
  }
  return steps;
}
export function quizType(roll: number, spell: boolean, picture: boolean, established: boolean, open: boolean) {
  if (spell && established && roll < 5) return "spell" as const;
  if (roll < 30) return "listen" as const;
  if (roll < 50) return "reverse" as const;
  if (open && roll < 70) return "pair" as const;
  if (open && roll < 85) return "hearPair" as const;
  if (picture && roll < 95) return "picture" as const;
  return "meaning" as const;
}
