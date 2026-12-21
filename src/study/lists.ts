import type { Atlas, Entry } from "../atlas/types";
import type { Progress, Settings } from "../store/store";
import { todayPlan } from "../store/session";
import { keyFor, lines, type Line, type Plan } from "./plan";
import { splitPair } from "../lib/text";
import work from "./work.json";
import business from "./business.json";
export type Item = { id: string; line?: string };
export const sources: Record<string, string> = {
  today: "今日新词",
  due: "到期复习",
  star: "收藏单词",
  saved: "收藏词组",
  sentences: "收藏例句",
  weak: "薄弱发音",
  mistakes: "最近答错",
  recent: "近七天练过",
  known: "全部已学",
  business: "商务精选",
  money: "财务与审计",
  loan: "银行与融资",
  deal: "收购与谈判",
  lead: "管理与决策",
  all: "全部词汇",
};
const extra: Record<string, string> = {
  money:
    "audit auditor expense income expenditure debt asset liability profit margin account accounting tax balance statement payment invoice budget cost revenue financial finance capital cash calculate estimate forecast loss fee wage rent lease bill premium surplus deficit",
  loan: "bank interest loan debt borrow credit capital asset mortgage currency fund financing bond risk investment lend deposit repayment cash insurance exchange security",
  deal: "acquisition negotiate concession risk mitigate offer transaction valuation deal contract agreement investment strategy term proposal legal sign target premium price value tender merger purchase approval acquire compromise buyer seller",
  lead: "management strategy decision vision leadership leader business manage planning forecast change opportunity efficient growth efficiency advantage priority target director board policy performance alternative objective competitive propose approve profit strategy implement recommendation",
};
export function playlist(a: Atlas, p: Progress, s: Settings, source: string): Item[] {
  const book = p.oral ?? {};
  const plan = todayPlan(a, p, s);
  let ids: string[] = [];
  if (source === "today") ids = plan.fresh;
  else if (source === "due") ids = plan.due;
  else if (source === "star") ids = p.bookmarks;
  else if (source === "mistakes") ids = p.mistakes;
  else if (source === "saved" || source === "sentences" || source === "weak") {
    return Object.entries(book)
      .filter(([key, v]) => (source === "weak" ? v.weak : v.saved && (source === "sentences") === key.includes("|#")))
      .map(([k]) => {
        const [id, line] = k.split("|");
        return { id, line };
      })
      .filter((x) => a.byId.has(x.id));
  } else if (source === "known" || source === "recent") {
    const cutoff = source === "recent" ? Date.now() - 7 * 86400000 : 0;
    ids = [
      ...new Set([
        ...Object.keys(p.cards).filter((id) => (p.cards[id].last ?? p.cards[id].seen) >= cutoff),
        ...Object.keys(book)
          .filter((k) => (book[k].last ?? 0) > cutoff)
          .map((k) => k.split("|")[0]),
      ]),
    ];
  } else if (source === "business") ids = Object.keys(business);
  else if (Object.hasOwn(extra, source)) ids = extra[source].split(" ");
  else ids = a.words.filter((w) => source === "all" || "t" + w.topic === source).map((w) => w.id);
  return [...new Set(ids)].filter((id) => a.byId.has(id)).map((id) => ({ id }));
}
export function allLines(e: Entry, s: Plan): Line[] {
  const main = lines(e, { ...s, limit: e.col.length, examples: s.examples || 1 });
  if (Object.hasOwn(work, e.id)) {
    const { en, zh } = splitPair(work[e.id as keyof typeof work]);
    const i = main.findIndex((l) => l.kind === "example");
    main.splice(i < 0 ? main.length : i, 0, {
      kind: "example",
      key: keyFor(e.id, "#work"),
      text: en,
      zh,
      count: s.examples || 1,
      read: 0,
    });
  }
  if (e.ex[1])
    main.push({
      kind: "example",
      text: e.ex[1].en,
      zh: e.ex[1].zh,
      key: keyFor(e.id, "#1"),
      clip: "ex2",
      count: s.examples || 1,
      read: 0,
    });
  return main;
}
export function sequence(e: Entry, s: Plan, line?: string) {
  return line ? allLines(e, s).filter((l) => l.key === keyFor(e.id, line)) : lines(e, s);
}
// An explicit group play covers every row, regardless of the shorter automatic playlist.
export function groupLines(e: Entry, s: Plan, kind: "phrase" | "example") {
  return allLines(e, s)
    .filter((l) => l.kind === kind)
    .map((l) => ({ ...l, count: 1 }));
}
export const phrases = (e: Entry) => e.col.map((c) => ({ id: e.id, ...splitPair(c) }));
