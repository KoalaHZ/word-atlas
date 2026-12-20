package com.hz.wordatlas;

import android.app.*;
import android.content.*;
import android.media.*;
import android.media.session.*;
import android.os.*;
import android.speech.tts.*;
import com.getcapacitor.*;
import org.json.*;

/** Local playback without WebView timers. No microphone access in this service. */
public class ListenService extends Service {
    private static final String CHANNEL="atlas_audio";
    private static class Playlist {
        final AtlasStudyPlugin owner;
        final JSONArray items;
        final String id,accent,order;
        final int gap,start,rep;
        final double speed;
        final long end;
        Playlist(AtlasStudyPlugin owner,PluginCall call){
            this.owner=owner;
            id=call.getString("id","");
            items=call.getArray("items");
            start=call.getInt("start",0);rep=call.getInt("rep",0);
            gap=call.getInt("gap",800);
            speed=call.getDouble("speed",1.);
            accent=call.getString("accent","uk");
            order=call.getString("order","once");
            int minutes=call.getInt("minutes",0);
            end=minutes>0?SystemClock.elapsedRealtime()+minutes*60000L:0;
        }
    }
    private static volatile Playlist requested;
    private static volatile ListenService current;
    static void submit(AtlasStudyPlugin owner,PluginCall call){
        Playlist p=new Playlist(owner,call);
        if(p.items==null||p.items.length()==0||p.start<0||p.start>=p.items.length())throw new IllegalArgumentException();
        requested=p;
    }
    static void clear(AtlasStudyPlugin owner){
        Playlist p=requested;
        if(p!=null&&p.owner==owner)requested=null;
        ListenService s=current;
        if(s!=null)s.handler.post(()->{if(s.list!=null&&s.list.owner==owner&&requested==null)s.finish("");});
    }
    private Playlist list;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private int pos,rep,token;
    private boolean paused,ready;
    private MediaPlayer player;
    private MediaSession media;
    private AudioManager manager;
    private AudioFocusRequest focus;
    private PowerManager.WakeLock lock;
    private TextToSpeech tts;
    private final BroadcastReceiver noisy=new BroadcastReceiver(){
        @Override public void onReceive(Context c,Intent intent){pause();}
    };
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public void onCreate(){
        super.onCreate();
        current=this;
        manager=getSystemService(AudioManager.class);
        lock=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"wordatlas:audio");
        lock.setReferenceCounted(false);
        focus=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(attrs()).setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener(change->{if(change<0)pause();},handler).build();
        IntentFilter filter=new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if(Build.VERSION.SDK_INT>=33)registerReceiver(noisy,filter,RECEIVER_NOT_EXPORTED);
        else registerReceiver(noisy,filter);
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL,"词光随身听",NotificationManager.IMPORTANCE_LOW));
        media=new MediaSession(this,"词光随身听");
        media.setCallback(new MediaSession.Callback(){
            @Override public void onPlay(){resume();}
            @Override public void onPause(){pause();}
            @Override public void onStop(){finish("paused");}
            @Override public void onSkipToNext(){skip(1);}
            @Override public void onSkipToPrevious(){skip(-1);}
        },handler);
        media.setActive(true);
        tts=new TextToSpeech(this,status->handler.post(()->{
            if(status!=TextToSpeech.SUCCESS||tts==null)return;
            if(tts.getVoices()==null)return;
            for(Voice v:tts.getVoices()){
                if(!v.isNetworkConnectionRequired()&&"zh".equals(v.getLocale().getLanguage())&&tts.setVoice(v)==TextToSpeech.SUCCESS){ready=true;break;}
            }
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener(){
                public void onStart(String id){}
                public void onDone(String id){done(Integer.parseInt(id),true);}
                public void onError(String id){done(Integer.parseInt(id),false);}
            });
        }));
    }
    private AudioAttributes attrs(){
        return new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        cancelClip();
        list=requested; pos=list==null?0:list.start;rep=list==null?0:list.rep;paused=false;
        update("词光随身听");
        if(list==null)finish("");
        else resume();
        return START_NOT_STICKY;
    }
    private void update(String text){
        media.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE,text)
            .putString(MediaMetadata.METADATA_KEY_ARTIST,"词光 · 随身听").build());
        media.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY|PlaybackState.ACTION_PAUSE|
            PlaybackState.ACTION_PLAY_PAUSE|PlaybackState.ACTION_SKIP_TO_PREVIOUS|PlaybackState.ACTION_SKIP_TO_NEXT|PlaybackState.ACTION_STOP)
            .setState(paused?PlaybackState.STATE_PAUSED:PlaybackState.STATE_PLAYING,PlaybackState.PLAYBACK_POSITION_UNKNOWN,1).build());
        Intent open=new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startForeground(37,new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(text).setContentText(paused?"已暂停":"词光 · 随身听").setOnlyAlertOnce(true)
            .setContentIntent(PendingIntent.getActivity(this,0,open,PendingIntent.FLAG_IMMUTABLE))
            .setStyle(new Notification.MediaStyle().setMediaSession(media.getSessionToken())).setOngoing(!paused).build());
    }
    private JSONObject item(){return list.items.optJSONObject(pos);}
    private int group(){return item().optInt("index");}
    private void emit(String event){
        if(list==null||list!=requested)return;
        JSObject state=new JSObject();
        state.put("id",list.id);state.put("event",event);state.put("pos",pos);state.put("rep",rep);
        list.owner.status(state);
    }
    private void cancelClip(){
        token++;
        if(player!=null){player.release();player=null;}
        if(tts!=null)tts.stop();
        PiperTts.get(this).stop();
    }
    private void pause(){
        if(list==null||paused)return;
        paused=true;cancelClip();
        if(lock.isHeld())lock.release();
        update(item().optString("text")); emit("paused");
        int n=token;
        handler.postDelayed(()->{if(n==token&&paused)finish("paused");},180000);
    }
    private void resume(){
        if(list==null||list!=requested)return;
        cancelClip();paused=false;
        if(manager.requestAudioFocus(focus)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED){pause();return;}
        play();
    }
    private void skip(int direction){
        if(list==null)return;
        int old=group();
        if(direction<0){
            while(pos>0&&list.items.optJSONObject(pos-1).optInt("index")==old)pos--;
            if(pos>0)pos--;
            while(pos>0&&list.items.optJSONObject(pos-1).optInt("index")==group())pos--;
        }else{
            while(pos+1<list.items.length()&&list.items.optJSONObject(pos+1).optInt("index")==old)pos++;
            if(pos+1==list.items.length()){finish("end");return;}
            pos++;
        }
        rep=0;resume();
    }
    private void play(){
        if(list==null||list!=requested||paused)return;
        if(lock.isHeld())lock.release();
        lock.acquire(120000);
        int mine=++token;
        JSONObject x=item();
        String text=x.optString("text"), file=x.optString("file","");
        emit("playing");update(text);
        handler.postDelayed(()->{if(token==mine)finish("error");},60000);
        if(x.optBoolean("zh")){
            if(!ready){emit("nozh");done(mine,true);return;}
            if(tts.speak(text,TextToSpeech.QUEUE_FLUSH,null,String.valueOf(mine))==TextToSpeech.ERROR)done(mine,false);
        }else if(file.matches("atlas/audio/(uk|us|ex|ex2)/[a-zA-Z0-9_.'-]+\\.mp3")){
            try(android.content.res.AssetFileDescriptor fd=getAssets().openFd("public/"+file)){
                player=new MediaPlayer();
                player.setAudioAttributes(attrs());
                player.setDataSource(fd.getFileDescriptor(),fd.getStartOffset(),fd.getLength());
                player.setOnCompletionListener(p->done(mine,true));
                player.setOnErrorListener((p,a,b)->{done(mine,false);return true;});
                player.prepare();
                player.setPlaybackParams(new PlaybackParams().setSpeed((float)list.speed));
                player.start();
            }catch(Exception e){done(mine,false);}
        }else PiperTts.get(this).speak(text,(float)list.speed,list.accent,ok->done(mine,ok));
    }
    private void done(int mine,boolean ok){
        handler.post(()->{
            if(mine!=token||list==null||list!=requested||paused)return;
            if(!ok){finish("error");return;}
            if(player!=null){player.release();player=null;}
            int n=++token;
            int delay=item().optInt("delay",list.gap);
            handler.postDelayed(()->{
                if(n!=token||paused||list==null||list!=requested)return;
                if(++rep>=item().optInt("count",1)){
                    rep=0;
                    int index=group();
                    boolean boundary=pos+1==list.items.length()||list.items.optJSONObject(pos+1).optInt("index")!=index;
                    if(boundary&&list.end>0&&SystemClock.elapsedRealtime()>=list.end){finish("timer");return;}
                    if(boundary&&"one".equals(list.order)){
                        while(pos>0&&list.items.optJSONObject(pos-1).optInt("index")==index)pos--;
                    }else if(pos+1<list.items.length())pos++;
                    else if("loop".equals(list.order))pos=0;
                    else {finish("end");return;}
                }
                play();
            },delay);
        });
    }
    private void finish(String event){
        if(!event.isEmpty())emit(event);
        cancelClip();
        if(lock.isHeld())lock.release();
        manager.abandonAudioFocusRequest(focus);
        if(list==requested)requested=null;
        list=null;
        stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();
    }
    @Override public void onDestroy(){
        if(current==this)current=null;
        handler.removeCallbacksAndMessages(null);
        cancelClip();
        if(tts!=null){tts.shutdown();tts=null;}
        if(lock.isHeld())lock.release();
        media.release();manager.abandonAudioFocusRequest(focus);
        unregisterReceiver(noisy);super.onDestroy();
    }
}
