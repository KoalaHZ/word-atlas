package com.hz.wordatlas;

import android.Manifest;
import android.content.Intent;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.util.Base64;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.annotation.Permission;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(name="AtlasStudy",permissions={@Permission(alias="mic",strings={Manifest.permission.RECORD_AUDIO})})
public class AtlasStudyPlugin extends Plugin {
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private final AtomicInteger generation=new AtomicInteger();
    private volatile boolean background;
    @Override protected void handleOnResume(){ background=false; }
    @Override protected void handleOnPause(){ background=true; generation.incrementAndGet(); }
    @Override protected void handleOnDestroy(){
        generation.incrementAndGet();
        io.shutdownNow();
        ListenService.clear(this);
    }
    @PluginMethod public void cancel(PluginCall call){ generation.incrementAndGet(); call.resolve(); }

    // Ask separately so dismissing the permission dialog can never start a stale take.
    @PluginMethod public void permit(PluginCall call){
        if(getPermissionState("mic")==PermissionState.GRANTED)call.resolve();
        else requestPermissionForAlias("mic",call,"permitted");
    }
    @PermissionCallback private void permitted(PluginCall call){
        if(getPermissionState("mic")==PermissionState.GRANTED)call.resolve();
        else call.reject("请在权限管理中允许词光使用麦克风，也可以切换到纯听。");
    }

    @PluginMethod public void record(PluginCall call){
        if(background||getPermissionState("mic")!=PermissionState.GRANTED){call.reject("无法录音，请检查权限");return;}
        int token=generation.incrementAndGet();
        int words=Math.max(1,Math.min(45,call.getInt("words",1)));
        io.execute(()->{
            AudioRecord mic=null;
            try{
                if(background||token!=generation.get())throw new InterruptedException();
                int hz=16000, channel=AudioFormat.CHANNEL_IN_MONO, format=AudioFormat.ENCODING_PCM_16BIT;
                int buffer=AudioRecord.getMinBufferSize(hz,channel,format);
                if(buffer<=0)throw new IllegalStateException();
                mic=new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,hz,channel,format,Math.max(buffer*2,6400));
                if(mic.getState()!=AudioRecord.STATE_INITIALIZED)throw new IllegalStateException();
                short[] samples=new short[hz*Math.min(21,6+words)];
                int count=0, voiced=0, last=0, onset=0;
                double noise=100;
                mic.startRecording();
                while(count+320<=samples.length && token==generation.get() && !background){
                    int n=mic.read(samples,count,320);
                    if(n<=0)throw new IllegalStateException();
                    double power=0;
                    for(int j=count;j<count+n;++j)power+=(double)samples[j]*samples[j];
                    count+=n;
                    double rms=Math.sqrt(power/n);
                    if(rms>Math.max(150,Math.min(900,noise*2.8))){
                        if(voiced==0)onset=count-n;
                        voiced+=n; last=count;
                    }else if(voiced==0)noise=noise*.9+rms*.1;
                    if(voiced<1280 && count-last>4800)voiced=0;
                    if(voiced>=1280 && count-last>(words==1?6400:words<=5?8640:12480))break;
                    if(voiced<1280 && count>=hz*4)break;
                }
                if(token!=generation.get()||background)throw new InterruptedException();
                if(voiced<1280){call.reject("没有听清，请靠近麦克风重读，本次不计分。");return;}
                int from=Math.max(0,onset-3200),end=Math.min(count,last+2880);
                byte[] data=new byte[(end-from)*2];
                for(int i=from,j=0;i<end;i++){
                    data[j++]=(byte)samples[i];data[j++]=(byte)(samples[i]>>8);
                }
                JSObject out=new JSObject();
                out.put("pcm",Base64.encodeToString(data,Base64.NO_WRAP));
                call.resolve(out);
            }catch(Exception ex){call.reject("录音已中断，请重试。");}
            finally{if(mic!=null)mic.release();}
        });
    }
    @PluginMethod public void queue(PluginCall call){
        try {
            if(background)throw new IllegalStateException();
            ListenService.submit(this,call);
            getContext().startForegroundService(new Intent(getContext(),ListenService.class));
            call.resolve();
        } catch(Exception ex){ListenService.clear(this);call.reject("播放未启动，请返回前台重试。");}
    }
    @PluginMethod public void stop(PluginCall call){ListenService.clear(this);call.resolve();}
    void status(JSObject state){notifyListeners("position",state);}
}
