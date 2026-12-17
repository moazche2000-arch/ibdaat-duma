package com.ibdaatduma.cartoncost.cleaninstall;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;
import android.widget.*;
import java.io.ByteArrayInputStream;
import java.io.IOException;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://ibdaat-duma-pricing.moaz-che-2000.chatgpt.site";
    private WebView web;
    private Button retry;
    private static final String PREVIOUS = "com.ibdaatduma.cartoncost.team";
    private AlertDialog conflict;
    private boolean started;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(16,36,62));
        frame.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets;
        });
        web = new WebView(this);
        frame.addView(web);
        retry = new Button(this);
        retry.setText("تعذّر تحميل التطبيق. اضغط لإعادة المحاولة");
        retry.setVisibility(View.GONE);
        retry.setOnClickListener(v -> startApp());
        frame.addView(retry,new FrameLayout.LayoutParams(-1,-2,17));
        setContentView(frame);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.addJavascriptInterface(new Bridge(),"DumaShare");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req){
                String url=req.getUrl().toString();
                return !(url.equals(ORIGIN+"/mobile")||url.equals(ORIGIN+"/client/"));
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest req){
                Uri u=req.getUrl();
                if(u.toString().startsWith(ORIGIN+"/")){
                    String path=u.getPath();
                    if(path.startsWith("/api/")||path.startsWith("/client/"))return null;
                    if(path.equals("/mobile")||path.equals("/mobile.js")||path.equals("/mobile.css")){
                        String file=path.equals("/mobile")?"mobile.html":path.substring(1);
                        String mime=file.endsWith("js")?"text/javascript":file.endsWith("css")?"text/css":"text/html";
                        try{return new WebResourceResponse(mime,"utf-8",getAssets().open(file));}
                        catch(IOException ex){runOnUiThread(()->failed());}
                    }
                }
                return new WebResourceResponse("text/plain","utf-8",new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onReceivedError(WebView w,WebResourceRequest r,WebResourceError e){
                if(r.isForMainFrame()||r.getUrl().getPath().endsWith(".js"))failed();
            }
            @Override public void onReceivedHttpError(WebView w,WebResourceRequest r,WebResourceResponse e){
                if(r.isForMainFrame()||r.getUrl().getPath().endsWith(".js"))failed();
            }
            @Override public void onPageFinished(WebView w,String url){CookieManager.getInstance().flush();}
        });
    }
    private boolean previousInstalled(){
        try {
            getPackageManager().getPackageInfo(PREVIOUS, 0);
            return true;
        } catch (PackageManager.NameNotFoundException absent) {
            return false;
        }
    }
    @Override protected void onResume(){
        super.onResume();
        if(previousInstalled()){
            web.setVisibility(View.INVISIBLE);
            retry.setVisibility(View.GONE);
            started=false;
            if(conflict==null || !conflict.isShowing()){
                conflict=new AlertDialog.Builder(this)
                    .setTitle("إزالة الإصدار 2.0")
                    .setMessage("يوجد إصدار آخر من إبداعات دوما على هذا الجهاز. افتح معلومات الإصدار 2.0 واختر إلغاء التثبيت، ثم ارجع إلى هنا. ستبقى بيانات حسابك المحفوظة على الخادم.")
                    .setCancelable(false)
                    .setNegativeButton("خروج",(d,which)->finish())
                    .setPositiveButton("معلومات التطبيق",(d,which)->{
                        try {
                            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                Uri.parse("package:"+PREVIOUS)));
                        } catch(ActivityNotFoundException e){
                            Toast.makeText(this,"احذف الإصدار 2.0 من إعدادات التطبيقات",Toast.LENGTH_LONG).show();
                            finish();
                        }
                    }).show();
            }
            return;
        }
        if(conflict!=null && conflict.isShowing())conflict.dismiss();
        if(!started){started=true;startApp();}
    }
    private void failed(){web.setVisibility(View.INVISIBLE);retry.setVisibility(View.VISIBLE);}
    private void startApp(){
        retry.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        web.loadUrl(ORIGIN+"/mobile");
    }
    public final class Bridge {
        @JavascriptInterface public void persist(){CookieManager.getInstance().flush();}
        @JavascriptInterface public void send(String text){
            if(text==null||text.length()>4000)return;
            runOnUiThread(()->{
                Intent i=new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,text);
                startActivity(Intent.createChooser(i,"مشاركة عرض السعر"));
            });
        }
    }
    @Override protected void onPause(){CookieManager.getInstance().flush();super.onPause();}
    @Override public void onBackPressed(){
        web.evaluateJavascript("(function(){var d=document.querySelector('dialog[open]');if(d){d.close();return true;}return false;})()",
            result->{if(!"true".equals(result))moveTaskToBack(true);});
    }
}
