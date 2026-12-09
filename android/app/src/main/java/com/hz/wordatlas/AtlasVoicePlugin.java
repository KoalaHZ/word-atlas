package com.hz.wordatlas;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Reads text aloud for the web app inside the Android shell, where the browser's
 * speechSynthesis does not exist. Uses the voices bundled in the APK (offline); the phone's
 * own text-to-speech is only a fallback. speak() resolves when playback ends.
 */
@CapacitorPlugin(name = "AtlasVoice")
public class AtlasVoicePlugin extends Plugin {

    private PiperTts piper;
    private TextToSpeech tts;
    private boolean ttsReady;
    private final Map<String, PluginCall> deviceCalls = new HashMap<>();
    private int utterance;

    @Override
    public void load() {
        piper = new PiperTts(getContext());
        if (piper.available()) piper.warmUp();
        else piper = null;
        tts = new TextToSpeech(getContext(), status -> {
            ttsReady = status == TextToSpeech.SUCCESS;
            if (ttsReady) tts.setOnUtteranceProgressListener(new Progress());
        });
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String accent = "us".equals(call.getString("accent", "uk")) ? "us" : "uk";
        Double r = call.getDouble("rate", 1.0);
        float rate = r == null ? 1f : r.floatValue();
        if (piper != null) {
            if (tts != null) tts.stop();
            piper.speak(text, rate, accent, ok -> {
                if (ok) resolve(call, "builtin");
                else speakWithDevice(call, text, rate, accent);
            });
            return;
        }
        speakWithDevice(call, text, rate, accent);
    }

    private void speakWithDevice(PluginCall call, String text, float rate, String accent) {
        if (!ttsReady || tts == null) {
            call.reject("No voice available", "NO_VOICE");
            return;
        }
        Locale first = "us".equals(accent) ? Locale.US : Locale.UK;
        Locale second = "us".equals(accent) ? Locale.UK : Locale.US;
        for (Locale l : new Locale[] { first, second, Locale.ENGLISH }) {
            if (tts.isLanguageAvailable(l) >= TextToSpeech.LANG_AVAILABLE) {
                tts.setLanguage(l);
                tts.setSpeechRate(rate);
                String id = "a" + (++utterance);
                deviceCalls.put(id, call);
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
                return;
            }
        }
        call.reject("No English voice on this phone", "NO_VOICE");
    }

    private void resolve(PluginCall call, String engine) {
        JSObject o = new JSObject();
        o.put("engine", engine);
        call.resolve(o);
    }

    private class Progress extends UtteranceProgressListener {

        @Override
        public void onStart(String id) {}

        @Override
        public void onDone(String id) {
            PluginCall c = deviceCalls.remove(id);
            if (c != null) resolve(c, "device");
        }

        @Override
        public void onStop(String id, boolean interrupted) {
            onDone(id);
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onError(String id) {
            onDone(id);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (piper != null) piper.stop();
        if (tts != null) tts.stop();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (piper != null) piper.stop();
        if (tts != null) tts.shutdown();
    }
}
