import { useEffect, useRef, useState, useMemo } from "react";
import { ArrowLeft, BookOpen, Bookmark, BookmarkCheck, ChevronRight, Headphones, Mic, SlidersHorizontal } from "lucide-react";
import { Sheet } from "../ui/Sheet";
import { useAtlas, useEntry } from "../atlas/context";
import { go } from "../lib/router";
import { AtlasVoice, play, stopAudio } from "../lib/audio";
import { setAmbience } from "../lib/sound";
import { toggleBookmark, useStore } from "../store/store";
import { shuffle } from "../lib/text";
import { configure, Settings } from "./Settings";
import { Library, mark } from "./library";
import { playlist, sources, sequence, type Item } from "./lists";
import { actions, type Mode, type Line } from "./plan";
import { android, native, warm, stopCheck, dispose, stopReplay, type Position } from "./engine";
import "./study.css";
import { assess } from "./assess";
import { EntryView } from "../ui/EntryView";

const wait = (n: number) => new Promise((resolve) => setTimeout(resolve, n));
const modes: Record<Mode, string> = { listen: "纯听", repeat: "跟读", free: "自由" };
const names = { definition: "英文释义", word: "单词", phrase: "词组", example: "例句", zh: "中文" };
type List = { items: Item[]; at: number; title: string; minutes: number };
const timeOptions = [3, 5, 10, 20, 0];
export function Study({ id, line }: { id?: string; line?: string }) {
  const a = useAtlas();
  const s = useStore((x) => x.settings);
  const prefs = s.study;
  const p = useStore((x) => x.progress);
  const [tab, setTab] = useState<"home" | "library" | "practice">(
    id && a.byId.has(id) ? "practice" : line === "practice:library" ? "library" : "home",
  );
  const [options, settings] = useState(false);
  const [scrolled, scrollTitle] = useState(false);
  const [auto, autoStart] = useState(false);
  const [positionKey, remember] = useState("");
  const progressKey = "word-atlas:cue:" + a.id;
  const playMode = prefs.mode === "repeat" ? "repeat" : "listen";
  const resumeKey = "word-atlas:listen:" + a.id;
  const [last, setLast] = useState<List | undefined>(() => {
    try {
      const r = JSON.parse(localStorage.getItem(resumeKey) ?? "null");
      if (
        r?.items?.length &&
        r.items[r.at] &&
        r.items.every((x: Item) => a.byId.has(x.id) && (!x.line || typeof x.line === "string"))
      )
        return r;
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
  const [source, setSource] = useState(() => {
    const k = line?.split(":")[1];
    if (k && Object.hasOwn(sources, k)) return k;
    return playlist(a, p, s, "today").length ? "today" : playlist(a, p, s, "due").length ? "due" : "all";
  });
  const [minutes, setMinutes] = useState(0);
  const [running, run] = useState(false);
  const [selected, select] = useState(id && (line === "#0" || line === "#1") ? id + "|" + line : "");
  const [step, label] = useState("");
  const [tip, say] = useState("");
  const [notice, warn] = useState("");
  const [finished, end] = useState(false);
  const [take, save] = useState<{ key: string; pcm: string }>();

  const token = useRef(0);
  const deadline = useRef(0);
  const cursor = useRef({ at: 0, offset: 0, action: 0 });
  const queue = useRef<{ id: string; items: { index: number; offset: number; line: Line }[] }>({ id: "", items: [] });
  const ready = useRef<Promise<unknown>>(Promise.resolve());
  const item = list.items[list.at];
  const { entry, error } = useEntry(tab === "practice" ? item?.id : null);
  const choices = useMemo(() => (tab === "home" ? playlist(a, p, s, source) : []), [a, p, s, tab, source]);
  useEffect(() => {
    if (!entry || !positionKey) return;
    const seq = sequence(entry, prefs, item.line);
    const offset = seq.findIndex((x) => x.key === positionKey && x.kind !== "zh");
    if (offset >= 0) {
      cursor.current.offset = offset;
      select(positionKey);
    }
    remember("");
  }, [entry, positionKey]);
  useEffect(() => {
    if (auto && entry && !positionKey) {
      autoStart(false);
      void start();
    }
  }, [auto, entry, positionKey]);
  function rememberLine(id: string, key: string) {
    try {
      localStorage.setItem(progressKey, JSON.stringify({ id, key }));
    } catch {
      /* unavailable storage */
    }
  }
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
    const target = base.items[idx];
    select(target.line ? target.id + "|" + target.line : "");
    scrollTitle(false);
    save(undefined);
    say("");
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
      if (!ev.rep) rememberLine(list.items[row.index].id, row.line.key);
      label(names[row.line.kind] + " · " + (ev.rep + 1) + "/" + row.line.count);
      if (!ev.rep && row.line.kind !== "zh" && row.line.kind !== "definition") mark(row.line.key, { last: Date.now() });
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
  function complete(timed = false) {
    run(false);
    end(true);
    rememberLine("", "");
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
    scrollTitle(false);
    remember("");
    if (!random) {
      try {
        const lastCue = JSON.parse(localStorage.getItem(progressKey) || "null");
        if (lastCue?.id === items[at]?.id && typeof lastCue.key === "string") remember(lastCue.key);
      } catch {
        /* invalid saved position */
      }
    } else rememberLine("", "");
    deadline.current = 0;
    if (random && prefs.order === "shuffle") items = shuffle(items, Date.now());
    cursor.current = { at, offset: 0, action: 0 };
    const data = { items, at, title, minutes };
    seek(data);
    if (items[at].line) select(items[at].id + "|" + items[at].line);
    setTab("practice");
    window.scrollTo(0, 0);
  }
  function jump(idx: number) {
    reset();
    cursor.current = { at: idx, offset: 0, action: 0 };
    atWord(idx, list);
    rememberLine("", "");
    autoStart(running);
    window.scrollTo(0, 0);
  }
  function change(m: Mode) {
    pause();
    configure({ mode: m });
    cursor.current.action = 0;
    autoStart(false);
    label("");
    say("");
    warn("");
  }
  function url(l: Line, index: number) {
    const ref = a.byId.get(list.items[index].id)!;
    return l.kind === "word" ? a.audio(ref, s.accent) : l.clip ? a.audio(ref, l.clip) : null;
  }
  async function check(l: Line, n: number) {
    await assess(l, () => n === token.current, label, save, say);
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
      if (android && playMode === "listen" && a.kind === "open") {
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
      if (playMode === "repeat") warm();
      let i = begin;
      while (n === token.current) {
        const x = list.items[i],
          e = await a.entry(x.id);
        if (n !== token.current) return;
        const seq = sequence(e, prefs, x.line);
        if (!seq.length) throw Error("当前词组已调整，请从词组库重新选择。");
        for (let j = cursor.current.offset; j < seq.length; j++) {
          const l = seq[j];
          say("");
          select(l.key);
          rememberLine(x.id, l.key);
          const steps = actions(l, playMode);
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
                if (k === 0 && l.kind !== "definition") mark(l.key, { last: Date.now() });
              }
            } else {
              say("");
              await check(l, n);
            }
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
    autoStart(false);
    if (options) {
      settings(false);
      return;
    }
    if (tab === "practice" && list.title === "词组练习") {
      setTab("library");
      return;
    }
    if (tab === "home" || (tab === "library" && line === "practice:library"))
      go({ page: line?.startsWith("practice:") ? "practice" : "today" });
    else setTab("home");
  }

  const manage = () => {
    pause();
    cursor.current.offset = cursor.current.action = 0;
    settings(true);
  };
  return (
    <div className={tab === "practice" ? "wa wa-session" : "wa"}>
      {options && (
        <Sheet open onClose={() => settings(false)} label="听读设置">
          <div className="wa">
            <Settings close={() => settings(false)} />
          </div>
        </Sheet>
      )}
      <>
        <div className="wa-head">
          <button onClick={back} aria-label="返回">
            <ArrowLeft />
          </button>
          <strong>
            {tab === "library" ? "词组库" : tab === "home" ? "随身听" : scrolled && entry ? entry.w : list.title}
            {tab === "practice" && (
              <small>
                {list.at + 1} / {list.items.length}
                {list.minutes ? " · " + list.minutes + " 分" : ""}
              </small>
            )}
          </strong>
          {tab === "practice" && entry && (
            <button
              className="wa-save"
              aria-label={p.bookmarks.includes(entry.id) ? "取消收藏" : "收藏单词"}
              aria-pressed={p.bookmarks.includes(entry.id)}
              onClick={() => toggleBookmark(entry.id)}
            >
              {p.bookmarks.includes(entry.id) ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
            </button>
          )}
          <button aria-label="听读设置" onClick={manage}>
            <SlidersHorizontal size={20} />
          </button>
        </div>
        {tab === "practice" ? (
          <div className="wa-meter">
            <div style={{ width: (100 * (list.at + 1)) / list.items.length + "%" }} />
          </div>
        ) : (
          <div className="wa-modes">
            {(Object.keys(modes) as Mode[]).map((m) => (
              <button key={m} aria-pressed={prefs.mode === m} onClick={() => change(m)}>
                {m === "listen" ? <Headphones size={16} /> : m === "repeat" ? <Mic size={16} /> : <BookOpen size={16} />}
                {modes[m]}
              </button>
            ))}
          </div>
        )}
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
                    (prefs.mode === "free"
                      ? "按需点读"
                      : prefs.words +
                        " 遍单词 · " +
                        (prefs.limit === 10 ? "全部搭配" : prefs.limit + " 组搭配") +
                        " · " +
                        prefs.examples +
                        " 遍例句")
                  : "暂无内容，换个列表试试"}
              </p>
              <button
                className="solid"
                disabled={!choices.length}
                onClick={() => open(choices, sources[source] ?? "主题听读", 0, minutes)}
              >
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
              <span>词组库</span>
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
          </>
        ) : entry ? (
          <>
            <EntryView
              key={item.id + "|" + (item.line ?? "")}
              entry={entry}
              mode="study"
              prev={list.at > 0 ? () => jump(list.at - 1) : undefined}
              last={list.at + 1 === list.items.length}
              next={list.at + 1 === list.items.length ? back : () => jump(list.at + 1)}
              playback={{
                options,
                active: selected,
                take,
                running,
                finished,
                tip,
                step,
                notice,
                change,
                scrolled: scrollTitle,
                start: () => void start(finished),
                seekLine: (offset) => {
                  cursor.current = { at: list.at, offset, action: 0 };
                  if (running) pause();
                  autoStart(true);
                },
                focusLine: item.line,
                pause: () => {
                  pause();
                  say("");
                  warn("");
                },
              }}
            />
          </>
        ) : (
          <p>{error || "正在打开词卡…"}</p>
        )}
      </>
    </div>
  );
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
