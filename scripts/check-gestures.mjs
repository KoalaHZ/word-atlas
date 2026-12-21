import { preview } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const server = await preview({ preview: { host: "127.0.0.1", port: 5295, strictPort: true } });
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const p = await browser.newPage({
  isMobile: true,
  hasTouch: true,
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});
p.setDefaultTimeout(9000);
const base = "http://127.0.0.1:5295/";
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const cdp = await p.context().newCDPSession(p);
const touch = (type, pt) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pt ? [pt] : [] });
const center = async (sel) => {
  const el = p.locator(sel).first();
  await el.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
  await p.waitForTimeout(320);
  const b = await el.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const hold = async (sel, drag) => {
  const pt = await center(sel);
  await touch("touchStart", pt);
  await p.waitForTimeout(490);
  assert.equal(await p.locator(".fo-picked").count(), 1);
  if (drag) {
    const b = await p.locator(drag).first().boundingBox();
    await touch("touchMove", { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  }
  await touch("touchEnd");
  await p.waitForSelector(".fo-dict");
  await p.waitForTimeout(330);
};
const closer = async () => {
  await p.tap(".fo-dict .sheet-close");
  await p.waitForSelector(".fo-dict", { state: "detached" });
};
const calls = () => p.evaluate(() => window.audio);
const queues = () => p.evaluate(() => window.queues);
try {
  await p.addInitScript(() => {
    localStorage.setItem(
      "word-atlas:settings",
      JSON.stringify({
        onboarded: true,
        splash: false,
        autoplay: false,
        theme: "dark",
        ambience: "off",
        sfx: false,
        study: { gap: 300 },
      }),
    );
    window.audio = [];
    window.queues = [];
    window.androidBridge = {};
    window.Capacitor = {
      PluginHeaders: ["AtlasStudy", "AtlasVoice"].map((name) => ({
        name,
        methods: ["speak", "queue", "stop", "cancel", "addListener", "removeListener"].map((name) => ({
          name,
          rtype: name === "addListener" ? "callback" : "promise",
        })),
      })),
      nativeCallback: (_, method, opts, f) => {
        window.notify = f;
        return "listener1";
      },
      nativePromise: async (_, method, opts) => {
        if (method === "speak") window.audio.push(opts.text);
        if (method === "queue") window.queues.push(opts);
        return {};
      },
    };
    window.Audio = class {
      constructor(url) {
        this.url = url;
      }
      async play() {
        window.audio.push(this.url);
        setTimeout(() => this.onended?.(), 32);
      }
      pause() {
        this.onpause?.();
      }
    };
  });
  await p.goto(base + "#/study?id=amaze");
  await p.tap(".fo-definition [data-term=surprise]");
  assert.deepEqual(await calls(), ["to surprise someone very much"]);
  const pt = await center(".fo-phrase [data-term=cease]");
  await touch("touchStart", pt);
  await touch("touchMove", { x: pt.x, y: pt.y - 60 });
  await p.waitForTimeout(440);
  await touch("touchEnd");
  await p.waitForTimeout(250);
  assert.equal(await p.locator(".fo-dict").count(), 0);
  assert.equal((await calls()).length, 1);
  await hold(".fo-example [data-term=researchers]");
  assert.equal(await p.innerText(".fo-dict h2"), "researcher");
  assert.match(await p.innerText(".fo-dict"), /研究人员/);
  assert.deepEqual(await calls(), ["to surprise someone very much", "researchers"]);
  if (process.env.SCREEN_DIR) await p.screenshot({ path: process.env.SCREEN_DIR + "/lookup4.png" });
  await closer();
  assert.equal((await queues()).length, 0);
  await hold(".fo-example [data-term=researchers]", ".fo-example [data-term=offer]");
  assert.equal(await p.innerText(".fo-dict h2"), "offer");
  await closer();
  assert.equal((await calls()).length, 3);
  await p.tap(".wa-transport .solid");
  await p.waitForFunction(() => window.queues.length === 1);
  await p.evaluate(() => window.notify({ event: "playing", id: window.queues[0].id, pos: 3, rep: 1 }));
  await p.waitForTimeout(550);
  await hold(".fo-phrase [data-term=audience]");
  assert.equal((await queues()).length, 1);
  await closer();
  await p.waitForFunction(() => window.queues.length === 2);
  const queue = (await queues())[1];
  assert.equal(queue.start, 3);
  assert.equal(queue.rep, 1);
  assert.deepEqual(
    queue.items.map((l) => l.count),
    [3, 1, 2, 2, 2, 2],
  );
  assert.equal(queue.items.at(-1).text, await p.innerText(".fo-example"));
  await p.tap(".fo-phrase [data-term=cease]");
  await p.waitForFunction(() => window.queues.length === 3);
  assert.equal((await queues())[2].start, 2);
  await p.tap(".wa-transport .solid");
  await p.goto(base + "?lesson");
  await p.tap(".journey .btn");
  await p.waitForSelector(".fo-intro");
  const first = await p.innerText(".fo-hero h2");
  await p.tap(".fo-next");
  await p.waitForTimeout(350);
  const second = await p.innerText(".fo-hero h2");
  assert.notEqual(first, second);
  const pos = await p.innerText(".learn-count");
  await p.tap(".fo-prev");
  await p.waitForTimeout(350);
  assert.equal(await p.innerText(".fo-hero h2"), first);
  await p.tap(".fo-next");
  await p.waitForTimeout(350);
  assert.equal(await p.innerText(".fo-hero h2"), second);
  assert.equal(await p.innerText(".learn-count"), pos);
  await p.goto(base + "?defs#/atlas?w=charge");
  await p.waitForSelector(".fo-secondary");
  assert.equal(await p.locator(".fo-definition").count(), 3);
  await p.locator(".fo-secondary .fo-definition").first().tap();
  assert.deepEqual(await calls(), [await p.locator(".fo-secondary .fo-definition").first().innerText()]);
  await p.tap(".wa-transport .solid");
  await p.waitForFunction(() => window.audio.length >= 5);
  await hold(".fo-definition [data-term=someone]");
  const n = (await calls()).length;
  await p.waitForTimeout(700);
  assert.equal((await calls()).length, n);
  await closer();
  await p.waitForFunction((n) => window.audio.length > n, n);
  await p.tap(".wa-transport .solid");
  await hold(".fo-definition [data-term=someone]");
  const paused = (await calls()).length;
  await closer();
  await p.waitForTimeout(850);
  assert.equal((await calls()).length, paused);
  assert.deepEqual(errors, []);
  console.log("PASS tap, pan, hold, drag selection, native & card pause/resume, seek, history and secondary senses");
} catch (e) {
  console.error(errors, await calls(), (await p.innerText("body")).slice(-750));
  throw e;
} finally {
  await browser.close();
  await server.close();
}
