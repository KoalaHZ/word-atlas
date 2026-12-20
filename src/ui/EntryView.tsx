import { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  BookmarkCheck,
  Lightbulb,
  Share2,
  AudioLines,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Mic,
  Square,
  Volume2,
} from "lucide-react";
import { allLines } from "../study/lists";
import type { Line } from "../study/plan";
import { assess, type Take } from "../study/assess";
import { Star } from "../study/library";
import { replay, stopCheck, stopReplay } from "../study/engine";
import { play, stopAudio } from "../lib/audio";
import "./folio.css";

import type { Entry, WordRef } from "../atlas/types";
import { useAtlas } from "../atlas/context";
import { splitHighlight } from "../lib/text";
import { formatInterval, isMastered } from "../store/srs";
import { toggleBookmark, useStore } from "../store/store";
import { Illustration } from "./Illustration";
import { Speak } from "./Speak";
import { shareWord } from "./share";
import { go, openWord } from "../lib/router";

export function Highlight({ text, word }: { text: string; word: string }) {
  const parts = splitHighlight(text, word);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts[0]}
      <mark>{parts[1]}</mark>
      {parts[2]}
    </>
  );
}

export function Pronounce({ entry, refw }: { entry: Entry; refw: WordRef | Entry }) {
  const atlas = useAtlas();
  const accent = useStore((s) => s.settings.accent);
  const both = entry.uk && entry.us && entry.uk !== entry.us;
  const items: ["uk" | "us", string, string][] = both
    ? [
        ["uk", "英", entry.uk],
        ["us", "美", entry.us],
      ]
    : [[accent, accent === "uk" ? "英" : "美", entry.uk || entry.us]];
  if (!both && items[0][2] === "") return null;
  return (
    <div className="pron">
      {(accent === "us" ? [...items].reverse() : items).map(([acc, label, ipa]) => (
        <Speak
          key={acc}
          url={atlas.audio(refw, acc)}
          text={entry.w}
          accent={acc}
          size="sm"
          label={
            <>
              <em>{label}</em>
              <span className="ipa">{ipa}</span>
            </>
          }
        />
      ))}
    </div>
  );
}

type Accent = "uk" | "us";
type Playback = {
  active: string;
  single: (line: Line, mic?: boolean, accent?: Accent) => void;
  pause: () => void;
  take?: Take;
};
type Props = { entry: Entry; mode?: "intro" | "study" | "detail"; playback?: Playback };
type Tab = "释义" | "搭配" | "例句" | "用法";

export function EntryView({ entry, mode = "detail", playback }: Props) {
  const atlas = useAtlas();
  const ref = atlas.byId.get(entry.id);
  const topic = atlas.topics.findIndex((t) => t[0] === entry.topic);
  const { accent, study } = useStore((s) => s.settings);
  const { cards, bookmarks, oral } = useStore((s) => s.progress);
  const card = cards[entry.id],
    saved = bookmarks.includes(entry.id);
  const lines = allLines(entry, study).filter((l) => l.kind !== "zh");
  const word = lines[0];
  const pairs = lines.filter((l) => l.kind === "phrase"),
    examples = lines.filter((l) => l.kind === "example");
  const tabs: Tab[] = ["释义"];
  if (pairs.length) tabs.push("搭配");
  if (examples.length) tabs.push("例句");
  const related = [
    ["词族", entry.fam],
    ["近义", entry.syn],
    ["反义", entry.ant],
  ] as const;
  const usage = [
    entry.tip && (
      <aside>
        <Lightbulb size={18} />
        {entry.tip}
      </aside>
    ),
    entry.note && <aside>{entry.note}</aside>,
    related.some(([, xs]) => xs.length > 0) && (
      <div className="fo-links">
        {related.map(
          ([title, xs]) =>
            xs.length > 0 && (
              <div key={title}>
                <b>{title}</b>
                {xs.map((x, i) => {
                  const w = x
                    .replace(/\s*\(.*\)\s*$/, "")
                    .trim()
                    .toLowerCase();
                  const hit = atlas.byId.get(w) ?? atlas.words.find((t) => t.word.toLowerCase() === w);
                  return hit && mode !== "intro" ? (
                    <button
                      key={i}
                      className="link"
                      onClick={() => {
                        stop();
                        openWord(hit.id);
                      }}
                    >
                      {x}
                    </button>
                  ) : (
                    <span key={i}>{x}</span>
                  );
                })}
              </div>
            ),
        )}
      </div>
    ),
    card && (
      <aside>
        {card.due <= Date.now() ? "现在可以复习" : "下次复习 " + formatInterval(card.due - Date.now()) + "后"} · 记忆稳定度{" "}
        {card.s < 1 ? "<1" : Math.round(card.s)} 天 · 已复习 {card.reps} 次
      </aside>
    ),
  ].filter(Boolean);
  if (usage.length) tabs.push("用法");
  const [tab, setTab] = useState<Tab>("释义");
  const [idx, page] = useState(0);
  const [feedback, show] = useState("");
  const [busy, setBusy] = useState(false);
  const [local, save] = useState<Take>();
  const token = useRef(0);
  const active = playback?.active;
  useEffect(() => {
    if (!active) return;
    const pair = pairs.findIndex((l) => l.key === active),
      example = examples.findIndex((l) => l.key === active);
    setTab(pair >= 0 ? "搭配" : example >= 0 ? "例句" : "释义");
    page(Math.max(0, pair, example));
  }, [active]);
  const count = tab === "释义" ? entry.senses.length : tab === "搭配" ? pairs.length : tab === "例句" ? examples.length : usage.length;
  const line = (tab === "搭配" ? pairs[idx] : tab === "例句" ? examples[idx] : word) ?? word;
  const sense = entry.senses[idx];
  const take = playback?.take ?? local;
  const points = oral?.[line.key]?.score;
  const [dialect, choose] = useState(accent);
  const ipa = entry[dialect] || entry.uk || entry.us;
  function stopLocal() {
    ++token.current;
    stopAudio();
    stopCheck();
    stopReplay();
  }
  function stop() {
    if (playback) playback.pause();
    else stopLocal();
    setBusy(false);
    show("");
  }
  useEffect(() => {
    if (playback) return;
    function hide() {
      if (document.hidden) stop();
    }
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      stopLocal();
    };
  }, []);
  async function act(target: Line, mic = false, voice: Accent = dialect) {
    if (playback) return playback.single(target, mic, voice);
    stop();
    const n = token.current;
    setBusy(true);
    try {
      if (mic) await assess(target, () => token.current === n, show, save, show);
      else {
        const clip = target.kind === "word" ? atlas.audio(entry, voice) : target.clip ? atlas.audio(entry, target.clip) : null;
        if ((await play(clip, target.text, voice, study.speed)) === "unsupported") throw Error("无法播放");
      }
    } catch (e) {
      if (n === token.current) show((e as Error).message);
    } finally {
      if (n === token.current) setBusy(false);
    }
  }
  function move(delta: number) {
    stop();
    page((idx + delta + count) % count);
  }
  const finger = useRef<[number, number] | undefined>(undefined);
  const state = oral?.[entry.id];
  const flag = (v?: boolean) => (v == null ? "—" : v ? "✓" : "再练");
  const trained = pairs.filter((l) => {
    const m = oral?.[l.key];
    return m?.heard || m?.understood || (m?.score != null && !m.weak);
  }).length;
  return (
    <article className={"folio fo-" + mode}>
      <div className="fo-meta">
        <span className={"chip chip-level lv-" + entry.cefr}>{entry.cefr}</span>
        <span>{atlas.topics[topic]?.[1]}</span>
        {card && <span>{isMastered(card) ? "已掌握" : "学习中"}</span>}
        <div />
        {!playback && (
          <button aria-label="随身听" onClick={() => go({ page: "study", id: entry.id })}>
            <Headphones size={19} />
          </button>
        )}
        <button aria-label={saved ? "取消收藏" : "收藏单词"} aria-pressed={saved} onClick={() => toggleBookmark(entry.id)}>
          {saved ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
        </button>
        <button
          aria-label="生成分享卡片"
          onClick={() => {
            stop();
            void shareWord(atlas, entry);
          }}
        >
          <Share2 size={18} />
        </button>
      </div>
      <div className="fo-art">
        <Illustration src={atlas.img(entry)} word={entry.w} topic={topic} eager alt={entry.w + " 插画"} />
      </div>
      {ref && <div className="fo-id">№ {String(ref.order + 1).padStart(4, "0")}　·　Word Atlas</div>}
      <h2 lang="en" style={{ fontSize: "min(40px," + Math.min(10, 142 / entry.w.length) + "vw)" }}>
        {entry.w}
      </h2>
      <div className="fo-ipa">
        {(["uk", "us"] as const).map((acc) => (
          <button
            key={acc}
            aria-label={acc === "uk" ? "英式发音" : "美式发音"}
            aria-pressed={acc === dialect}
            onClick={() => {
              choose(acc);
              void act(word, false, acc);
            }}
          >
            {acc === "uk" ? "英" : "美"}
          </button>
        ))}
        <span className="ipa">{ipa}</span>
      </div>
      <nav className="fo-tabs" aria-label="词条内容">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              if (t !== tab) {
                stop();
                setTab(t);
                page(0);
              }
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      <div
        className="fo-page"
        key={tab + idx}
        onTouchStart={(e) => {
          finger.current = [e.touches[0].clientX, e.touches[0].clientY];
        }}
        onTouchEnd={(e) => {
          if (!finger.current || count <= 1) return;
          const [x, y] = finger.current,
            dx = e.changedTouches[0].clientX - x,
            dy = e.changedTouches[0].clientY - y;
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx > 0 ? -1 : 1);
        }}
      >
        {tab === "释义" && sense && (
          <>
            <div className="fo-meaning">
              <i>{sense.pos}</i> {sense.zh}
            </div>
            <div lang="en">{sense.en}</div>
          </>
        )}
        {tab === "搭配" && (
          <>
            <div className="fo-phrase" lang="en">
              <Highlight text={line.text} word={entry.w} />
            </div>
            <div>{line.zh}</div>
          </>
        )}
        {tab === "例句" && (
          <>
            <div lang="en">
              <i>{idx ? "雅思" : "日常"}</i> <Highlight text={line.text} word={entry.w} />
            </div>
            <div>{line.zh}</div>
          </>
        )}
        {tab === "用法" && usage[idx]}
      </div>
      <div className={"fo-controls" + (take?.key === line.key ? " has-take" : "")}>
        {count > 1 && (
          <div className="fo-pages">
            <button aria-label="上一条" onClick={() => move(-1)}>
              <ChevronLeft size={19} />
            </button>
            {idx + 1} / {count}
            <button aria-label="下一条" onClick={() => move(1)}>
              <ChevronRight size={19} />
            </button>
          </div>
        )}
        {tab === "搭配" && <Star name={line.key} />}
        <div className="fo-spacer" />
        {points != null && <b>{points}分</b>}
        {take?.key === line.key && (
          <button
            aria-label="回听录音"
            onClick={() => {
              stop();
              replay(take.pcm);
            }}
          >
            <AudioLines size={20} />
          </button>
        )}
        {busy ? (
          <button aria-label="停止" onClick={stop}>
            <Square size={18} />
          </button>
        ) : (
          <button className="fo-listen" aria-label="播放" onClick={() => act(line)}>
            <Volume2 size={22} />
          </button>
        )}
        <button className="fo-mic" aria-label="跟读评分" onClick={() => act(line, true)}>
          <Mic size={22} />
        </button>
      </div>
      {feedback && (
        <div className="fo-feedback" role="status">
          {feedback}
        </div>
      )}
      {tab === "释义" && (state?.heard != null || state?.understood != null || trained > 0) && (
        <div className="fo-stats">
          听辨 {flag(state?.heard)}　词义 {flag(state?.understood ?? (card ? card.lapses === 0 : undefined))}　搭配 {trained}/{pairs.length}
        </div>
      )}
    </article>
  );
}
