import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { voiceKey } from "./voicekey";
export type Position = { id: string; event: string; pos: number; rep: number };
export const android = Capacitor.getPlatform() === "android";
export const native = registerPlugin<{
  permit(): Promise<void>;
  record(options: { words: number }): Promise<{ pcm: string }>;
  cancel(): Promise<void>;
  queue(options: Record<string, unknown>): Promise<void>;
  stop(): Promise<void>;
  addListener(name: "position", fn: (s: Position) => void): Promise<PluginListenerHandle>;
}>("AtlasStudy");
export const pairs = new Map<string, string>();
for (const pair of [
  "ship sheep",
  "live leave",
  "rice rise",
  "vest west",
  "fan van",
  "light right",
  "cap cup",
  "bad bed",
  "fill feel",
  "pull pool",
  "price prize",
  "sit seat",
  "think sink",
  "lose loose",
  "law low",
  "bit beat",
  "thin thing",
  "vote boat",
  "cheap chip",
  "full fool",
  "debt dead",
  "heart hard",
]) {
  const [a, b] = pair.split(" ");
  pairs.set(a, b);
  pairs.set(b, a);
}
export type Result =
  | { status: "ready"; accuracy: number; words: { text: string; stress: boolean; omitted: boolean; review: boolean; weak?: string }[] }
  | { status: "contrast"; alt: string }
  | { status: "unsupported" | "error" | "retry" };
let worker: Worker | undefined, terminate: (() => void) | undefined, release: number | undefined;
export function stopCheck() {
  terminate?.();
  if (android) void native.cancel().catch(() => {});
}
export function dispose() {
  stopCheck();
  worker?.terminate();
  worker = undefined;
}
export function warm() {
  if (worker || !android) return;
  try {
    worker = new Worker(new URL("pronunciation-worker.js", document.baseURI), { type: "module" });
    worker.postMessage({ warm: true });
  } catch {
    worker = undefined;
  }
}
export function score(text: string, pcm: string) {
  return new Promise<Result>((resolve) => {
    terminate?.();
    clearTimeout(release);
    worker ??= new Worker(new URL("pronunciation-worker.js", document.baseURI), { type: "module" });
    const done = (result: Result) => {
      clearTimeout(timeout);
      terminate = undefined;
      if (result.status === "error") {
        worker?.terminate();
        worker = undefined;
      } else
        release = window.setTimeout(() => {
          worker?.terminate();
          worker = undefined;
        }, 60000);
      resolve(result);
    };
    terminate = () => done({ status: "error" });
    const timeout = setTimeout(terminate, 25000);
    worker.onmessage = (e) => done(e.data);
    worker.onerror = terminate;
    worker.onmessageerror = terminate;
    const alt = pairs.get(text);
    worker.postMessage({ text, bucket: voiceKey(text).slice(0, 2), pcm, alt, otherBucket: alt ? voiceKey(alt).slice(0, 2) : "" });
  });
}
// Keep just the most recent take in memory. No persisted or transmitted PCM.
let ctx: AudioContext | undefined;
export function replay(pcm: string) {
  stopReplay();
  const data = atob(pcm);
  const buf = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) buf[i] = data.charCodeAt(i);
  const samples = new Int16Array(buf.buffer);
  ctx = new AudioContext();
  const audio = ctx.createBuffer(1, samples.length, 16000);
  audio.copyToChannel(
    Float32Array.from(samples, (n) => n / 32768),
    0,
  );
  const source = ctx.createBufferSource();
  source.buffer = audio;
  source.connect(ctx.destination);
  source.start();
}
export function stopReplay() {
  if (ctx) void ctx.close();
  ctx = undefined;
}
