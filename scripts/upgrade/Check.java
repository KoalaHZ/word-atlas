package test.upgrade;
import android.app.*;
import android.os.Bundle;
import android.content.Intent;
import android.view.*;
import android.webkit.WebView;
import java.io.File;
import java.nio.file.Files;
import java.util.concurrent.*;

public class Check extends Instrumentation {
    private boolean seed;
    public void onCreate(Bundle args) {
        seed = "seed".equals(args.getString("mode"));
        start();
    }
    private WebView find(View v) {
        if (v instanceof WebView) return (WebView)v;
        if (v instanceof ViewGroup) {
            ViewGroup g=(ViewGroup)v;
            for(int i=0;i<g.getChildCount();i++) {
                WebView w=find(g.getChildAt(i));
                if(w!=null) return w;
            }
        }
        return null;
    }
    private String js(Activity a, String script) throws Exception {
        ArrayBlockingQueue<String> q=new ArrayBlockingQueue<>(1);
        runOnMainSync(()->{
            WebView w=find(a.getWindow().getDecorView());
            if(w==null) q.offer("missing");
            else w.evaluateJavascript(script,v->q.offer(String.valueOf(v)));
        });
        return q.poll(12,TimeUnit.SECONDS);
    }
    @Override public void onStart() {
        Bundle status=new Bundle();
        try {
            String id=getTargetContext().getPackageName();
            Activity a=startActivitySync(new Intent().setClassName(id,id+".MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            int tries=0;
            while (!"true".equals(js(a,"document.readyState==='complete'&&document.body.innerText.length>3"))) {
                if(++tries>=50) throw new Exception("Web app did not start");
                Thread.sleep(500);
            }
            Thread.sleep(3000);
            String test="(()=>{const seed="+seed+";const k=Object.keys(localStorage).find(x=>x.startsWith('word-atlas:v2:'))||'word-atlas:v2:word-atlas-open';if(seed){const v={version:2,datasetId:k.slice('word-atlas:v2:'.length),cards:{},bookmarks:['library'],days:{'2026-01-01':{n:3,r:4,c:3,t:45}},typing:[],mistakes:[],session:null};localStorage.setItem(k,JSON.stringify(v))}const d=JSON.parse(localStorage.getItem(k));return d.days['2026-01-01'].r===4&&d.bookmarks[0]==='library';})()";
            if (!"true".equals(js(a,test))) throw new Exception("Progress mismatch");
            
            Thread.sleep(4500);
            status.putString("result",seed?"SEED_OK":"RESTORE_OK");
            finish(Activity.RESULT_OK,status);
        } catch(Throwable e) {
            status.putString("result","FAIL "+e);
            finish(Activity.RESULT_CANCELED,status);
        }
    }
}
