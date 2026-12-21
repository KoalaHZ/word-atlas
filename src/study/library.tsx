import { useEffect, useState } from "react";
import { Bookmark, Play } from "lucide-react";
import { useAtlas } from "../atlas/context";
import { store, useStore } from "../store/store";
import { phrases, type Item } from "./lists";
import { keyFor, type Mark } from "./plan";
export function mark(key: string, patch: Mark) {
  store.progress((p) => ({ ...p, oral: { ...p.oral, [key]: { ...p.oral?.[key], ...patch } } }));
}
export function Star({ name, example = false }: { name: string; example?: boolean }) {
  const saved = useStore((s) => s.progress.oral?.[name]?.saved);
  return (
    <button
      className="fo-star"
      aria-label={(saved ? "取消收藏" : "收藏") + (example ? "例句" : "词组")}
      aria-pressed={!!saved}
      onClick={() => {
        mark(name, { saved: !saved });
        navigator.vibrate?.(12);
      }}
    >
      {saved ? <Bookmark size={18} fill="currentColor" /> : <Bookmark size={19} />}
    </button>
  );
}
export function Library({ choose }: { choose: (a: Item[]) => void }) {
  const atlas = useAtlas();
  const [query, search] = useState(""),
    [only, toggle] = useState(false);
  const [items, set] = useState<ReturnType<typeof phrases>>([]);
  const [limit, show] = useState(30);
  const [error, fail] = useState(false);
  const book = useStore((s) => s.progress.oral);
  useEffect(() => {
    let live = true;
    (async () => {
      const list: ReturnType<typeof phrases> = [];
      for (let i = 0; i < atlas.words.length && live; i += 400) {
        const chunk = await Promise.all(atlas.words.slice(i, i + 400).map((w) => atlas.entry(w.id)));
        list.push(...chunk.flatMap(phrases));
      }
      if (live) set(list);
    })().catch(() => fail(true));
    return () => {
      live = false;
    };
  }, [atlas]);
  const term = query.trim().toLowerCase();
  const list = items.filter(
    (t) =>
      (!only || book?.[keyFor(t.id, t.en)]?.saved) &&
      (!term || t.id === term || t.en.toLowerCase().includes(term) || t.zh.includes(term)),
  );
  return (
    <div className="wa-library">
      <input
        placeholder="搜单词、词组或中文"
        type="search"
        value={query}
        onChange={(e) => {
          show(30);
          search(e.target.value);
        }}
      />
      <div className="wa-row">
        <button aria-pressed={only} onClick={() => toggle(!only)}>
          只看收藏
        </button>
        <button
          className="solid"
          disabled={!list.length}
          onClick={() => choose(list.slice(0, 100).map((t) => ({ id: t.id, line: t.en })))}
        >
          连练前 {Math.min(list.length, 100)} 组
        </button>
      </div>
      <p>{error ? "词组加载失败，请重试" : items.length ? list.length.toLocaleString() + " 条搭配" : "正在整理词组…"}</p>
      {list.slice(0, limit).map((t, i) => {
        const name = keyFor(t.id, t.en);
        return (
          <div className="wa-pair" key={name + i}>
            <button onClick={() => choose([{ id: t.id, line: t.en }])}>
              <Play size={16} />
              <span>
                {t.en}
                <small>
                  {t.zh} {book?.[name]?.score != null ? " · " + book[name].score + " 分" : ""}
                </small>
              </span>
            </button>
            <Star name={name} />
          </div>
        );
      })}
      {list.length > limit && <button onClick={() => show(limit + 50)}>加载更多</button>}
    </div>
  );
}
