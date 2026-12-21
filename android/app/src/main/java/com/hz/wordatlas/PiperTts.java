package com.hz.wordatlas;

import android.content.Context;
import android.content.res.AssetManager;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import com.k2fsa.sherpa.onnx.GeneratedAudio;
import com.k2fsa.sherpa.onnx.OfflineTts;
import com.k2fsa.sherpa.onnx.OfflineTtsConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import android.util.LruCache;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Offline read-aloud bundled in the APK (sherpa-onnx with Piper voices: en_US lessac,
 * en_GB alba), used for every text that has no recording (IELTS examples, collocations),
 * because Android's WebView has no speechSynthesis. Models are in assets/models (fetched at
 * build time by scripts/fetch-voices.sh); espeak-ng-data is copied to app storage on first use.
 */
public class PiperTts {
    private static PiperTts shared;
    static synchronized PiperTts get(Context ctx){
        if(shared==null)shared=new PiperTts(ctx.getApplicationContext());
        return shared;
    }

    private static final String MODELS = "models";
    private static final String ESPEAK_VERSION = "espeak-1";

    private final Context ctx;
    private final AssetManager assets;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ExecutorService player = Executors.newSingleThreadExecutor();
    private final Map<String, OfflineTts> voices = new HashMap<>();
    // Bound PCM by bytes even when the learner plays many long example sentences.
    private final LruCache<String, GeneratedAudio> cache = new LruCache<String, GeneratedAudio>(8 * 1024 * 1024) {
        @Override
        protected int sizeOf(String key, GeneratedAudio value) {
            return value.getSamples().length * Float.BYTES;
        }
    };
    // The player thread owns every AudioTrack call, including stop and release.
    // Other threads only invalidate the current request.
    private final AtomicInteger generation = new AtomicInteger();

    public PiperTts(Context ctx) {
        this.ctx = ctx.getApplicationContext();
        this.assets = this.ctx.getAssets();
    }

    public boolean available() {
        try {
            String[] us = assets.list(MODELS + "/tts-us");
            return us != null && us.length > 0;
        } catch (Exception e) {
            return false;
        }
    }

    /** Preload only the default voice. Load the other accent on demand. */
    public void warmUp() {
        worker.execute(() -> {
            try {
                voice("uk");
            } catch (Throwable ignored) {}
        });
    }

    private String espeakDir() throws Exception {
        File dir = new File(ctx.getFilesDir(), "espeak-ng-data");
        File marker = new File(ctx.getFilesDir(), ESPEAK_VERSION);
        if (!marker.exists()) {
            copyAssetDir(MODELS + "/espeak-ng-data", dir);
            if (!marker.createNewFile() && !marker.exists()) throw new IllegalStateException("cannot write marker");
        }
        return dir.getAbsolutePath();
    }

    private void copyAssetDir(String from, File to) throws Exception {
        String[] children = assets.list(from);
        if (children == null || children.length == 0) {
            File parent = to.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IllegalStateException("mkdir " + parent);
            try (InputStream in = assets.open(from); OutputStream out = new FileOutputStream(to)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            return;
        }
        if (!to.exists() && !to.mkdirs()) throw new IllegalStateException("mkdir " + to);
        for (String c : children) copyAssetDir(from + "/" + c, new File(to, c));
    }

    private synchronized OfflineTts voice(String accent) throws Exception {
        String key = "us".equals(accent) ? "tts-us" : "tts-gb";
        OfflineTts tts = voices.get(key);
        if (tts != null) return tts;
        String dir = MODELS + "/" + key;
        String onnx = null;
        String[] files = assets.list(dir);
        if (files != null) for (String f : files) if (f.endsWith(".onnx")) onnx = dir + "/" + f;
        if (onnx == null) throw new IllegalStateException("no voice model in " + dir);
        OfflineTtsVitsModelConfig vits = new OfflineTtsVitsModelConfig();
        vits.setModel(onnx);
        vits.setTokens(dir + "/tokens.txt");
        vits.setDataDir(espeakDir());
        OfflineTtsModelConfig model = new OfflineTtsModelConfig();
        model.setVits(vits);
        // Keep model work on the synthesis worker, including cold initialization.
        model.setNumThreads(1);
        model.setDebug(false);
        OfflineTtsConfig config = new OfflineTtsConfig();
        config.setModel(model);
        config.setMaxNumSentences(2);
        tts = new OfflineTts(assets, config);
        voices.put(key, tts);
        return tts;
    }

    public interface Done {
        void finished(boolean ok);
    }

    /** Speak text in the given accent ("us" or "uk"); a newer call cancels an older one. */
    public void speak(String text, float rate, String accent, Done done) {
        final int mine = generation.incrementAndGet();
        worker.execute(() -> {
            try {
                if (mine != generation.get()) {
                    done.finished(true);
                    return;
                }
                String key = accent + "|" + rate + "|" + text;
                GeneratedAudio a = cache.get(key);
                if (a == null) {
                    float speed = Math.max(0.5f, Math.min(1.6f, rate));
                    a = voice(accent).generate(text, 0, speed);
                    cache.put(key, a);
                }
                if (mine != generation.get()) {
                    done.finished(true);
                    return;
                }
                play(a.getSamples(), a.getSampleRate(), mine, done);
            } catch (Throwable t) {
                done.finished(mine != generation.get());
            }
        });
    }

    private void play(float[] samples, int rate, int mine, Done done) {
        player.execute(() -> {
            if (mine != generation.get()) {
                done.finished(true);
                return;
            }
            AudioTrack t = null;
            boolean completed = false;
            try {
                t = new AudioTrack.Builder()
                    .setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    .setAudioFormat(
                        new AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                            .setSampleRate(rate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .setBufferSizeInBytes(Math.max(4, samples.length * 4))
                    .build();
                if (t.write(samples, 0, samples.length, AudioTrack.WRITE_BLOCKING) != samples.length)
                    throw new IllegalStateException("Short PCM write");
                if (mine == generation.get()) {
                    t.play();
                    long deadline = android.os.SystemClock.elapsedRealtime() + (long) (samples.length * 1000.0 / rate) + 1500;
                    while (mine == generation.get() && android.os.SystemClock.elapsedRealtime() < deadline) {
                        if (t.getPlaybackHeadPosition() >= samples.length) {
                            completed = true;
                            break;
                        }
                        Thread.sleep(15);
                    }
                }
            } catch (Exception e) {
                android.util.Log.w("AtlasAudio", "Offline playback interrupted", e);
            } finally {
                if (t != null) {
                    try {
                        t.stop();
                    } catch (IllegalStateException ignored) {}
                    t.release();
                }
            }
            // Do not signal completion until native playback resources are closed.
            done.finished(completed || mine != generation.get());
        });
    }

    public void stop() {
        generation.incrementAndGet();
    }
}
