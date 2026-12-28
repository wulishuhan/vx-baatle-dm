package cn.riftzero.playtest;

import android.app.Activity;
import android.os.*;
import android.view.*;
import android.webkit.*;
import java.io.*;
import java.util.Scanner;

public final class Arena extends Activity {
    private WebView web;
    private Vibrator motor;
    private volatile boolean active;
    private long last;
    private static final String HOME = "file:///android_asset/index.html";

    public final class Feedback {
        @JavascriptInterface public void pulse(int duration) {
            long now = SystemClock.elapsedRealtime();
            if (!active || motor == null || now - last < 75) return;
            last = now;
            int ms = Math.min(35, Math.max(8, duration));
            if (Build.VERSION.SDK_INT >= 26) {
                int power = motor.hasAmplitudeControl() ? (ms < 15 ? 90 : ms < 25 ? 170 : 255) : -1;
                motor.vibrate(VibrationEffect.createOneShot(ms, power));
            } else motor.vibrate(ms);
        }
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(0xff02030a);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setBlockNetworkLoads(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        motor = (Vibrator)getSystemService(VIBRATOR_SERVICE);
        if (motor != null && motor.hasVibrator()) web.addJavascriptInterface(new Feedback(), "RiftMotor");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (!HOME.equals(url)) return;
                v.evaluateJavascript("RZ.game.enableTouch()", null);
                if (getIntent().getBooleanExtra("benchmark", false)) {
                    try (Scanner sc = new Scanner(getAssets().open("bench.js"), "UTF-8")) {
                        v.evaluateJavascript(sc.useDelimiter("\\A").next(), null);
                    } catch (Exception ex) { android.util.Log.e("RiftBench", ex.toString()); }
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onConsoleMessage(ConsoleMessage msg) {
                if(msg.message().startsWith("RZBENCH") || msg.messageLevel()==ConsoleMessage.MessageLevel.ERROR)
                    android.util.Log.i("RiftBench", msg.message());
                return true;
            }
        });
        web.loadUrl(HOME);
    }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if(focus) getWindow().getDecorView().setSystemUiVisibility(5894);
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("(function(g){if(g.scene==='title')return true;if(g.scene==='battle')g.togglePause();else g.show('title');return false;})(RZ.game)",
            new ValueCallback<String>() { public void onReceiveValue(String exit) {
                if ("true".equals(exit)) finish();
            }});
    }
    @Override protected void onPause() {
        active=false;
        web.evaluateJavascript("if(window.RZ && RZ.game && RZ.game.scene==='battle' && !RZ.game.paused)RZ.game.togglePause()",null);
        web.onPause();
        super.onPause();
    }
    @Override protected void onResume() { super.onResume(); active=true; web.onResume(); }
    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if(web!=null && level>=10)web.evaluateJavascript("if(window.RZ && RZ.Perf)RZ.Perf.memoryWarning()",null);
    }
    @Override protected void onDestroy() {
        ((ViewGroup)web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
