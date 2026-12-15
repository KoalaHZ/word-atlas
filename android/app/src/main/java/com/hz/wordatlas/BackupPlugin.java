package com.hz.wordatlas;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;
import org.json.*;

@CapacitorPlugin(name = "LocalBackup")
public class BackupPlugin extends Plugin {
    private static final int LIMIT = 12 * 1024 * 1024;
    private boolean busy;

    private synchronized void pick(PluginCall call, boolean save) {
        if (busy) { call.reject("已有文件操作，请稍候"); return; }
        busy = true;
        Intent intent = new Intent(save ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(save ? MIME : "*/*");
        if (save) intent.putExtra(Intent.EXTRA_TITLE, PREFIX + "-" + System.currentTimeMillis() + EXT);
        try { startActivityForResult(call, intent, save ? "created" : "opened"); }
        catch (Exception ex) { busy = false; call.reject("无法打开系统文件选择器"); }
    }
    @PluginMethod public void save(PluginCall call) { pick(call, true); }
    @PluginMethod public void open(PluginCall call) { pick(call, false); }
    @ActivityCallback private void created(PluginCall c, ActivityResult r) { result(c, r, true); }
    @ActivityCallback private void opened(PluginCall c, ActivityResult r) { result(c, r, false); }

    private void result(PluginCall call, ActivityResult result, boolean save) {
        if (call == null) { synchronized (this) { busy = false; } return; }
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null || !"content".equals(uri.getScheme())) {
            synchronized (this) { busy = false; }
            call.reject("已取消文件操作"); return;
        }
        new Thread(() -> {
            try {
                JSObject response = new JSObject();
                if (save) {
                    String raw = call.getString("text");
                    if (raw == null || raw.getBytes(StandardCharsets.UTF_8).length > LIMIT)
                        throw new IOException("备份内容为空或过大");
                    try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                        if (out == null) throw new IOException();
                        write(out, raw);
                    }
                } else {
                    try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
                        if (in == null) throw new IOException();
                        response.put("text", read(in));
                    }
                }
                call.resolve(response);
            } catch (Exception e) {
                call.reject(save ? "未成功导出，请检查空间及原始文件" : "备份不完整、过大或无法读取，未恢复");
            } finally { synchronized (this) { busy = false; } }
        }, "local-backup").start();
    }

    private static byte[] bounded(InputStream in, int max) throws IOException {
        ByteArrayOutputStream dst = new ByteArrayOutputStream();
        byte[] block = new byte[16384];
        int n;
        while ((n = in.read(block)) != -1) {
            if (n > max - dst.size()) throw new IOException("too large");
            dst.write(block, 0, n);
        }
        return dst.toByteArray();
    }
    private static final String PREFIX = "Word-Atlas", MIME = "application/json", EXT = ".json";
    private String read(InputStream in) throws IOException {
        return new String(bounded(in, LIMIT), StandardCharsets.UTF_8);
    }
    private void write(OutputStream out, String raw) throws IOException { out.write(raw.getBytes(StandardCharsets.UTF_8)); }
}
