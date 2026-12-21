import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Bookmark, Volume2 } from "lucide-react";
import { useAtlas, useEntry } from "../atlas/context";
import { normalize, splitHighlight } from "../lib/text";
import { lookupForm } from "../lib/lookup";
import { glossary } from "../lib/glossary";
import { play, stopAudio } from "../lib/audio";
import { toggleBookmark, useStore } from "../store/store";
import type { Accent, Atlas, WordRef } from "../atlas/types";
import { Sheet } from "./Sheet";

export function Words({ text, head }: { text: string; head?: string }) {
  const parts = head && splitHighlight(text, head);
  const tokens = (s: string) =>
    s.split(/([a-zA-ZÀ-ÿ]+(?:[’'][a-zA-Z]+)*)/g).map((t, i) =>
      i % 2 ? (
        <span key={i} data-term={t}>
          {t}
        </span>
      ) : (
        t
      ),
    );
  return parts ? (
    <>
      {tokens(parts[0])}
      <mark>{tokens(parts[1])}</mark>
      {tokens(parts[2])}
    </>
  ) : (
    <>{tokens(text)}</>
  );
}

// Keep native pan-y until the hold threshold. Only a committed hold owns horizontal selection.
export function useLookup(pane: RefObject<HTMLDivElement | null>, hold: () => void, release: () => void) {
  const [term, setTerm] = useState("");
  const callbacks = useRef({ hold, release });
  callbacks.current = { hold, release };
  const consumed = useRef(false);
  useEffect(() => {
    const root = pane.current;
    if (!root) return;
    let active: HTMLElement | null = null,
      owner = -1,
      x = 0,
      y = 0,
      timer = 0,
      locked = false;
    function pick(t: Element | null) {
      const token = t?.closest<HTMLElement>("[data-term]");
      if (!token || !root?.contains(token)) return;
      active?.classList.remove("fo-picked");
      active = token;
      if (locked) active.classList.add("fo-picked");
    }
    function finish(open = false) {
      window.clearTimeout(timer);
      const value = active?.dataset.term;
      active?.classList.remove("fo-picked");
      active = null;
      owner = -1;
      if (locked) {
        locked = false;
        if (open && value) setTerm(value);
        else callbacks.current.release();
      }
    }
    function down(e: PointerEvent) {
      if (!e.isPrimary) {
        consumed.current = true;
        finish();
        return;
      }
      consumed.current = false;
      if (e.button !== 0) return;
      pick(e.target as Element);
      if (!active) return;
      owner = e.pointerId;
      x = e.clientX;
      y = e.clientY;
      timer = window.setTimeout(() => {
        if (!active || !active.isConnected) return;
        locked = true;
        consumed.current = true;
        active.classList.add("fo-picked");
        callbacks.current.hold();
        navigator.vibrate?.(14);
      }, 400);
    }
    function move(e: PointerEvent) {
      if (owner !== e.pointerId) return;
      if (locked) pick(document.elementFromPoint(e.clientX, e.clientY));
      else if (Math.hypot(e.clientX - x, e.clientY - y) > 10) {
        consumed.current = true;
        finish();
      }
    }
    function up(e: PointerEvent) {
      if (owner !== e.pointerId) return;
      move(e);
      finish(true);
    }
    function cancel() {
      if (active) {
        consumed.current = true;
        finish();
      }
    }
    function scroll() {
      if (!locked) cancel();
    }
    function touch(e: TouchEvent) {
      if (locked && e.cancelable) e.preventDefault();
    }
    // Android retargets a synthetic mouse click to the just-opened backdrop.
    function touchEnd(e: TouchEvent) {
      if (consumed.current && e.cancelable) e.preventDefault();
    }
    function suppress(e: MouseEvent) {
      if (consumed.current && e.detail > 0) {
        e.stopPropagation();
        e.preventDefault();
      }
    }
    function menu(e: MouseEvent) {
      if ((e.target as Element).closest("[data-term],.fo-line,.fo-definition")) e.preventDefault();
    }
    root.addEventListener("pointerdown", down);
    root.addEventListener("touchmove", touch, { passive: false });
    root.addEventListener("touchend", touchEnd, { passive: false });
    root.addEventListener("scroll", scroll);
    root.addEventListener("click", suppress, true);
    root.addEventListener("contextmenu", menu);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    return () => {
      window.clearTimeout(timer);
      if (consumed.current) stopAudio();
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("touchmove", touch);
      root.removeEventListener("touchend", touchEnd);
      root.removeEventListener("scroll", scroll);
      root.removeEventListener("click", suppress, true);
      root.removeEventListener("contextmenu", menu);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
    };
  }, [pane]);
  function close() {
    stopAudio();
    setTerm("");
    callbacks.current.release();
  }
  return { term, close };
}

const indices = new WeakMap<Atlas, Map<string, WordRef>>();
function indexFor(atlas: Atlas) {
  let index = indices.get(atlas);
  if (!index) {
    index = new Map(atlas.words.map((ref) => [normalize(ref.word), ref]));
    indices.set(atlas, index);
  }
  return index;
}

export function Dictionary({ term, accent, close }: { term: string; accent: Accent; close: () => void }) {
  const atlas = useAtlas();
  const raw = normalize(term);
  const match = (w: string) => indexFor(atlas).get(w);
  const form = lookupForm(raw, (w) => !!match(w) || glossary.has(w));
  const ref = form ? match(form) : undefined;
  const gloss = form && glossary.get(form);
  const { entry, error } = useEntry(ref?.id);
  const saved = useStore((s) => !!ref && s.progress.bookmarks.includes(ref.id));
  const [more, expand] = useState(false);
  const [failed, fail] = useState(false);
  const word = ref?.word || form || term;
  const different = form && form !== raw;
  const ipa = entry?.[accent] || ref?.ipa || (gloss ? gloss.ipa : "");
  function say(original: boolean) {
    const surface = original && different;
    void play(ref && !surface ? atlas.audio(ref, accent) : null, surface ? term : word, accent).then((result) =>
      fail(result === "unsupported"),
    );
  }
  useEffect(() => {
    const id = window.setTimeout(() => say(true), 0);
    return () => clearTimeout(id);
  }, [term]);
  return createPortal(
    <Sheet open label="离线查词" className="fo-dict" onClose={close}>
      {different && (
        <button className="fo-form" onClick={() => say(true)}>
          {term} <Volume2 size={16} /> → 原形
        </button>
      )}
      <div className="fo-dict-head">
        <h2 lang="en">{word}</h2>
        <button className="icon-btn" aria-label="朗读词条" onClick={() => say(false)}>
          <Volume2 size={22} />
        </button>
        {ref && (
          <button
            className="icon-btn"
            aria-pressed={saved}
            aria-label={saved ? "取消收藏查词" : "收藏查词"}
            onClick={() => toggleBookmark(ref.id)}
          >
            <Bookmark fill={saved ? "currentColor" : "none"} size={20} />
          </button>
        )}
      </div>
      {ipa && (
        <div className="ipa">
          {ref && accent === "us" ? "美" : "英"}　{ipa}
        </div>
      )}
      {failed && <p>发音暂不可用</p>}
      {entry ? (
        entry.senses.map((s, i) => (
          <div className="fo-gloss" key={i}>
            <i>{s.pos}</i> {s.zh}
            {more && <p lang="en">{s.en}</p>}
          </div>
        ))
      ) : (
        <p>{ref ? error || ref.zh : gloss ? gloss.zh : "离线词库暂未收录这个词"}</p>
      )}
      {entry && (
        <button className="fo-more" onClick={() => expand(!more)}>
          {more ? "收起" : "查看英文释义和例句"}
        </button>
      )}
      {more && entry?.ex[0] && (
        <div className="fo-dict-ex">
          <button onClick={() => void play(atlas.audio(entry, "ex"), entry.ex[0].en, accent)}>
            <Volume2 size={17} /> {entry.ex[0].en}
          </button>
          <p>{entry.ex[0].zh}</p>
        </div>
      )}
    </Sheet>,
    document.body,
  );
}
