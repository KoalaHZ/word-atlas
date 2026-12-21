package test.listen;
import android.app.*;
import android.os.Bundle;
import android.content.Intent;
import android.view.*;
import android.webkit.WebView;
import java.util.concurrent.*;

// Runs only as a separate instrumentation APK on the empty CI emulator.
public class CheckListen extends Instrumentation {
    public void onCreate(Bundle args){start();}
    private WebView find(View v) {
        if(v instanceof WebView)return (WebView)v;
        if(v instanceof ViewGroup){
            ViewGroup g=(ViewGroup)v;
            for(int i=0;i<g.getChildCount();i++){
                WebView w=find(g.getChildAt(i));if(w!=null)return w;
            }
        }
        return null;
    }
    private String js(Activity a,String code)throws Exception {
        ArrayBlockingQueue<String> q=new ArrayBlockingQueue<>(1);
        runOnMainSync(()->{
            WebView w=find(a.getWindow().getDecorView());
            if(w==null)q.offer("missing");else w.evaluateJavascript(code,v->q.offer(String.valueOf(v)));
        });
        return q.poll(10,TimeUnit.SECONDS);
    }
    private void until(Activity a,String code)throws Exception{
        long start=android.os.SystemClock.elapsedRealtime();
        // The release is ARM64. Cold synthesis on an x86 CI host can take longer
        // than the previous 36 s probe. Keep the app's 60 s audio watchdog intact.
        while(android.os.SystemClock.elapsedRealtime()-start < 75000){
            if("true".equals(js(a,code))){
                Bundle timing=new Bundle();
                timing.putString("wait_ms",String.valueOf(android.os.SystemClock.elapsedRealtime()-start));
                timing.putString("check",code);
                sendStatus(1,timing);
                return;
            }
            Thread.sleep(400);
        }
        throw new Exception(code+" "+js(a,"document.body.innerText.slice(-350)"));
    }
    @Override public void onStart(){
        Bundle status=new Bundle();
        try {
            String id=getTargetContext().getPackageName();
            if(!id.equals("com.hz.wordatlas.listenlab4"))throw new Exception("Wrong package");
            Activity a=startActivitySync(new Intent().setClassName(id,"com.hz.wordatlas.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            until(a,"!!document.querySelector('.wa-launch')");
            js(a,"localStorage.setItem('word-atlas:settings', JSON.stringify({onboarded:true,splash:false,ambience:'off',study:{gap:300}}));location.hash='/study?id=library';location.reload()");
            until(a,"!!document.querySelector('.wa-transport .solid')");
            until(a,"document.querySelector('.folio h2').innerText==='library' && document.querySelectorAll('.fo-phrases .fo-line').length===4 && document.querySelectorAll('.fo-examples .fo-line').length===2");
            js(a,"document.querySelector('.wa-transport .solid').click()");
            until(a,"document.querySelector('.wa-dock').innerText.includes('单词 · 2/3')");
            until(a,"!!document.querySelector('.fo-definition[data-active=true]')");
            until(a,"!!document.querySelector('.fo-phrases [data-active=true] .fo-phrase')");
            until(a,"document.querySelector('.wa-dock').innerText.includes('词组 · 2/2')");
            js(a,"document.querySelector('.wa-transport .solid').click()");
            Thread.sleep(600);
            // Exercise the actual group button too, including a second synthesis.
            js(a,"document.querySelector('.fo-phrases .fo-heading button').click()");
            until(a,"document.querySelector('.wa-dock').innerText.includes('搭配 · 2/4')");
            until(a,"document.querySelector('.wa-dock').innerText.includes('搭配 · 3/4')");
            js(a,"document.querySelector('.wa-transport .solid').click()");
            Thread.sleep(600);
            if(getTargetContext().checkSelfPermission("android.permission.RECORD_AUDIO")==0)throw new Exception("Unexpected mic permission");
            status.putString("result","LISTEN_OK");
            finish(Activity.RESULT_OK,status);
        }catch(Throwable t){
            status.putString("result","FAIL "+t);
            finish(Activity.RESULT_CANCELED,status);
        }
    }
}
