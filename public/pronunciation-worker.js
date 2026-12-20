// Module worker. Only same-origin, packaged assets. Recording samples stay in memory.
let engine;
async function file(name) {
  const response = await fetch("./pronunciation/" + name, { credentials: "omit", mode: "same-origin" });
  if (!response.ok) throw Error("missing local asset");
  return response;
}

async function loadEngine() {
  const [{ createScorer }, model, bundle] = await Promise.all([
    import("./pronunciation/index.js"),
    file("model.onnx").then((r) => r.arrayBuffer()),
    file("en.bin").then((r) => r.arrayBuffer()),
  ]);
  return createScorer({
    lang: "en",
    threads: 1,
    model,
    bundle,
    locateFile: (name) => new URL("./pronunciation/" + name, self.location.href).href,
  });
}

self.onmessage = async ({ data: { text, bucket, pcm, alt, otherBucket, warm } }) => {
  try {
    if (warm) {
      engine ??= loadEngine();
      engine.catch(() => {
        engine = null;
      });
      return;
    }
    if (!/^[0-9a-f]{2}$/.test(bucket)) throw Error("bad bucket");
    const targets = await (await file("targets/" + bucket + ".json")).json();
    if (!Object.hasOwn(targets, text)) return self.postMessage({ status: "unsupported" });
    const binary = atob(pcm);
    if (binary.length < 6400 || binary.length > 21 * 32000 || binary.length % 2) return self.postMessage({ status: "retry" });
    const samples = new Float32Array(binary.length / 2);
    let energy = 0;
    for (let i = 0; i < samples.length; i++) {
      const n = binary.charCodeAt(2 * i) | (binary.charCodeAt(2 * i + 1) << 8);
      samples[i] = ((n << 16) >> 16) / 32768;
      energy += samples[i] ** 2;
    }
    if (energy / samples.length < 1e-7) return self.postMessage({ status: "retry" });
    engine = await (engine ?? loadEngine());
    const result = engine.score(samples, targets[text]);
    if (!result.scores || !result.words?.length || result.completeness < 0.5) return self.postMessage({ status: "retry" });
    const { accuracy, fluency, prosodic } = result.scores;
    if (![accuracy, fluency, prosodic].every((x) => Number.isFinite(x) && x >= 0 && x <= 1)) throw Error("invalid scores");
    // Forced alignment alone can give a strong score to the other member of a minimal pair.
    if (alt && /^[0-9a-f]{2}$/.test(otherBucket)) {
      const other = (await (await file("targets/" + otherBucket + ".json")).json())[alt];
      if (other) {
        const b = engine.score(samples, other);
        if (b.scores && b.scores.accuracy >= accuracy - 0.04 && b.words?.[0]?.prob > 0.35) return self.postMessage({ status: "contrast", alt });
      }
    }
    const words = result.words.map(({ text, start, end, prob, omitted, phones, stress_prob }) => ({
      text,
      start,
      end,
      weak: phones.filter((p) => p.prob < 0.47).sort((a, b) => a.prob - b.prob)[0]?.ipa,
      omitted: !!omitted,
      review: !!omitted || prob < 0.5,
      stress: stress_prob != null && stress_prob < 0.5,
      ipa: phones.map((p) => p.ipa).join(""),
    }));
    self.postMessage({ status: "ready", accuracy, fluency, prosodic, words });
  } catch {
    self.postMessage({ status: "error" });
  }
};
