import { store, useStore } from "../store/store";
import { defaults, type Plan } from "./plan";
import { X } from "lucide-react";

export function configure(patch: Partial<Plan>) {
  store.settings({ study: { ...store.get().settings.study, ...patch } });
}
export function Settings({ close }: { close: () => void }) {
  const { study: s, accent, spell } = useStore((x) => x.settings);
  function count(k: keyof Plan, title: string, min = 1, max = 10) {
    return (
      <label>
        {title}
        <select value={Number(s[k])} onChange={(ev) => configure({ [k]: Number(ev.target.value) })}>
          {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => (
            <option key={n} value={n}>
              {!n ? "关闭" : k === "limit" && n === 10 ? "全部" : n + (k === "limit" ? " 组" : " 遍")}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div className="wa-settings">
      <div className="wa-head">
        <h2>听读设置</h2>
        <button aria-label="关闭设置" onClick={close}>
          <X />
        </button>
      </div>
      <h3>示范与跟读</h3>
      <label>
        单词及合成语音
        <select value={accent} onChange={(e) => store.settings({ accent: e.target.value as "uk" | "us" })}>
          <option value="uk">英音</option>
          <option value="us">美音</option>
        </select>
      </label>
      {count("words", "单词播放")}
      {count("reads", "单词跟读")}
      {count("limit", "连播搭配数", 0, 10)}
      {count("phrases", "词组播放")}
      {count("echoes", "词组跟读", 0)}
      {count("examples", "日常例句播放", 0)}
      <p>单词后自动播放核心英文释义一遍。进阶例句可单独点读。例句按需跟读。录音仅用于本机当次练习，评分供参考。</p>
      <h3>随身听</h3>
      <label>
        中文释义播放
        <select value={s.meaning} onChange={(e) => configure({ meaning: e.target.value as Plan["meaning"] })}>
          <option value="none">仅英文</option>
          <option value="after">先英文，后中文</option>
          <option value="before">中文 → 等 3 秒 → 英文</option>
        </select>
      </label>
      <p>中文需要本机已安装离线中文语音。关闭词组或例句可缩短每轮时长。</p>
      <label>
        播放方式
        <select value={s.order} onChange={(e) => configure({ order: e.target.value as Plan["order"] })}>
          {Object.entries({ once: "顺序", shuffle: "随机", one: "单词循环", loop: "列表循环" }).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        播放速度
        <select value={s.speed} onChange={(e) => configure({ speed: +e.target.value })}>
          {[0.75, 0.9, 1, 1.1].map((n) => (
            <option key={n} value={n}>
              {n} ×
            </option>
          ))}
        </select>
      </label>
      <label>
        播放间隔
        <select value={s.gap} onChange={(e) => configure({ gap: +e.target.value })}>
          {[300, 500, 800, 1200, 2000].map((n) => (
            <option key={n} value={n}>
              {n / 1000} 秒
            </option>
          ))}
        </select>
      </label>
      <h3>每题提交之后</h3>
      {count("quizWords", "正确单词")}
      {count("quizPhrases", "第一个搭配", 0)}
      {count("quizExamples", "日常例句")}
      <label>
        播放后自动下一题
        <input type="checkbox" checked={s.autoNext} onChange={(e) => configure({ autoNext: e.target.checked })} />
      </label>
      <label>
        少量拼写题（熟悉词约 5%）
        <input type="checkbox" checked={spell} onChange={(e) => store.settings({ spell: e.target.checked })} />
      </label>
      <div className="wa-row">
        <button onClick={() => configure(defaults)}>恢复听读默认值</button>
        <button className="solid" onClick={close}>
          完成
        </button>
      </div>
    </div>
  );
}
