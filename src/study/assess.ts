import { android, native, warm, score } from "./engine";
import { mark } from "./library";
import { store } from "../store/store";
import type { Line } from "./plan";

export type Take = { key: string; pcm: string };
export async function assess(
  l: Line,
  current: () => boolean,
  label: (s: string) => void,
  save: (t: Take) => void,
  say: (s: string) => void,
) {
  if (!android) throw Error("离线跟读请在 Android 听读版中使用。");
  if (document.hidden || !current()) return;
  warm();
  await native.permit();
  if (document.hidden || !current()) return;
  label("请读…");
  const { pcm } = await native.record({ words: l.text.split(/\s+/).length });
  if (!current()) return;
  save({ key: l.key, pcm });
  label("本机评分中…");
  const result = await score(l.text.trim(), pcm);
  if (!current()) return;
  if (result.status === "contrast") {
    say("与 " + result.alt + " 混淆 · 本次不计分");
    return;
  }
  if (result.status !== "ready")
    throw Error(
      result.status === "retry"
        ? "未听清 · 请重读"
        : result.status === "unsupported"
          ? "这个词条暂不支持离线评分。"
          : "评分未完成，可重试或改为纯听。",
    );
  label("");
  const points = Math.round(result.accuracy * 100);
  const issue = result.words.find((w) => w.omitted || w.weak || w.stress || w.review);
  const sound = issue?.weak ? "/" + issue.weak + "/" : "";
  const hint = issue
    ? issue.omitted
      ? "检查是否漏读 " + issue.text
      : issue.text + (sound ? " · 注意 " + sound : issue.stress ? " · 注意重音" : " · 对照原音再听一次")
    : points < 75
      ? "再对照一次示范"
      : "发音清晰";
  const prev = store.get().progress.oral?.[l.key]?.score;
  mark(l.key, { last: Date.now(), score: points, weak: points < 75 || !!issue, sound });
  say(points + " 分" + (prev == null ? "" : "（上次 " + prev + "）") + " · " + hint);
}
