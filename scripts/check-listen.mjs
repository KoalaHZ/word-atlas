import { createServer } from "vite";
const server = process.env.WA_SERVER ? null : await createServer({ server: { host: "127.0.0.1", port: 5188, strictPort: true } });
await server?.listen();
// Run against a Vite server. Simulate the Capacitor bridge only; the scoring worker runs locally.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const base = process.env.WA_SERVER || "http://127.0.0.1:5188";
const pcm = (w) =>
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-i",
    "public/atlas/audio/us/" + w + ".mp3",
    "-f",
    "s16le",
    "-ac",
    "1",
    "-ar",
    "16000",
    "pipe:1",
  ]).toString("base64");
const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
p.setDefaultTimeout(14000);
p.on("pageerror", (e) => {
  errors.push(e.message);
  console.log(e.message);
});
const shot = (name) => process.env.SCREEN_DIR && p.screenshot({ path: process.env.SCREEN_DIR + "/" + name + ".png" });
const button = (name) => p.getByRole("button", { name, exact: true });
try {
  await p.addInitScript(
    ({ clip, other }) => {
      if (location.protocol === "about:") return;
      if (!localStorage.getItem("word-atlas:settings"))
        localStorage.setItem(
          "word-atlas:settings",
          JSON.stringify({ onboarded: true, splash: false, ambience: "off", sfx: false, study: { gap: 300 } }),
        );
      window.androidBridge = {};
      window.calls = [];
      window.plays = [];
      window.Capacitor = {
        PluginHeaders: ["AtlasStudy", "AtlasVoice"].map((name) => ({
          name,
          methods: "speak record permit queue stop cancel addListener removeListener"
            .split(" ")
            .map((name) => ({ name, rtype: "promise" })),
        })),
        nativePromise: async (_, method, opts) => {
          window.calls.push([method, opts]);
          if (method === "record") return { pcm: location.href.includes("id=ship") ? other : clip };
          return {};
        },
      };
      window.Audio = class {
        constructor(url) {
          this.url = url;
        }
        async play() {
          window.plays.push(this.url);
          setTimeout(() => this.onended?.(), 16);
        }
        pause() {
          this.onpause?.();
        }
      };
    },
    { clip: pcm("acquisition"), other: pcm("sheep") },
  );
  await p.goto(base);
  await p.click(".wa-launch");
  await p.waitForSelector(".wa-work");
  await p.waitForTimeout(550);
  await shot("wa-home");
  await p.selectOption("#wa-list", "business");
  await button("进入纯听").click();
  await button("开始纯听").click();
  await p.waitForFunction(() => window.calls.some((c) => c[0] === "queue"));
  const events = await p.evaluate(() => window.calls);
  assert(!events.some((c) => ["record", "permit"].includes(c[0])));
  const items = events.find((c) => c[0] === "queue")[1].items;
  assert.deepEqual(
    items.slice(0, 3).map((x) => x.text),
    ["acquisition", "proposed acquisition", "complete the acquisition"],
  );
  assert.deepEqual(
    items.slice(0, 4).map((x) => x.count),
    [3, 3, 3, 3],
  );
  assert.ok(items[3].file.includes("atlas/audio/ex/"));
  await button("跟读").click();
  await shot("wa-word");
  await button("开始跟读").click();
  await p.waitForFunction(() => window.calls.some((c) => c[0] === "record"));
  await p.waitForFunction(() => /分/.test(document.querySelector(".wa-dock strong")?.innerText || ""), undefined, { timeout: 45000 });
  console.log("worker", await p.innerText(".wa-dock"));
  await button("暂停").click();
  await button("搭配").click();
  await button("收藏词组").click();
  await button("下一条").click();
  assert.match(await p.innerText(".fo-page"), /complete the acquisition/);
  await button("例句").click();
  await button("下一条").click();
  assert.match(await p.innerText(".fo-page"), /雅思/);
  for (const [width, height] of [
    [320, 640],
    [360, 740],
    [412, 915],
  ]) {
    await p.setViewportSize({ width, height });
    assert.ok(
      await p.evaluate(
        () =>
          document.documentElement.scrollHeight <= innerHeight &&
          [".fo-page", ".fo-controls"].every((selector) => {
            const el = document.querySelector(selector);
            return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
          }) &&
          document.querySelector(".wa-transport").getBoundingClientRect().bottom <= innerHeight,
      ),
    );
  }
  await button("用法").click();
  await button("释义").click();
  await p.click('[aria-label="下一词"]');
  assert.equal(await p.innerText(".folio h2"), "liability");
  await button("纯听").click();
  await button("返回").click();
  await p.click(".wa-link");
  await p.fill(".wa-library input", "proposed acquisition");
  await p.waitForSelector(".wa-pair");
  await button("只看收藏").click();
  assert.equal(await p.locator(".wa-pair").count(), 1);
  await p.locator(".wa-pair button").first().click();
  await p.waitForSelector(".fo-phrase");
  assert.equal(await p.innerText(".fo-phrase"), "proposed acquisition");
  await p.goto(base + "/#/study?id=ship");
  await p.waitForSelector(".folio");
  await button("跟读评分").click();
  await p.waitForFunction(() => document.querySelector(".wa-dock")?.innerText.includes("混淆"), undefined, { timeout: 45000 });
  console.log(await p.innerText(".wa-dock"));
  await p.waitForTimeout(400);
  const record = await p.evaluate(() => JSON.parse(localStorage.getItem("word-atlas:v2:word-atlas-open")));
  assert.equal(Object.keys(record.cards).length, 0);
  assert.equal(record.oral.ship?.score, undefined);
  assert.ok(record.oral.acquisition.score >= 70);
  for (const width of [320, 390, 480]) {
    await p.setViewportSize({ width, height: 800 });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  for (const correct of [true, false]) {
    await p.waitForTimeout(550);
    await p.evaluate(() => {
      const key = "word-atlas:v2:word-atlas-open",
        d = JSON.parse(localStorage.getItem(key));
      d.session = {
        id: "smoke",
        started: Date.now(),
        steps: [
          { kind: "meaning", id: "acquisition", options: ["acquisition", "library", "ship", "sheep"] },
          { kind: "meaning", id: "library", options: ["library", "acquisition", "sheep", "ship"] },
        ],
        index: 0,
        graded: {},
        newIds: ["acquisition", "library"],
        reviewIds: [],
      };
      localStorage.setItem(key, JSON.stringify(d));
    });
    await p.goto(base + "/?quiz=" + correct + "#/learn");
    await p.waitForSelector(".option");
    assert.equal((await p.evaluate(() => window.plays)).length, 0);
    await p.click('[data-option="' + (correct ? "acquisition" : "library") + '"]');
    await p.waitForSelector(".study-feedback");
    await p.waitForTimeout(500);
    await shot("wa-quiz");
    await p.waitForSelector(".quiz .prompt-word h2:has-text('library')");
    const play = await p.evaluate(() => window.plays);
    assert.deepEqual(
      play.map((x) => x.split("/").slice(-2).join("/")),
      [...Array(3).fill("uk/acquisition.mp3"), ...Array(3).fill("ex/acquisition.mp3")],
    );
  }
  assert.deepEqual(errors, []);
  console.log("PASS listening queue, no mic, worker, contrast guard, bookmark, responsive layout and 3+3 after correct / incorrect");
} catch (e) {
  console.error((await p.innerText("body")).slice(-580));
  throw e;
} finally {
  await browser.close();
  await server?.close();
}
