import { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  BookmarkCheck,
  Lightbulb,
  Share2,
  AudioLines,
  ArrowLeft,
  ArrowRight,
  Play,
  Pause,
  RotateCcw,
  SlidersHorizontal,
  Mic,
  Volume2,
} from "lucide-react";
import { allLines, groupLines, sequence } from "../study/lists";
import { definition, type Line } from "../study/plan";
import { type Take } from "../study/assess";
import { Star } from "../study/library";
import { Dictionary, Words, useLookup } from "./Lookup";
import { stopAudio } from "../lib/audio";
import { replay, stopReplay } from "../study/engine";
import { useDrill } from "../study/useDrill";
import { configure, Settings } from "../study/Settings";
import { Sheet } from "./Sheet";
import "./folio.css";

import type { Entry, WordRef } from "../atlas/types";
import { useAtlas } from "../atlas/context";
import { splitHighlight } from "../lib/text";
import { formatInterval, isMastered } from "../store/srs";
import { toggleBookmark, useStore } from "../store/store";
import { Illustration } from "./Illustration";
import { Speak } from "./Speak";
import { shareWord } from "./share";
import { openWord } from "../lib/router";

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

type Playback = {
  active: string;
  options: boolean;
  running: boolean;
  finished: boolean;
  step: string;
  tip: string;
  notice: string;
  take?: Take;
  start: () => void;
  pause: () => void;
  change: (mode: "listen" | "repeat") => void;
  seekLine: (offset: number) => void;
  focusLine?: string;
  scrolled: (v: boolean) => void;
};
type Props = {
  entry: Entry;
  mode?: "intro" | "study" | "detail";
  playback?: Playback;
  next?: () => void;
  prev?: () => void;
  reviewing?: boolean;
  last?: boolean;
};

export function EntryView({ entry, mode = "detail", playback, prev, next, last, reviewing }: Props) {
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
  const related = [
    ["词族", entry.fam],
    ["近义", entry.syn],
    ["反义", entry.ant],
  ] as const;
  const usage = [
    entry.tip && (
      <aside>
        <Lightbulb size={18} />
        <span>
          <Words text={entry.tip} />
        </span>
      </aside>
    ),
    entry.note && (
      <aside>
        <Words text={entry.note} />
      </aside>
    ),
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
                      <Words text={x} />
                    </button>
                  ) : (
                    <span key={i}>
                      <Words text={x} />
                    </span>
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
  const [options, settings] = useState(false);
  const [shownAccent, showAccent] = useState(accent);
  useEffect(() => showAccent(accent), [accent]);
  const scroll = useRef<HTMLDivElement>(null);
  const finger = useRef<[number, number] | null>(null);
  const follow = useRef(true);
  const drill = useDrill(entry, () => playback?.pause());
  useEffect(() => {
    if (playback?.options) drill.stop();
  }, [playback?.options]);
  const [compact, collapse] = useState(false);
  const held = useRef<"local" | "queue" | null>(null);
  const lookup = useLookup(
    scroll,
    () => {
      finger.current = null;
      held.current = drill.busy && drill.continuous ? "local" : playback?.running ? "queue" : null;
      if (drill.busy) drill.pause();
      if (playback?.running) playback.pause();
      stopAudio();
      stopReplay();
    },
    () => {
      const from = held.current;
      held.current = null;
      if (document.hidden) return;
      if (from === "local") void drill.resume();
      else if (from === "queue") playback?.start();
    },
  );
  function tap(l: Line) {
    if (playback?.running) {
      const offset = sequence(entry, study, playback.focusLine).findIndex((x) => x.kind !== "zh" && x.key === l.key);
      if (offset >= 0) {
        follow.current = true;
        drill.stop();
        playback.seekLine(offset);
        return;
      }
    }
    if (drill.busy && drill.continuous) follow.current = true;
    drill.tap(l, shownAccent);
  }
  const active = drill.key || playback?.active || "";
  const busy = drill.busy || !!playback?.running;
  const take = drill.key ? drill.take : (playback?.take ?? drill.take);
  const status = drill.status || playback?.step;
  const message = drill.tip || playback?.notice || playback?.tip;
  const repeat = study.mode === "repeat";
  function stop() {
    drill.stop();
    playback?.pause();
  }
  function group(kind: "phrase" | "example") {
    follow.current = true;
    drill.start(groupLines(entry, study, kind), undefined, shownAccent);
  }
  function change(v: "repeat" | "listen") {
    if (study.mode === v) return;
    drill.stop();
    if (playback) playback.change(v);
    else configure({ mode: v });
  }
  function toggle() {
    if (drill.busy) {
      drill.pause();
      return;
    }
    if (playback?.running) {
      playback.pause();
      return;
    }
    follow.current = true;
    if (drill.paused) {
      void drill.resume();
      return;
    }
    drill.stop();
    if (playback) playback.start();
    else
      drill.start(
        sequence(entry, study).filter((l) => l.kind !== "zh"),
        undefined,
        shownAccent,
      );
  }
  useEffect(() => {
    const pane = scroll.current;
    if (!pane || !active || !follow.current || lookup.term) return;
    const row = pane.querySelector<HTMLElement>("[data-active=true]");
    if (!row) return;
    const r = row.getBoundingClientRect(),
      frame = pane.getBoundingClientRect();
    if (active === entry.id && pane.scrollTop > 120) pane.scrollTo({ top: 0, behavior: "smooth" });
    else if (r.top < frame.top || r.bottom > frame.bottom - 5)
      pane.scrollTo({ top: pane.scrollTop + r.top - frame.top - 36, behavior: "smooth" });
  }, [active, entry.id, message, busy]);
  function feedback(l: Line) {
    const current = active === l.key;
    const feedback = current ? message : "";
    const score = oral?.[l.key]?.score;
    const canReplay = take?.key === l.key;
    if (!feedback && !canReplay && score == null) return null;
    return (
      <div className="fo-feedback" role={current ? "status" : undefined}>
        <span>{feedback || (score != null ? score + " 分" : "")}</span>

        {canReplay && (
          <button
            aria-label="回听录音"
            onClick={() => {
              if (take === drill.take) drill.listenBack();
              else if (playback?.take) {
                stop();
                replay(playback.take.pcm);
              }
            }}
          >
            <AudioLines size={20} />
          </button>
        )}
      </div>
    );
  }
  function mic(l: Line) {
    return (
      <button
        className="fo-mic"
        aria-label={l.kind === "word" ? "跟读评分" : "跟读 " + l.text}
        onClick={() => {
          follow.current = true;
          drill.start([l], "read");
        }}
      >
        <Mic size={21} />
      </button>
    );
  }
  function rows(items: Line[], kind: "phrase" | "example") {
    if (!items.length) return null;
    const name = kind === "phrase" ? "搭配" : "例句";
    return (
      <section className={"fo-" + kind + "s"}>
        <div className="fo-heading">
          <h3>
            {kind === "phrase" ? "常用搭配" : "例句"} <small>{items.length}</small>
          </h3>
          <button aria-label={"整组播放" + name} onClick={() => group(kind)}>
            <AudioLines size={17} />
            整组播放
          </button>
        </div>
        <div className="fo-stack">
          {items.map((l, i) => (
            <div key={l.key + i} className="fo-row" data-active={active === l.key}>
              <div className="fo-hit">
                <button className="fo-line" aria-label={"播放 " + l.text} onClick={() => tap(l)}>
                  <Volume2 size={18} />
                  <span>
                    {kind === "example" && <em>{l.clip === "ex" ? "日常" : l.clip === "ex2" ? "雅思" : "商务"}</em>}
                    <span className={"fo-" + kind} lang="en">
                      <Words text={l.text} head={kind === "example" ? entry.w : undefined} />
                    </span>
                    <span className="fo-zh">{l.zh}</span>
                  </span>
                </button>
                <div className="fo-tools">
                  <Star name={l.key} example={kind === "example"} />
                  {mic(l)}
                </div>
              </div>
              {feedback(l)}
            </div>
          ))}
        </div>
      </section>
    );
  }
  function meaning(index: number) {
    const s = entry.senses[index];
    if (!s) return null;
    const line = definition(entry, index);
    return (
      <div key={index} className={index ? "fo-secondary" : "fo-primary"}>
        <div className="fo-hit" data-active={!index && active === word.key}>
          <div className="fo-meaning">
            <i>{s.pos}</i> {s.zh}
          </div>
          {!index && (
            <>
              <button className="fo-speaker" aria-label={"播放 " + entry.w} onClick={() => tap(word)}>
                <Volume2 size={22} />
              </button>
              {mic(word)}
            </>
          )}
        </div>
        {!index && feedback(word)}
        {line.text && (
          <button
            className="fo-definition"
            data-active={active === line.key}
            lang="en"
            aria-label={"播放释义 " + line.text}
            onClick={() => tap(line)}
          >
            <Volume2 size={16} />
            <span>
              <Words text={line.text} />
            </span>
          </button>
        )}
      </div>
    );
  }
  const state = oral?.[entry.id];
  const flag = (v?: boolean) => (v == null ? "—" : v ? "✓" : "再练");
  const trained = pairs.filter((l) => {
    const m = oral?.[l.key];
    return m?.heard || m?.understood || (m?.score != null && !m.weak);
  }).length;
  const label = busy ? "暂停" : drill.paused ? "继续" : playback?.finished ? "再来一遍" : "连播";
  return (
    <article className={"folio fo-" + mode}>
      {mode !== "study" && (
        <div className="fo-toolbar">
          {compact ? (
            <button className="fo-mini" onClick={() => tap(word)} aria-label={"重听 " + entry.w}>
              <b>{entry.w}</b>
              <small className="ipa">{entry[shownAccent] || entry.uk || entry.us}</small>
              <Volume2 size={17} />
            </button>
          ) : (
            <span>
              {ref ? "№ " + String(ref.order + 1).padStart(4, "0") : ""} <i>Word Atlas</i>
            </span>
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
          <button
            aria-label="听读设置"
            onClick={() => {
              stop();
              settings(true);
            }}
          >
            <SlidersHorizontal size={19} />
          </button>
        </div>
      )}
      <div
        ref={scroll}
        className="fo-scroll"
        onScroll={(e) => {
          const v = e.currentTarget.scrollTop > 105;
          collapse(v);
          playback?.scrolled(v);
        }}
        onWheel={() => {
          follow.current = false;
        }}
        onTouchStart={(e) => {
          finger.current = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null;
        }}
        onTouchMove={(e) => {
          if (finger.current && Math.abs(e.touches[0].clientY - finger.current[1]) > 10) follow.current = false;
        }}
        onTouchCancel={() => {
          finger.current = null;
        }}
        onTouchEnd={(e) => {
          if (!finger.current || e.touches.length) return;
          const [x, y] = finger.current;
          finger.current = null;
          const dx = e.changedTouches[0].clientX - x,
            dy = e.changedTouches[0].clientY - y;
          if (Math.abs(dx) > 78 && Math.abs(dx) > 2 * Math.abs(dy)) {
            if (dx > 0) prev?.();
            else if (!last) next?.();
          }
        }}
      >
        <header className="fo-hero">
          <div>
            <div className="fo-tags">
              <span className={"chip chip-level lv-" + entry.cefr}>{entry.cefr}</span>
              {atlas.topics[topic]?.[1]}
              {card && <span>{isMastered(card) ? "已掌握" : "学习中"}</span>}
            </div>
            <h2 lang="en" style={{ fontSize: "min(38px," + Math.min(9.4, 110 / entry.w.length) + "vw)" }}>
              <Words text={entry.w} />
            </h2>
            <div className="fo-ipa">
              {(["uk", "us"] as const).map((v) => (
                <button
                  key={v}
                  aria-label={v === "uk" ? "英式发音" : "美式发音"}
                  aria-pressed={shownAccent === v}
                  onClick={() => {
                    showAccent(v);
                    drill.start([word], "hear", v);
                  }}
                >
                  {v === "uk" ? "英" : "美"}
                </button>
              ))}
              <span className="ipa">{entry[shownAccent] || entry.uk || entry.us}</span>
            </div>
          </div>
          <Illustration src={atlas.img(entry)} word={entry.w} topic={topic} eager alt={entry.w + " 插画"} />
        </header>
        <div className="fo-word">{entry.senses.map((_, i) => meaning(i))}</div>
        {rows(pairs, "phrase")}
        {rows(examples, "example")}
        <div className="fo-usage">
          {usage.map((v, i) => (
            <div key={"usage" + i}>{v}</div>
          ))}
          <div>
            听辨 {flag(state?.heard)}　词义 {flag(state?.understood ?? (card ? card.lapses === 0 : undefined))}　搭配 {trained}/
            {pairs.length}
          </div>
        </div>
        <div className="fo-end">
          {mode === "study" && (
            <button
              aria-label="生成分享卡片"
              onClick={() => {
                stop();
                void shareWord(atlas, entry);
              }}
            >
              <Share2 size={18} />
            </button>
          )}
          <button onClick={() => scroll.current?.scrollTo({ top: 0, behavior: "smooth" })}>回到词头 ↑</button>
        </div>
      </div>
      <div className="wa-dock">
        {(status || (!active && message) || playback?.notice) && (
          <div className="fo-status" role="status">
            {playback?.notice || status || message}
          </div>
        )}
        <div className="wa-transport">
          <button aria-label="上一词" className="fo-prev" disabled={!prev} onClick={prev}>
            <ArrowLeft size={23} />
          </button>
          <div className="fo-seg">
            {(["listen", "repeat"] as const).map((v) => (
              <button key={v} aria-pressed={repeat === (v === "repeat")} onClick={() => change(v)}>
                {v === "listen" ? "纯听" : "跟读"}
              </button>
            ))}
          </div>
          <button className="solid" aria-label={label === "连播" ? "开始" + (repeat ? "跟读" : "纯听") : label} onClick={toggle}>
            {busy ? <Pause size={17} /> : playback?.finished ? <RotateCcw size={17} /> : <Play size={17} />}
            {label}
          </button>
          <button className="fo-next" disabled={!next} onClick={next}>
            {mode === "intro" && !reviewing ? "认识了" : last ? "完成" : "下一词"}
            <ArrowRight size={18} />
          </button>
        </div>
      </div>
      {lookup.term && <Dictionary term={lookup.term} accent={shownAccent} close={lookup.close} />}
      {options && (
        <Sheet open onClose={() => settings(false)} label="听读设置">
          <div className="wa">
            <Settings close={() => settings(false)} />
          </div>
        </Sheet>
      )}
    </article>
  );
}
