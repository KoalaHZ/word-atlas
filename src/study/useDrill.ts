import { useEffect, useRef, useState } from "react";
import type { Accent, Entry } from "../atlas/types";
import { useAtlas } from "../atlas/context";
import { play, stopAudio } from "../lib/audio";
import { useStore } from "../store/store";
import { assess, type Take } from "./assess";
import { replay, stopCheck, stopReplay } from "./engine";
import { mark } from "./library";
import { actions, type Line } from "./plan";

type Cue = { line: Line; read: boolean; title: string; voice: Accent };
export function useDrill(entry: Entry, interrupt: () => void) {
  const atlas = useAtlas();
  const { accent, study } = useStore((s) => s.settings);
  const pending = useRef<Cue[]>([]);
  const serial = useRef(0);
  const own = useRef(false);
  const batch = useRef<Line[]>([]);
  const [state, set] = useState({ key: "", busy: false, status: "", tip: "", paused: false });
  const [take, save] = useState<Take>();
  function cancel() {
    ++serial.current;
    if (own.current) {
      stopAudio();
      stopCheck();
      stopReplay();
      own.current = false;
    }
  }
  function stop() {
    cancel();
    pending.current = [];
    batch.current = [];
    set({ key: "", busy: false, paused: false, status: "", tip: "" });
  }
  function pause() {
    cancel();
    set((s) => ({ ...s, paused: pending.current.length > 0, busy: false, status: "" }));
  }
  useEffect(() => {
    const hidden = () => {
      if (document.hidden && own.current) pause();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      cancel();
    };
  }, []);
  async function resume() {
    cancel();
    interrupt();
    stopAudio();
    stopReplay();
    const n = serial.current;
    own.current = true;
    const live = () => serial.current === n;
    const update = (patch: Partial<typeof state>) => {
      if (live()) set((s) => ({ ...s, ...patch }));
    };
    try {
      while (pending.current.length && live()) {
        const { line: l, read, title, voice } = pending.current[0];
        update({ key: l.key, busy: true, status: title, tip: "", paused: false });
        if (read) {
          await assess(
            l,
            live,
            (status) => update({ status }),
            save,
            (tip) => update({ tip }),
          );
        } else {
          const clip = l.kind === "word" ? atlas.audio(entry, voice) : l.clip ? atlas.audio(entry, l.clip) : null;
          const result = await play(clip, l.text, voice, study.speed);
          if (!live()) return;
          if (result === "unsupported") throw Error("声音不可用，请重试");
          if (l.kind !== "definition") mark(l.key, { last: Date.now() });
        }
        if (!live()) return;
        pending.current.shift();
        if (pending.current.length) await new Promise((r) => setTimeout(r, study.gap));
      }
    } catch (err) {
      if (live()) {
        pending.current = [];
        update({ tip: (err as Error).message });
      }
    } finally {
      if (live()) {
        own.current = false;
        update({ busy: false, status: "" });
      }
    }
  }
  function start(rows: Line[], single?: "hear" | "read", voice = accent) {
    cancel();
    batch.current = single ? [] : rows;
    pending.current = rows.flatMap((line, i) => {
      const cues = single ? [single === "read" ? "read" : "play"] : actions(line, study.mode === "repeat" ? "repeat" : "listen");
      return cues.map((act, j) => ({
        line,
        voice,
        read: act === "read",
        title: single
          ? "播放中"
          : (line.kind === "definition"
              ? "英文释义"
              : line.kind === "phrase"
                ? "搭配"
                : line.kind === "example"
                  ? "例句"
                  : "单词") +
            " · " +
            (rows.length === 1 ? j + 1 + "/" + cues.length : i + 1 + "/" + rows.length),
      }));
    });
    void resume();
  }
  function listenBack() {
    if (!take) return;
    stop();
    interrupt();
    stopAudio();
    own.current = true;
    replay(take.pcm);
  }
  function tap(line: Line, voice = accent) {
    const i = batch.current.findIndex((l) => l.key === line.key);
    if (state.busy && i >= 0) {
      const all = batch.current;
      start(all.slice(i), undefined, voice);
      batch.current = all;
    } else start([line], "hear", voice);
  }
  return { ...state, take, stop, pause, start, resume, listenBack, tap, continuous: batch.current.length > 0 };
}
