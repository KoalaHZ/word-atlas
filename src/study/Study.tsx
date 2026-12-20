import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Mic,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  Bookmark,
  BookmarkCheck,
} from "lucide-react";
import { useAtlas, useEntry } from "../atlas/context";
import { go } from "../lib/router";
import { AtlasVoice, play, stopAudio } from "../lib/audio";
import { setAmbience } from "../lib/sound";
import { store, useStore, toggleBookmark } from "../store/store";
import { shuffle } from "../lib/text";
import { configure, Settings } from "./Settings";
import { Library, mark, Star } from "./library";
import { allLines, playlist, sources, sequence, type Item } from "./lists";
import { actions, type Mode, type Line } from "./plan";
import { android, native, warm, stopCheck, score, dispose, replay, stopReplay, type Position } from "./engine";
import "./study.css";

const wait = (n: number) => new Promise((resolve) => setTimeout(resolve, n));
const modes: Record<Mode, string> = { listen: "纯听", repeat: "跟读", free: "自由" };
const names = { word: "单词", phrase: "词组", example: "例句", zh: "中文" };
type List = { items: Item[]; at: number; title: string; minutes: number };
const timeOptions = [3, 5, 10, 20, 0];
export function Study({ id, line }: { id?: string; line?: string }) {
  const a = useAtlas();
  const s = useStore((x) => x.settings);
  const prefs = s.study;
  const p = useStore((x) => x.progress);
  const [tab, setTab] = useState<"home" | "library" | "practice">(id && a.byId.has(id) ? "practice" : "home");
  const [options, settings] = useState(false);
  const resumeKey = "word-atlas:listen:" + a.id;
  const [last, setLast] = useState<List | undefined>(() => {
    try {
      const r = JSON.parse(localStorage.getItem(resumeKey) ?? "null");
      if (r?.items?.length && r.items[r.at] && r.items.every((x: Item) => a.byId.has(x.id) && (!x.line || typeof x.line === "string"))) return r;
    } catch {
      /* no saved list */
    }
  });
  const [list, setList] = useState<List>({
    items: id ? [{ id, line: line === "#0" || line === "#1" ? line : undefined }] : [],
    at: 0,
    title: "词卡练习",
    minutes: 0,
  });
  const [source, setSource] = useState(() => (playlist(a, p, s, "today").length ? "today" : playlist(a, p, s, "due").length ? "due" : "all"));
  const [minutes, setMinutes] = useState(0);
  const [running, run] = useState(false);
  const [selected, select] = useState("");
  const [step, label] = useState("");
  const [tip, say] = useState("");
  const [notice, warn] = useState("");
  const [finished, end] = useState(false);
  const [take, save] = useState<{ key: string; pcm: string }>();
  const [showAll, expand] = useState(false);
  const token = useRef(0);
  const deadline = useRef(0);
  const cursor = useRef({ at: 0, offset: 0, action: 0 });
  const queue = useRef<{ id: string; items: { index: number; offset: number; line: Line }[] }>({ id: "", items: [] });
  const ready = useRef<Promise<unknown>>(Promise.resolve());
  const item = list.items[list.at];
  const { entry, error } = useEntry(tab === "practice" ? item?.id : null);
  const choices = playlist(a, p, s, source);
  function pause() {
    ++token.current;
    queue.current.id = "";
    if (android) void native.stop().catch(() => {});
    stopCheck();
    stopAudio();
    stopReplay();
    run(false);
    label("");
  }
  function seek(next: List) {
    setList(next);
    setLast(next);
    try {
      localStorage.setItem(resumeKey, JSON.stringify(next));
    } catch {
      warn("手机存储空间不足，无法保存播放位置。");
    }
  }
  function atWord(idx: number, base: List) {
    seek({ ...base, at: idx });
    save(undefined);
    say("");
    expand(false);
  }
  function position(ev: Position) {
    if (!ev.id || ev.id !== queue.current.id) return;
    const row = queue.current.items[ev.pos];
    if (!row) return;
    if (ev.event === "playing") {
      if (cursor.current.at !== row.index) {
        atWord(row.index, list);
        window.scrollTo(0, 0);
      }
      cursor.current = { at: row.index, offset: row.offset, action: ev.rep };
      run(true);
      select(row.line.key);
      label(names[row.line.kind] + " · " + (ev.rep + 1) + "/" + row.line.count);
      if (!ev.rep && row.line.kind !== "zh") mark(row.line.key, { last: Date.now() });
    } else if (ev.event === "nozh") warn("本机中文离线语音不可用，已跳过释义朗读。");
    else {
      run(false);
      label("");
      if (ev.event === "paused") say("播放暂停");
      if (ev.event === "error") warn("播放失败，请重试或切换到自由模式。");
      if (ev.event === "end" || ev.event === "timer") complete(ev.event === "timer");
    }
  }
  const handler = useRef(position);
  handler.current = position;
  useEffect(() => {
    stopAudio();
    void setAmbience(null);
    const listener = android ? native.addListener("position", (evt) => handler.current(evt)) : undefined;
    if (listener) ready.current = listener;
    const hide = () => {
      if (document.hidden && !queue.current.id) pause();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      if (listener) void listener.then((h) => h.remove());
      pause();
      dispose();
    };
  }, []);
  useEffect(() => {
    if (!selected || !running) return;
    const el = document.querySelector<HTMLElement>(".wa-current");
    if (el && (el.getBoundingClientRect().bottom > innerHeight - 190 || el.getBoundingClientRect().top < 60))
      el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [selected, running, entry]);
  function complete(timed = false) {
    run(false);
    end(true);
    label("");
    select("");
    say(timed ? "本次计时已结束" : "本组练习已完成");
    if (timed && cursor.current.at + 1 < list.items.length) seek({ ...list, at: cursor.current.at + 1 });
    cursor.current = { at: 0, offset: 0, action: 0 };
    deadline.current = 0;
  }
  function reset() {
    pause();
    say("");
    save(undefined);
    warn("");
    select("");
    end(false);
  }
  function open(items: Item[], title: string, at = 0, minutes = 0, random = true) {
    if (!items.length) return;
    reset();
    deadline.current = 0;
    if (random && prefs.order === "shuffle") items = shuffle(items, Date.now());
    cursor.current = { at, offset: 0, action: 0 };
    const data = { items, at, title, minutes };
    seek(data);
    setTab("practice");
    window.scrollTo(0, 0);
  }
  function jump(idx: number) {
    reset();
    cursor.current = { at: idx, offset: 0, action: 0 };
    atWord(idx, list);
    window.scrollTo(0, 0);
  }
  function change(m: Mode) {
    pause();
    configure({ mode: m });
    cursor.current.action = 0;
    label("");
    say("");
    warn("");
  }
  function url(l: Line, index: number) {
    const ref = a.byId.get(list.items[index].id)!;
    return l.kind === "word" ? a.audio(ref, s.accent) : l.clip ? a.audio(ref, l.clip) : null;
  }
  async function check(l: Line, n: number) {
    if (!android) throw Error("离线跟读请在 Android 听读版中使用。");
    if (document.hidden || n !== token.current) return;
    warm();
    await native.permit();
    if (document.hidden || n !== token.current) return;
    label("请读 · " + l.text);
    const { pcm } = await native.record({ words: l.text.split(/\s+/).length });
    if (n !== token.current) return;
    save({ key: l.key, pcm });
    label("本机评分中…");
    const result = await score(l.text.trim(), pcm);
    if (n !== token.current) return;
    if (result.status === "contrast") {
      say("容易与 " + result.alt + " 混淆，请对比示范再读，本次不计分。");
      return;
    }
    if (result.status !== "ready")
      throw Error(
        result.status === "retry"
          ? "没有听清完整内容，请重新跟读。本次不计分。"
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
  async function single(l: Line, mic = false) {
    pause();
    const n = token.current;
    select(l.key);
    run(true);
    say("");
    warn("");
    try {
      if (mic) await check(l, n);
      else {
        label("播放示范");
        const status = await play(url(l, list.at), l.text, s.accent, prefs.speed);
        if (status === "unsupported") throw Error("无法播放示范，请检查语音引擎。");
      }
    } catch (e) {
      if (n === token.current) warn((e as Error).message);
    } finally {
      if (n === token.current) {
        run(false);
        label("");
      }
    }
  }
  async function start(restart = false) {
    if (running) {
      pause();
      return;
    }
    pause();
    const n = token.current;
    warn("");
    say("");
    end(false);
    run(true);
    if (restart) {
      cursor.current = { at: 0, offset: 0, action: 0 };
      atWord(0, list);
      deadline.current = 0;
    }
    if (!deadline.current && list.minutes) deadline.current = Date.now() + list.minutes * 60000;
    const begin = cursor.current.at;
    try {
      if (android && prefs.mode === "listen" && a.kind === "open") {
        label("准备随身听…");
        const rows: { index: number; offset: number; line: Line }[] = [];
        const from = prefs.order === "loop" ? 0 : begin;
        for (let i = from; i < list.items.length; i++) {
          const x = list.items[i],
            e = await a.entry(x.id);
          if (token.current !== n) return;
          sequence(e, prefs, x.line).forEach((line, offset) => rows.push({ line, index: i, offset }));
        }
        const first = rows.findIndex((r) => r.index === begin && r.offset === cursor.current.offset);
        const uid = n + "-" + Date.now();
        await ready.current;
        if (n !== token.current) return;
        queue.current = { id: uid, items: rows };
        await native.queue({
          id: uid,
          start: Math.max(0, first),
          rep: cursor.current.action,
          accent: s.accent,
          gap: prefs.gap,
          speed: prefs.speed,
          order: prefs.order,
          minutes: list.minutes ? Math.max(1, Math.ceil((deadline.current - Date.now()) / 60000)) : 0,
          items: rows.map(({ index, line: l }) => ({
            index,
            text: l.text,
            count: l.count,
            zh: l.kind === "zh",
            file: url(l, index)?.replace(/^.*?atlas\//, "atlas/") || "",
            delay: l.kind === "zh" && prefs.meaning === "before" ? 3000 : prefs.gap,
          })),
        });
        return;
      }
      if (prefs.mode === "repeat") warm();
      let i = begin;
      while (n === token.current) {
        const x = list.items[i],
          e = await a.entry(x.id);
        if (n !== token.current) return;
        const seq = sequence(e, prefs, x.line);
        if (!seq.length) throw Error("当前词组已调整，请从词组库重新选择。");
        for (let j = cursor.current.offset; j < seq.length; j++) {
          const l = seq[j];
          select(l.key);
          const steps = actions(l, prefs.mode);
          for (let k = cursor.current.action; k < steps.length; k++) {
            if (n !== token.current) return;
            cursor.current = { at: i, offset: j, action: k };
            if (steps[k] === "play") {
              label(names[l.kind] + " · " + steps.slice(0, k + 1).filter((t) => t === "play").length + "/" + l.count);
              if (l.kind === "zh") {
                const ok = await speakChinese(l.text);
                if (!ok && token.current === n) warn("本机中文离线语音不可用，已跳过释义朗读。");
              } else {
                const st = await play(url(l, i), l.text, s.accent, prefs.speed);
                if (n !== token.current) return;
                if (st === "unsupported") throw Error("此设备无法合成语音，请用 Android 听读版。");
                if (k === 0) mark(l.key, { last: Date.now() });
              }
            } else await check(l, n);
            if (n !== token.current) return;
            await wait(l.kind === "zh" && prefs.meaning === "before" ? 3000 : prefs.gap);
            if (n !== token.current) return;
          }
          cursor.current.action = 0;
        }
        if (deadline.current && Date.now() >= deadline.current) {
          complete(true);
          return;
        }
        if (prefs.order !== "one") i++;
        if (i === list.items.length) {
          if (prefs.order !== "loop") {
            complete();
            return;
          }
          i = 0;
        }
        cursor.current = { at: i, offset: 0, action: 0 };
        atWord(i, list);
        window.scrollTo(0, 0);
      }
    } catch (err) {
      if (n === token.current) {
        queue.current.id = "";
        warn((err as Error).message);
        run(false);
        label("");
      }
    }
  }
  function back() {
    reset();
    if (options) {
      settings(false);
      return;
    }
    if (tab === "home") go({ page: "today" });
    else setTab("home");
  }
  const accent = s.accent;
  const manage = () => {
    pause();
    cursor.current.offset = cursor.current.action = 0;
    settings(true);
    window.scrollTo(0, 0);
  };
  const word = entry && p.oral?.[entry.id];
  const pairMarks =
    entry &&
    allLines(entry, prefs)
      .filter((l) => l.kind === "phrase")
      .map((l) => p.oral?.[l.key]);
  return (
    <div className="wa">
      {options ? (
        <Settings close={() => settings(false)} />
      ) : (
        <>
          <div className="wa-head">
            <button onClick={back} aria-label="返回">
              <ArrowLeft />
            </button>
            <strong>{tab === "library" ? "词组库" : tab === "home" ? "随身听" : list.title}</strong>
            <button aria-label="听读设置" onClick={manage}>
              <SlidersHorizontal size={20} />
            </button>
          </div>
          <div className="wa-modes">
            {(Object.keys(modes) as Mode[]).map((m) => (
              <button key={m} aria-pressed={prefs.mode === m} onClick={() => change(m)}>
                {m === "listen" ? <Headphones size={16} /> : m === "repeat" ? <Mic size={16} /> : <BookOpen size={16} />}
                {modes[m]}
              </button>
            ))}
          </div>
          {tab === "library" ? (
            <Library choose={(xs) => open(xs, "词组练习", 0, minutes)} />
          ) : tab === "home" ? (
            <>
              <section className="wa-plan">
                <h2>今天练多久？</h2>
                <div className="wa-times">
                  {timeOptions.map((x) => (
                    <button aria-pressed={minutes === x} key={x} onClick={() => setMinutes(x)}>
                      {x ? x + " 分" : "不限"}
                    </button>
                  ))}
                </div>
                <label htmlFor="wa-list">播放列表</label>
                <select id="wa-list" value={source} onChange={(e) => setSource(e.target.value)}>
                  {Object.entries(sources).map(([key, name]) => (
                    <option value={key} key={key}>
                      {name}
                    </option>
                  ))}
                  {a.topics.map(([, name], i) => (
                    <option value={"t" + i} key={i}>
                      {name}
                    </option>
                  ))}
                </select>
                <p>
                  {choices.length
                    ? choices.length.toLocaleString() +
                      " 项 · " +
                      (prefs.mode === "free" ? "按需点读" : prefs.words + " 遍单词 · " + prefs.limit + " 组搭配 · " + prefs.examples + " 遍例句")
                    : "暂无内容，换个列表试试"}
                </p>
                <button className="solid" disabled={!choices.length} onClick={() => open(choices, sources[source] ?? "主题听读", 0, minutes)}>
                  进入{modes[prefs.mode]} <ChevronRight size={18} />
                </button>
                {last && (
                  <button className="wa-last" onClick={() => open(last.items, last.title, last.at, last.minutes, false)}>
                    继续 · {a.byId.get(last.items[last.at].id)?.word}（{last.at + 1}/{last.items.length}）
                  </button>
                )}
              </section>
              <button className="wa-link" onClick={() => setTab("library")}>
                <BookOpen />
                <span>
                  独立词组库<small>中英搜索 · 收藏 · 连续跟读</small>
                </span>
                <ChevronRight />
              </button>
              <h3>工作专题</h3>
              <div className="wa-work">
                {["money", "loan", "deal", "lead"].map((k) => (
                  <button key={k} onClick={() => open(playlist(a, p, s, k), sources[k], 0, minutes)}>
                    {sources[k]}
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
              <p className="wa-muted">纯听模式不会启动麦克风，也不会改变记忆复习进度。跟读需要前台使用，例句可自由选择评分。</p>
            </>
          ) : entry ? (
            <>
              <section className="wa-word">
                <div className="wa-top">
                  <span>
                    {list.at + 1} / {list.items.length}
                    {list.minutes ? " · " + list.minutes + " 分钟" : ""}
                  </span>
                  <button aria-label="收藏单词" onClick={() => toggleBookmark(entry.id)}>
                    {p.bookmarks.includes(entry.id) ? <BookmarkCheck /> : <Bookmark />}
                  </button>
                </div>
                <div className="wa-hero">
                  <div>
                    <h1>{entry.w}</h1>
                    <p>{accent === "uk" ? entry.uk : entry.us}</p>
                    <p>{entry.senses[0]?.zh}</p>
                  </div>
                  {a.img(entry) && <img alt="" src={a.img(entry)!} />}
                </div>
                <div className="wa-stats">
                  <span>听辨 {flag(word?.heard)}</span>
                  <span>词义 {flag(word?.understood ?? (p.cards[entry.id] ? p.cards[entry.id].lapses === 0 : undefined))}</span>
                  <span>发音 {word?.score ?? "—"}</span>
                  <span>
                    搭配 {pairMarks?.filter((v) => v?.understood || v?.heard || (v?.score != null && !v.weak)).length}/{entry.col.length}
                  </span>
                </div>
              </section>
              <div className="wa-lines">
                {allLines(entry, prefs)
                  .filter((l) => l.kind !== "zh")
                  .map((l, i) => {
                    const selectedRow = selected === l.key || (!selected && item.line && l.key === item.id + "|" + item.line);
                    if (item.line && l.key !== item.id + "|" + item.line) return null;
                    const active = !!item.line || l.kind === "word" || (l.kind === "phrase" && i <= Math.max(2, prefs.limit)) || l.clip === "ex";
                    if (!active && !showAll && !selectedRow) return null;
                    const score = p.oral?.[l.key]?.score;
                    return (
                      <section className={"wa-line " + (selectedRow ? "wa-current" : "")} key={l.key + i}>
                        <div className="wa-top">
                          <b>
                            {names[l.kind]}
                            {l.kind === "phrase" ? " " + i : l.clip === "ex2" ? " · 雅思" : ""}
                          </b>
                          <span>
                            {score == null ? "" : score + " 分"}
                            {l.kind === "phrase" && <Star name={l.key} />}
                          </span>
                        </div>
                        <h3 lang="en">{l.text}</h3>
                        {l.kind !== "word" && <p>{l.zh}</p>}
                        <div className="wa-tools">
                          <button onClick={() => single(l)}>
                            <Volume2 size={16} />
                            听示范
                          </button>
                          <button onClick={() => single(l, true)}>
                            <Mic size={16} />
                            练发音
                          </button>
                          {take?.key === l.key && (
                            <button
                              onClick={() => {
                                pause();
                                replay(take.pcm);
                              }}
                            >
                              听自己
                            </button>
                          )}
                        </div>
                      </section>
                    );
                  })}
                {!item.line && (
                  <button className="wa-more" onClick={() => expand(!showAll)}>
                    {showAll ? "收起" : "查看全部搭配和例句"}
                  </button>
                )}
              </div>
              <div className="wa-dock">
                {notice && <p role="alert">{notice}</p>}
                <p role="status">
                  {step || (finished ? "" : prefs.mode === "free" ? "点上方示范或练发音" : tip ? "" : running ? "准备中…" : "已就绪")}
                  {tip && <strong> {tip}</strong>}
                </p>
                <div className="wa-transport">
                  <button aria-label="上一词" disabled={list.at === 0} onClick={() => jump(list.at - 1)}>
                    <ChevronLeft />
                  </button>
                  {prefs.mode !== "free" || running ? (
                    <button className="solid" onClick={() => start(finished)}>
                      {running ? <Pause size={17} /> : finished ? <RotateCcw size={17} /> : <Play size={17} />}
                      {running ? "暂停" : finished ? "再来一遍" : "开始" + modes[prefs.mode]}
                    </button>
                  ) : (
                    <button className="solid" onClick={() => single(sequence(entry, prefs, item.line)[0] ?? allLines(entry, prefs)[0])}>
                      听示范
                    </button>
                  )}
                  <button aria-label="下一词" disabled={list.at + 1 === list.items.length} onClick={() => jump(list.at + 1)}>
                    <ChevronRight />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <p>{error || "正在打开词卡…"}</p>
          )}
        </>
      )}
    </div>
  );
}
function flag(v?: boolean) {
  return v == null ? "—" : v ? "✓" : "再练";
}
async function speakChinese(text: string) {
  if (android)
    return AtlasVoice.chinese({ text }).then(
      () => true,
      () => false,
    );
  if (!window.speechSynthesis) return false;
  const voice = speechSynthesis.getVoices().find((v) => v.localService && v.lang.startsWith("zh"));
  if (!voice) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  return new Promise<boolean>((r) => {
    u.onend = () => r(true);
    u.onerror = () => r(false);
    speechSynthesis.speak(u);
  });
}
