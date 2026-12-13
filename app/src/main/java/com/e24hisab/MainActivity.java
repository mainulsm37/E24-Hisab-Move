package com.e24hisab;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.pm.PackageInfo;
import android.content.pm.ApplicationInfo;
import androidx.core.content.FileProvider;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.SecureRandom;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import android.util.Base64;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.util.Log;
import android.graphics.Color;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import java.io.InputStream;
import android.view.Window;
import android.view.WindowInsets;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.webkit.WebChromeClient;
import android.webkit.ConsoleMessage;
import android.webkit.WebResourceError;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import androidx.webkit.WebViewAssetLoader;
import android.webkit.SslErrorHandler;
import android.net.http.SslError;
import android.webkit.JavascriptInterface;
import android.content.Context;
import android.print.PrintManager;
import android.print.PrintDocumentAdapter;
import android.os.Build;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.content.ContentValues;
import org.json.JSONObject;
import com.google.firebase.messaging.FirebaseMessaging;

public class MainActivity extends FragmentActivity {
    private WebView webView;
    private WebViewAssetLoader assetLoader;
    private FrameLayout rootLayout;
    private View navigationBarBackground;
    private WebView statusBarBackground;
    private static final int REQUEST_PICK_PHONE = 2401;
    private static final int REQUEST_SAVE_BACKUP = 2402;
    private static final int REQUEST_TRANSACTION_IMAGE = 2403;
    private static final int REQUEST_CAMERA_PERMISSION = 2404;
    private static final int REQUEST_INSTALL_PERMISSION = 2406;
    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();
    private volatile boolean updateCheckStarted = false;
    private volatile boolean updateCheckInProgress = false;
    private volatile long lastUpdateCheckAt = 0L;
    private int updateRetryCount = 0;
    private File pendingUpdateApk;
    private PermissionRequest pendingCameraPermissionRequest;
    private ValueCallback<Uri[]> transactionImageCallback;
    private Uri transactionCameraUri;
    private String pendingBackupJson;
    private String pendingContactName;
    private String pendingContactPhone;
    private String pendingContactTarget;
    private String pendingPushTargetPage;
    private String pendingPushTitle;
    private String pendingPushBody;
    private String pendingPushImageUrl;
    private boolean skipNextBackgroundLock = false;
    private boolean shouldLockOnResume = false;
    private boolean biometricPromptShowing = false;
    private BiometricPrompt activeBiometricPrompt;
    private boolean credentialFallbackInProgress = false;
    private static final int REQUEST_DEVICE_CREDENTIAL = 2407;
    private View biometricLockOverlay;
    private static final String PREF_BIOMETRIC_LOCK = "e24_biometric_lock_enabled";
    private static final String PREF_WAS_BACKGROUND = "e24_was_backgrounded";
    private static final String PREF_APP_PIN_SALT = "e24_app_pin_salt";
    private static final String PREF_APP_PIN_HASH = "e24_app_pin_hash";
    private static final int APP_PIN_ITERATIONS = 150000;
    private static final String PREF_PIN_FAILED_ATTEMPTS = "e24_app_pin_failed_attempts";
    private static final String PREF_PIN_LOCK_UNTIL = "e24_app_pin_lock_until";

    @Override
    protected void onResume() {
        super.onResume();
        recordLockDiagnostic("Activity onResume; prefEnabled=" + getPreferences(MODE_PRIVATE).getBoolean(PREF_BIOMETRIC_LOCK, false)
            + "; hasPin=" + hasAppPin() + "; biometricAvailable=" + isBiometricLockAvailable());
        // The Settings switch is the single source of truth. If it is OFF,
        // discard stale background flags and any lock UI left by an earlier state.
        if (!isAppLockEnabled()) {
            clearDisabledAppLockState();
        }
        if (!credentialFallbackInProgress && isAppLockEnabled() && (shouldLockOnResume || getPreferences(MODE_PRIVATE).getBoolean(PREF_WAS_BACKGROUND, false))) {
            shouldLockOnResume = true;
            showPinLock();
        }
        if (updateCheckStarted && System.currentTimeMillis() - lastUpdateCheckAt > 60000L) {
            checkForAppUpdate(false);
        }
    }

    @Override
    protected void onUserLeaveHint() {
        // Home / Recents is an explicit user action. Mark the app as backgrounded
        // here as well as in onStop(), so the lock state is saved before Android
        // may pause or stop the activity. External pickers remain exempt.
        if (!skipNextBackgroundLock
                && isAppLockEnabled()) {
            shouldLockOnResume = true;
            getPreferences(MODE_PRIVATE).edit().putBoolean(PREF_WAS_BACKGROUND, true).apply();
        }
        super.onUserLeaveHint();
    }

    @Override
    protected void onStop() {
        if (!skipNextBackgroundLock && !isChangingConfigurations()
                && isAppLockEnabled()) {
            shouldLockOnResume = true;
            getPreferences(MODE_PRIVATE).edit().putBoolean(PREF_WAS_BACKGROUND, true).apply();
        }
        super.onStop();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        pendingPushTargetPage = getSafePushTargetPage(getIntent());
        pendingPushTitle = getIntent() == null ? null : getIntent().getStringExtra("e24_push_title");
        if (pendingPushTitle == null && getIntent() != null) pendingPushTitle = getIntent().getStringExtra("pushTitle");
        pendingPushBody = getIntent() == null ? null : getIntent().getStringExtra("e24_push_body");
        if (pendingPushBody == null && getIntent() != null) pendingPushBody = getIntent().getStringExtra("pushBody");
        pendingPushImageUrl = getIntent() == null ? null : getIntent().getStringExtra("e24_push_image_url");
        if (pendingPushImageUrl == null && getIntent() != null) pendingPushImageUrl = getIntent().getStringExtra("imageUrl");
        E24FirebaseMessagingService.ensureNotificationChannel(this);

        Window window = getWindow();
        // Draw the app background behind transparent system bars, but explicitly
        // inset the WebView so page content starts below the status bar.
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.rgb(237, 243, 239));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            window.getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            );
        }

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.TRANSPARENT);

        webView = new WebView(this);
        // Enable Chrome DevTools inspection only when the app is built as debuggable.
        boolean isDebuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(isDebuggable);
        // Disable Android system Autofill services (including Google Autofill)
        // for this WebView so saved names, phone numbers and addresses are not suggested.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        }
        webView.setBackgroundColor(Color.TRANSPARENT);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDefaultTextEncodingName("UTF-8");
        settings.setLoadsImagesAutomatically(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        // File access is needed only to load the bundled app asset. Prevent file-origin
        // JavaScript from reading other file URLs or reaching arbitrary network origins.
        settings.setAllowFileAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        // WebView needs access to the single content:// URI explicitly returned by the
        // native photo picker. This does not grant broad filesystem access.
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message != null && message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    Log.e("E24WebView", "JS_ERROR " + safeDiagnosticText(message.message())
                        + " source=" + safeDiagnosticUrl(message.sourceId())
                        + " line=" + message.lineNumber());
                }
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams) {
                if (transactionImageCallback != null) transactionImageCallback.onReceiveValue(null);
                transactionImageCallback = filePathCallback;
                openTransactionImagePicker();
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    Uri currentPage = webView == null ? null : Uri.parse(webView.getUrl());
                    Uri origin = request.getOrigin();
                    boolean trustedPage = isTrustedAppAsset(currentPage);
                    // WebView may report a file-origin camera request with an empty
                    // path even when the top-level page is our bundled app. Trust only
                    // file:// origins from the already-verified local app page.
                    boolean trustedOrigin = origin != null
                        && "https".equalsIgnoreCase(origin.getScheme())
                        && "appassets.androidplatform.net".equalsIgnoreCase(origin.getHost());
                    boolean requestsVideo = false;
                    for (String resource : request.getResources()) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) requestsVideo = true;
                    }
                    if (!trustedPage || !trustedOrigin || !requestsVideo) {
                        request.deny();
                        return;
                    }
                    if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                        if (pendingCameraPermissionRequest != null) pendingCameraPermissionRequest.deny();
                        pendingCameraPermissionRequest = request;
                        requestPermissions(new String[] { Manifest.permission.CAMERA }, REQUEST_CAMERA_PERMISSION);
                        return;
                    }
                    request.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
                });
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingCameraPermissionRequest == request) pendingCameraPermissionRequest = null;
            }
        });
        installAppJavascriptInterfaces();
        // Serve bundled app files from a secure HTTPS-like origin. Android WebView
        // does not reliably expose getUserMedia to file:// pages on all devices.
        assetLoader = new WebViewAssetLoader.Builder()
            .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();
        webView.setWebViewClient(new E24SecureWebViewClient());

        FrameLayout.LayoutParams webParams = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        );
        rootLayout.addView(webView, webParams);

        // Render one continuous SVG layer behind Android's transparent status bar and app header.
        // The app-bar CSS is transparent so the shared image is never painted a second time.
        statusBarBackground = new WebView(this);
        // Keep a visible green fallback underneath the shared SVG if WebView cannot decode the asset.
        statusBarBackground.setBackgroundColor(Color.rgb(8, 122, 53));
        statusBarBackground.setVerticalScrollBarEnabled(false);
        statusBarBackground.setHorizontalScrollBarEnabled(false);
        statusBarBackground.setOverScrollMode(View.OVER_SCROLL_NEVER);
        statusBarBackground.setFocusable(false);
        statusBarBackground.setClickable(false);
        WebSettings statusSettings = statusBarBackground.getSettings();
        statusSettings.setJavaScriptEnabled(false);
        statusSettings.setDomStorageEnabled(false);
        statusSettings.setAllowFileAccess(false);
        statusSettings.setAllowContentAccess(false);
        statusBarBackground.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }
        });
        statusBarBackground.loadDataWithBaseURL(
            "https://appassets.androidplatform.net/",
            "<!doctype html><html><head><meta name='viewport' content='width=device-width, initial-scale=1, maximum-scale=1'><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}body{background-image:url('images/rural-market-header.svg');background-size:100% 100%;background-position:center;background-repeat:no-repeat}</style></head><body></body></html>",
            "text/html", "UTF-8", null
        );
        FrameLayout.LayoutParams statusParams = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, 0, Gravity.TOP
        );
        // Keep this single SVG layer behind the WebView header, spanning status bar + app bar.
        rootLayout.addView(statusBarBackground, 0, statusParams);

        navigationBarBackground = new View(this);
        // Match the Android system navigation area to the app's light-mode body background.
        navigationBarBackground.setBackgroundColor(Color.rgb(237, 243, 239));
        FrameLayout.LayoutParams navParams = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, 0, Gravity.BOTTOM
        );
        rootLayout.addView(navigationBarBackground, navParams);

        rootLayout.setOnApplyWindowInsetsListener((view, insets) -> {
            int topInset;
            int bottomInset;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.graphics.Insets bars = insets.getInsets(
                    WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars()
                );
                topInset = bars.top;
                bottomInset = bars.bottom;
            } else {
                topInset = insets.getSystemWindowInsetTop();
                bottomInset = insets.getSystemWindowInsetBottom();
            }

            FrameLayout.LayoutParams contentParams =
                (FrameLayout.LayoutParams) webView.getLayoutParams();
            // Edge-to-edge is enabled (required on Android 15 / target SDK 35).
            // Keep the WebView content below the status bar explicitly.
            contentParams.topMargin = topInset;
            contentParams.bottomMargin = bottomInset;
            webView.setLayoutParams(contentParams);

            FrameLayout.LayoutParams statusBarInsetParams =
                (FrameLayout.LayoutParams) statusBarBackground.getLayoutParams();
            float density = getResources().getDisplayMetrics().density;
            int appBarHeightPx = (int) (112 * density);
            statusBarInsetParams.height = topInset + appBarHeightPx;
            statusBarBackground.setLayoutParams(statusBarInsetParams);
            // Give the WebView header the exact same combined image height as the native status-bar layer.
            String statusBarCssHeight = (topInset / density) + "px";
            webView.evaluateJavascript(
                "document.documentElement.style.setProperty('--android-statusbar-height'," +
                    JSONObject.quote(statusBarCssHeight) + ");",
                null
            );

            FrameLayout.LayoutParams bottomParams =
                (FrameLayout.LayoutParams) navigationBarBackground.getLayoutParams();
            bottomParams.height = bottomInset;
            navigationBarBackground.setLayoutParams(bottomParams);

            return insets;
        });

        setContentView(rootLayout);
        // Apply edge-to-edge only after the DecorView exists. On Android 15,
        // calling this earlier can trigger a null WindowInsetsController crash.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
        }
        // Apply system-bar icon appearance only after the Activity content/decor exists.
        // Calling Window.getInsetsController() before setContentView can crash on Android 15.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            android.view.WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.setSystemBarsAppearance(
                    0,
                    android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                );
            }
        } else {
            window.getDecorView().setSystemUiVisibility(
                window.getDecorView().getSystemUiVisibility() & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
            );
        }
        rootLayout.requestApplyInsets();
        // Restore the existing WebView page when Android recreates this Activity
        // after an external picker (such as Contacts) instead of restarting the app.
        if (savedInstanceState != null) {
            pendingContactName = savedInstanceState.getString("e24_pending_contact_name");
            pendingContactPhone = savedInstanceState.getString("e24_pending_contact_phone");
            pendingContactTarget = savedInstanceState.getString("e24_pending_contact_target");
        }
        boolean restored = savedInstanceState != null && webView.restoreState(savedInstanceState) != null;
        if (!restored) {
            webView.loadUrl("https://appassets.androidplatform.net/index.html");
        }
        // A saved local App PIN protects every fresh app launch, independently of Firebase Remember Me.
        if (isAppLockEnabled()) {
            shouldLockOnResume = true;
            showPinLock();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String targetPage = getSafePushTargetPage(intent);
        if (targetPage != null) {
            pendingPushTargetPage = targetPage;
            pendingPushTitle = intent.getStringExtra("e24_push_title");
            if (pendingPushTitle == null) pendingPushTitle = intent.getStringExtra("pushTitle");
            pendingPushBody = intent.getStringExtra("e24_push_body");
            if (pendingPushBody == null) pendingPushBody = intent.getStringExtra("pushBody");
            pendingPushImageUrl = intent.getStringExtra("e24_push_image_url");
            if (pendingPushImageUrl == null) pendingPushImageUrl = intent.getStringExtra("imageUrl");
            dispatchPendingPushTargetPage();
        }
    }

    private String getSafePushTargetPage(Intent intent) {
        if (intent == null) return null;
        String page = intent.getStringExtra("e24_target_page");
        if (page == null) page = intent.getStringExtra("targetPage");
        if (page == null || !page.matches("[0-9]{1,2}")) return null;
        int pageNumber;
        try { pageNumber = Integer.parseInt(page); } catch (Exception ignored) { return null; }
        return pageNumber >= 1 && pageNumber <= 20 ? String.valueOf(pageNumber) : null;
    }

    private void dispatchPendingPushTargetPage() {
        if (webView == null || pendingPushTargetPage == null) return;
        final String targetPage = pendingPushTargetPage;
        final String pushTitle = pendingPushTitle == null ? "E24 Hisab" : pendingPushTitle;
        final String pushBody = pendingPushBody == null ? "" : pendingPushBody;
        final String pushImageUrl = pendingPushImageUrl == null ? "" : pendingPushImageUrl;
        webView.post(() -> webView.evaluateJavascript(
            "(function(){var p=" + JSONObject.quote(targetPage) + ";" +
            "if(typeof window.switchPage==='function'){" +
            "if(p==='19'&&typeof window.e24SetPushNotificationDetails==='function'){" +
            "window.e24SetPushNotificationDetails(" + JSONObject.quote(pushTitle) + "," +
            JSONObject.quote(pushBody) + "," + JSONObject.quote(pushImageUrl) + ");}" +
            "window.switchPage(p);return 'opened';}" +
            "return 'waiting';})()",
            value -> {
                if ("\"opened\"".equals(value)) {
                    pendingPushTargetPage = null;
                    pendingPushTitle = null;
                    pendingPushBody = null;
                    pendingPushImageUrl = null;
                }
            }
        ));
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) {
            webView.saveState(outState);
        }
        if (pendingContactName != null) outState.putString("e24_pending_contact_name", pendingContactName);
        if (pendingContactPhone != null) outState.putString("e24_pending_contact_phone", pendingContactPhone);
        if (pendingContactTarget != null) outState.putString("e24_pending_contact_target", pendingContactTarget);
        super.onSaveInstanceState(outState);
    }

    private boolean isTrustedAppAsset(Uri uri) {
        return uri != null
            && "https".equalsIgnoreCase(uri.getScheme())
            && "appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())
            && "/index.html".equals(uri.getPath());
    }

    private void installAppJavascriptInterfaces() {
        if (webView == null) return;
        webView.addJavascriptInterface(new AndroidPrintBridge(this, webView), "AndroidPrint");
        webView.addJavascriptInterface(new AndroidShareBridge(this), "AndroidShare");
        webView.addJavascriptInterface(new AndroidContactsBridge(this), "AndroidContacts");
        webView.addJavascriptInterface(new AndroidBackupBridge(this), "AndroidBackup");
        webView.addJavascriptInterface(new AndroidNavBarBridge(this), "AndroidNavBar");
        webView.addJavascriptInterface(new AndroidStatusBarBridge(this), "AndroidStatusBar");
        webView.addJavascriptInterface(new AndroidPushBridge(this), "AndroidPush");
        webView.addJavascriptInterface(new AndroidAppUpdateBridge(this), "AndroidAppUpdate");
        webView.addJavascriptInterface(new AndroidBiometricLockBridge(this), "AndroidBiometricLock");
    }

    private void removeAppJavascriptInterfaces() {
        if (webView == null) return;
        webView.removeJavascriptInterface("AndroidPrint");
        webView.removeJavascriptInterface("AndroidContacts");
        webView.removeJavascriptInterface("AndroidBackup");
        webView.removeJavascriptInterface("AndroidNavBar");
        webView.removeJavascriptInterface("AndroidStatusBar");
        webView.removeJavascriptInterface("AndroidPush");
        webView.removeJavascriptInterface("AndroidAppUpdate");
        webView.removeJavascriptInterface("AndroidBiometricLock");
    }

    private boolean openExternalOrBlock(Uri uri) {
        if (uri == null) return true;
        String scheme = uri.getScheme();
        if ("tel".equalsIgnoreCase(scheme) || "mailto".equalsIgnoreCase(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Exception ignored) {
                // Block unsupported external destinations.
            }
        }
        return true;
    }

    private final class E24SecureWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return assetLoader == null ? null : assetLoader.shouldInterceptRequest(request.getUrl());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!request.isForMainFrame()) {
                // App pages cannot embed frames. Frames on external HTTPS pages are allowed
                // only after the native JavaScript bridges have been removed.
                return isTrustedAppAsset(Uri.parse(view.getUrl()))
                    || !"https".equalsIgnoreCase(uri.getScheme());
            }
            if (isTrustedAppAsset(uri)) return false;
            if ("https".equalsIgnoreCase(uri.getScheme())) {
                // Keep hosted payment pages in the WebView, but never expose app bridges there.
                removeAppJavascriptInterfaces();
                return false;
            }
            return openExternalOrBlock(uri);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            Uri uri = Uri.parse(url);
            if (isTrustedAppAsset(uri)) return false;
            if ("https".equalsIgnoreCase(uri.getScheme())) {
                removeAppJavascriptInterfaces();
                return false;
            }
            return openExternalOrBlock(uri);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (isTrustedAppAsset(Uri.parse(url))) {
                installAppJavascriptInterfaces();
                dispatchPendingPhoneBookContact();
                dispatchPendingPushTargetPage();
                String installedVersionValue = "0";
                try {
                    PackageInfo currentPackage = MainActivity.this.getPackageManager()
                        .getPackageInfo(MainActivity.this.getPackageName(), 0);
                    installedVersionValue = currentPackage.versionName == null ? "0" : currentPackage.versionName;
                } catch (Exception ignored) { }
                String installedVersion = JSONObject.quote(installedVersionValue);
                view.evaluateJavascript(
                    "document.documentElement.classList.add('e24-android-native-header');" +
                    "(function(){var sub=document.querySelector('.settings-app-info .setting-sub');" +
                    "if(sub)sub.textContent='Version '+ " + installedVersion + ";" +
                    "var info=document.querySelector('.settings-app-info');" +
                    "if(info&&!document.getElementById('e24-native-update-check')){" +
                    "var b=document.createElement('button');b.id='e24-native-update-check';" +
                    "b.type='button';b.textContent='আপডেট চেক করুন';" +
                    "b.style.cssText='margin-left:auto;padding:7px 10px;border:0;border-radius:7px;background:#087a35;color:#fff;font:600 11px inherit;white-space:nowrap;';" +
                    "b.addEventListener('click',function(){if(window.AndroidAppUpdate)window.AndroidAppUpdate.checkForUpdate();});" +
                    "info.appendChild(b);}" +
                    "return true;})()",
                    null
                );
                if (!updateCheckStarted) {
                    updateCheckStarted = true;
                    checkForAppUpdate(false);
                }
                FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                    if (task.isSuccessful() && task.getResult() != null && webView != null) {
                        String token = JSONObject.quote(task.getResult());
                        view.evaluateJavascript(
                            "if(typeof window.e24HandlePushToken==='function'){window.e24HandlePushToken(" + token + ");}else{window.e24PendingPushToken=" + token + ";}",
                            null
                        );
                    }
                });
                view.evaluateJavascript(
                    "(function(){" +
                    "function sync(){var n=document.querySelector('.bottom-nav');if(!n||!window.AndroidNavBar)return;" +
                    "var c=getComputedStyle(n).backgroundColor,m=c.match(/[0-9.]+/g);if(!m||m.length<3)return;" +
                    "var h='#'+m.slice(0,3).map(function(v){return Math.round(Number(v)).toString(16).padStart(2,'0')}).join('');" +
                    "window.AndroidNavBar.setColor(h);}" +
                    "sync();var root=document.querySelector('.phone-screen')||document.documentElement;" +
                    "if(window.__e24NavColorObserver)window.__e24NavColorObserver.disconnect();" +
                    "window.__e24NavColorObserver=new MutationObserver(sync);" +
                    "window.__e24NavColorObserver.observe(root,{attributes:true,attributeFilter:['class','style'],subtree:true});" +
                    "var nav=document.querySelector('.bottom-nav');if(nav)window.__e24NavColorObserver.observe(nav,{attributes:true,attributeFilter:['class','style']});" +
                    "return true;})()",
                    null
                );
            } else {
                removeAppJavascriptInterfaces();
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request != null && error != null) {
                Log.e("E24WebView", "LOAD_ERROR code=" + error.getErrorCode()
                    + " description=" + safeDiagnosticText(String.valueOf(error.getDescription()))
                    + " url=" + safeDiagnosticUrl(request.getUrl().toString())
                    + " mainFrame=" + request.isForMainFrame());
            }
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request != null && response != null) {
                Log.e("E24WebView", "HTTP_ERROR status=" + response.getStatusCode()
                    + " reason=" + safeDiagnosticText(String.valueOf(response.getReasonPhrase()))
                    + " url=" + safeDiagnosticUrl(request.getUrl().toString())
                    + " mainFrame=" + request.isForMainFrame());
            }
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            // Never bypass TLS certificate errors.
            Log.e("E24WebView", "SSL_ERROR primary=" + (error == null ? "UNKNOWN" : error.getPrimaryError())
                + " url=" + safeDiagnosticUrl(error == null ? "" : error.getUrl()));
            handler.cancel();
        }
    }

    // Diagnostic logs intentionally omit query strings, fragments, and credential-like values.
    private String safeDiagnosticUrl(String value) {
        try {
            Uri uri = Uri.parse(value);
            String path = uri.getPath() == null ? "/" : uri.getPath();
            return String.valueOf(uri.getScheme()) + "://" + String.valueOf(uri.getHost()) + path;
        } catch (Exception ignored) {
            return "UNPARSEABLE_URL";
        }
    }

    private String safeDiagnosticText(String value) {
        if (value == null) return "";
        return value.replaceAll("(?i)(bearer\\s+)[^\\s]+", "$1[REDACTED]")
            .replaceAll("(?i)(token|authorization|password|secret)(\\s*[:=]\\s*)[^\\s,;]+", "$1$2[REDACTED]")
            .replaceAll("\\b[A-Za-z0-9_-]{80,}\\b", "[REDACTED]")
            .replaceAll("\\s+", " ").substring(0, Math.min(240,
                value.replaceAll("\\s+", " ").length()));
    }



    private boolean hasAppPin() {
        android.content.SharedPreferences prefs = getPreferences(MODE_PRIVATE);
        return prefs.contains(PREF_APP_PIN_SALT) && prefs.contains(PREF_APP_PIN_HASH);
    }

    private byte[] hashAppPin(String pin, byte[] salt) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(pin.toCharArray(), salt, APP_PIN_ITERATIONS, 256);
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA1")
                .generateSecret(spec).getEncoded();
        } finally {
            spec.clearPassword();
        }
    }

    private boolean verifyAppPin(String pin) {
        if (pin == null || !pin.matches("[0-9]{4}")) return false;
        try {
            android.content.SharedPreferences prefs = getPreferences(MODE_PRIVATE);
            byte[] salt = Base64.decode(prefs.getString(PREF_APP_PIN_SALT, ""), Base64.NO_WRAP);
            byte[] expected = Base64.decode(prefs.getString(PREF_APP_PIN_HASH, ""), Base64.NO_WRAP);
            byte[] actual = hashAppPin(pin, salt);
            return MessageDigest.isEqual(expected, actual);
        } catch (Exception error) {
            Log.e("E24AppPin", "PIN verification failed", error);
            return false;
        }
    }

    private boolean verifyAppPinWithRateLimit(String pin, android.widget.TextView errorText) {
        android.content.SharedPreferences prefs = getPreferences(MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long lockUntil = prefs.getLong(PREF_PIN_LOCK_UNTIL, 0L);
        if (now < lockUntil) {
            long seconds = Math.max(1L, (lockUntil - now + 999L) / 1000L);
            errorText.setText("নিরাপত্তার জন্য " + seconds + " সেকেন্ড অপেক্ষা করুন।");
            return false;
        }
        if (verifyAppPin(pin)) {
            prefs.edit().putInt(PREF_PIN_FAILED_ATTEMPTS, 0).putLong(PREF_PIN_LOCK_UNTIL, 0L).apply();
            return true;
        }
        int failures = prefs.getInt(PREF_PIN_FAILED_ATTEMPTS, 0) + 1;
        if (failures >= 5) {
            prefs.edit().putInt(PREF_PIN_FAILED_ATTEMPTS, 0)
                .putLong(PREF_PIN_LOCK_UNTIL, now + 30000L).apply();
            errorText.setText("৫ বার ভুল PIN হয়েছে। ৩০ সেকেন্ড পর চেষ্টা করুন।");
        } else {
            prefs.edit().putInt(PREF_PIN_FAILED_ATTEMPTS, failures).apply();
            errorText.setText("PIN সঠিক নয়। আবার চেষ্টা করুন। (" + failures + "/5)");
        }
        return false;
    }

    private void saveAppPin(String pin) throws Exception {
        byte[] salt = new byte[16];
        new SecureRandom().nextBytes(salt);
        byte[] hash = hashAppPin(pin, salt);
        getPreferences(MODE_PRIVATE).edit()
            .putString(PREF_APP_PIN_SALT, Base64.encodeToString(salt, Base64.NO_WRAP))
            .putString(PREF_APP_PIN_HASH, Base64.encodeToString(hash, Base64.NO_WRAP))
            // Setting or changing the App PIN must never enable Fingerprint Lock.
            // Only the explicit Settings checkbox may change PREF_BIOMETRIC_LOCK.
            .putBoolean(PREF_WAS_BACKGROUND, false)
            .apply();
        shouldLockOnResume = false;
    }

    private int pinDp(float value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    private android.graphics.drawable.GradientDrawable pinShape(int color, int radiusDp, int strokeColor, int strokeDp) {
        android.graphics.drawable.GradientDrawable shape = new android.graphics.drawable.GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(pinDp(radiusDp));
        if (strokeDp > 0) shape.setStroke(pinDp(strokeDp), strokeColor);
        return shape;
    }

    private android.widget.TextView pinText(String value, int size, int color, boolean bold) {
        android.widget.TextView view = new android.widget.TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD);
        return view;
    }

    private void setupAppPin() {
        boolean hasPin = hasAppPin();
        android.widget.LinearLayout form = new android.widget.LinearLayout(this);
        form.setOrientation(android.widget.LinearLayout.VERTICAL);
        form.setPadding(pinDp(22), pinDp(12), pinDp(22), pinDp(8));
        form.setBackgroundColor(Color.WHITE);

        android.widget.TextView intro = pinText("আপনার E24 Hisab অ্যাকাউন্ট সুরক্ষিত রাখতে ৪ সংখ্যার PIN ব্যবহার করুন।", 14, Color.rgb(95, 108, 100), false);
        intro.setGravity(Gravity.START);
        intro.setPadding(0, 0, 0, pinDp(14));
        form.addView(intro);

        android.widget.EditText current = null;
        if (hasPin) {
            current = new android.widget.EditText(this);
            current.setHint("বর্তমান ৪ সংখ্যার PIN");
            current.setSingleLine(true);
            current.setPadding(pinDp(14), 0, pinDp(14), 0);
            current.setBackground(pinShape(Color.rgb(246, 249, 247), 12, Color.rgb(220, 230, 224), 1));
            current.setInputType(android.text.InputType.TYPE_CLASS_NUMBER | android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD);
            current.setFilters(new android.text.InputFilter[] { new android.text.InputFilter.LengthFilter(4) });
            form.addView(current, new android.widget.LinearLayout.LayoutParams(-1, pinDp(52)));
        }
        android.widget.EditText first = new android.widget.EditText(this);
        first.setHint("নতুন ৪ সংখ্যার PIN");
        first.setSingleLine(true);
        first.setPadding(pinDp(14), 0, pinDp(14), 0);
        first.setBackground(pinShape(Color.rgb(246, 249, 247), 12, Color.rgb(220, 230, 224), 1));
        first.setInputType(android.text.InputType.TYPE_CLASS_NUMBER | android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        first.setFilters(new android.text.InputFilter[] { new android.text.InputFilter.LengthFilter(4) });
        android.widget.LinearLayout.LayoutParams fieldParams = new android.widget.LinearLayout.LayoutParams(-1, pinDp(52));
        fieldParams.bottomMargin = pinDp(10);
        form.addView(first, fieldParams);

        android.widget.EditText confirm = new android.widget.EditText(this);
        confirm.setHint("নতুন PIN আবার লিখুন");
        confirm.setSingleLine(true);
        confirm.setPadding(pinDp(14), 0, pinDp(14), 0);
        confirm.setBackground(pinShape(Color.rgb(246, 249, 247), 12, Color.rgb(220, 230, 224), 1));
        confirm.setInputType(android.text.InputType.TYPE_CLASS_NUMBER | android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        confirm.setFilters(new android.text.InputFilter[] { new android.text.InputFilter.LengthFilter(4) });
        form.addView(confirm, new android.widget.LinearLayout.LayoutParams(-1, pinDp(52)));

        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle(hasPin ? "App PIN পরিবর্তন" : "App PIN সেট করুন")
            .setView(form)
            .setNegativeButton("বাতিল", null)
            .setPositiveButton("সংরক্ষণ", null)
            .create();
        final android.widget.EditText oldPin = current;
        dialog.setOnShowListener(ignored -> {
            dialog.getWindow().setBackgroundDrawable(pinShape(Color.WHITE, 22, Color.TRANSPARENT, 0));
            android.widget.Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            save.setTextColor(Color.rgb(0, 125, 62));
            save.setOnClickListener(v -> {
                String newPin = first.getText().toString();
                if (hasPin && (oldPin == null || !verifyAppPin(oldPin.getText().toString()))) {
                    if (oldPin != null) oldPin.setError("বর্তমান PIN সঠিক নয়");
                    return;
                }
                if (!newPin.matches("[0-9]{4}")) {
                    first.setError("৪ সংখ্যার PIN দিন");
                    return;
                }
                if (!newPin.equals(confirm.getText().toString())) {
                    confirm.setError("দুইটি PIN মেলেনি");
                    return;
                }
                try {
                    saveAppPin(newPin);
                    dialog.dismiss();
                    new AlertDialog.Builder(this)
                        .setTitle("সফল হয়েছে")
                        .setMessage("আপনার App PIN নিরাপদে সংরক্ষণ করা হয়েছে।")
                        .setPositiveButton("ঠিক আছে", null).show();
                } catch (Exception error) {
                    Log.e("E24AppPin", "Could not save app PIN", error);
                    first.setError("PIN সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।");
                }
            });
        });
        dialog.show();
    }

    private class FingerprintSensorView extends View {
        private final android.graphics.Paint stroke = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        FingerprintSensorView(Context context) {
            super(context);
            stroke.setColor(Color.rgb(0, 125, 62));
            stroke.setStyle(android.graphics.Paint.Style.STROKE);
            stroke.setStrokeCap(android.graphics.Paint.Cap.ROUND);
            stroke.setStrokeJoin(android.graphics.Paint.Join.ROUND);
            stroke.setStrokeWidth(pinDp(2.4f));
        }
        @Override protected void onDraw(android.graphics.Canvas canvas) {
            super.onDraw(canvas);
            float cx = getWidth() / 2f, cy = getHeight() / 2f;
            float unit = Math.min(getWidth(), getHeight()) / 100f;
            canvas.save();
            canvas.translate(cx - 50f * unit, cy - 50f * unit);
            canvas.scale(unit, unit);
            android.graphics.Path p = new android.graphics.Path();
            p.moveTo(29, 43); p.cubicTo(29, 14, 71, 14, 71, 43);
            canvas.drawPath(p, stroke);
            p.reset(); p.moveTo(21, 48); p.cubicTo(19, 10, 81, 10, 79, 48);
            canvas.drawPath(p, stroke);
            p.reset(); p.moveTo(37, 43); p.cubicTo(37, 32, 63, 32, 63, 43);
            canvas.drawPath(p, stroke);
            p.reset(); p.moveTo(29, 52); p.cubicTo(29, 68, 25, 77, 20, 84);
            canvas.drawPath(p, stroke);
            p.reset(); p.moveTo(39, 51); p.cubicTo(39, 66, 35, 79, 31, 87);
            canvas.drawPath(p, stroke);
            p.reset(); p.moveTo(50, 50); p.cubicTo(50, 67, 48, 80, 45, 89);
            canvas.drawPath(p, stroke);
            p.reset(); p.moveTo(61, 51); p.cubicTo(61, 66, 65, 79, 69, 87);
            canvas.drawPath(p, stroke);
            p.reset(); p.moveTo(71, 52); p.cubicTo(71, 68, 75, 77, 80, 84);
            canvas.drawPath(p, stroke);
            p.reset(); p.moveTo(50, 59); p.cubicTo(50, 70, 52, 80, 55, 89);
            canvas.drawPath(p, stroke);
            canvas.restore();
        }
    }

    private void showPinLock() {
        if (!isAppLockEnabled() || rootLayout == null || webView == null) return;
        if (biometricLockOverlay != null && biometricLockOverlay.getVisibility() == View.VISIBLE) return;
        shouldLockOnResume = true;

        // Match the clean, warm login layout from the user's Nagad reference,
        // while keeping E24 Hisab branding and the existing PIN security flow.
        final int ink = Color.rgb(45, 43, 42);
        final int muted = Color.rgb(126, 119, 115);
        final int green = Color.rgb(0, 125, 62);
        final int red = Color.rgb(238, 45, 49);
        final int paper = Color.rgb(251, 249, 246);

        getWindow().setStatusBarColor(Color.rgb(250, 226, 218));
        if (statusBarBackground != null) statusBarBackground.setBackgroundColor(Color.rgb(250, 226, 218));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            android.view.WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) controller.setSystemBarsAppearance(
                android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
                android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                getWindow().getDecorView().getSystemUiVisibility() | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }
        if (navigationBarBackground != null) navigationBarBackground.setBackgroundColor(paper);
        getWindow().setNavigationBarColor(paper);

        android.widget.FrameLayout screen = new android.widget.FrameLayout(this);
        android.graphics.drawable.GradientDrawable backdrop =
            new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TL_BR,
                new int[] { Color.rgb(250, 218, 211), Color.rgb(255, 248, 239), paper });
        screen.setBackground(backdrop);

        // Keep the lock screen usable on short displays and when the keyboard is open.
        // The content can scroll on compact phones while remaining vertically balanced on tall screens.
        android.widget.ScrollView lockScroll = new android.widget.ScrollView(this);
        lockScroll.setFillViewport(true);
        lockScroll.setClipToPadding(false);
        lockScroll.setVerticalScrollBarEnabled(false);
        android.widget.FrameLayout.LayoutParams scrollParams = new android.widget.FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        screen.addView(lockScroll, scrollParams);

        android.widget.LinearLayout content = new android.widget.LinearLayout(this);
        content.setOrientation(android.widget.LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_VERTICAL);
        content.setPadding(pinDp(20), pinDp(10), pinDp(20), pinDp(54));
        lockScroll.addView(content, new android.widget.ScrollView.LayoutParams(
            android.widget.ScrollView.LayoutParams.MATCH_PARENT,
            android.widget.ScrollView.LayoutParams.MATCH_PARENT));

        android.widget.LinearLayout brand = new android.widget.LinearLayout(this);
        brand.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        brand.setGravity(Gravity.CENTER_VERTICAL);
        brand.setPadding(0, pinDp(8), 0, pinDp(18));
        android.widget.TextView brandMark = pinText("E24", 20, Color.WHITE, true);
        brandMark.setBackground(pinShape(red, 15, Color.TRANSPARENT, 0));
        brand.addView(brandMark, new android.widget.LinearLayout.LayoutParams(pinDp(54), pinDp(48)));
        android.widget.LinearLayout brandWords = new android.widget.LinearLayout(this);
        brandWords.setOrientation(android.widget.LinearLayout.VERTICAL);
        brandWords.setPadding(pinDp(12), 0, 0, 0);
        android.widget.TextView brandName = pinText("E24 HISAB", 20, red, true);
        brandName.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        brandWords.addView(brandName);
        android.widget.TextView brandTag = pinText("আপনার হিসাব, আপনার নিয়ন্ত্রণে", 10, ink, false);
        brandTag.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        brandWords.addView(brandTag);
        brand.addView(brandWords);
        content.addView(brand);

        android.widget.TextView accountTitle = pinText("E24 Hisab অ্যাকাউন্ট", 16, ink, true);
        accountTitle.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        android.widget.LinearLayout.LayoutParams titleParams = new android.widget.LinearLayout.LayoutParams(-1, -2);
        titleParams.topMargin = pinDp(8);
        content.addView(accountTitle, titleParams);

        android.widget.TextView accountSubtitle = pinText("আপনার ৪ সংখ্যার App PIN লিখুন", 12, muted, false);
        accountSubtitle.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        accountSubtitle.setPadding(0, pinDp(5), 0, pinDp(12));
        content.addView(accountSubtitle);


        android.widget.FrameLayout pinField = new android.widget.FrameLayout(this);
        pinField.setBackground(pinShape(Color.WHITE, 17, Color.rgb(226, 218, 211), 1));
        android.widget.TextView lockIcon = pinText("▣", 20, Color.rgb(133, 135, 133), true);
        android.widget.FrameLayout.LayoutParams lockParams = new android.widget.FrameLayout.LayoutParams(
            pinDp(54), FrameLayout.LayoutParams.MATCH_PARENT, Gravity.START | Gravity.CENTER_VERTICAL);
        pinField.addView(lockIcon, lockParams);

        android.widget.EditText pinInput = new android.widget.EditText(this);
        pinInput.setSingleLine(true);
        pinInput.setTextSize(21);
        pinInput.setTextColor(ink);
        pinInput.setHintTextColor(Color.rgb(185, 177, 170));
        pinInput.setHint("●   ●   ●   ●");
        pinInput.setGravity(Gravity.CENTER);
        pinInput.setInputType(android.text.InputType.TYPE_CLASS_NUMBER
            | android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        pinInput.setTransformationMethod(android.text.method.PasswordTransformationMethod.getInstance());
        pinInput.setFilters(new android.text.InputFilter[] { new android.text.InputFilter.LengthFilter(4) });
        pinInput.setBackgroundColor(Color.TRANSPARENT);
        pinInput.setPadding(pinDp(48), 0, pinDp(16), 0);
        android.widget.FrameLayout.LayoutParams inputParams = new android.widget.FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        pinField.addView(pinInput, inputParams);
        android.widget.LinearLayout.LayoutParams pinFieldParams = new android.widget.LinearLayout.LayoutParams(
            -1, pinDp(64));
        pinFieldParams.bottomMargin = pinDp(14);
        content.addView(pinField, pinFieldParams);

        android.widget.TextView errorText = pinText(" ", 11, Color.rgb(190, 35, 35), false);
        errorText.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        errorText.setMinHeight(pinDp(26));
        content.addView(errorText);

        android.widget.LinearLayout actions = new android.widget.LinearLayout(this);
        actions.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        actions.setGravity(Gravity.CENTER_VERTICAL);
        android.widget.Button login = new android.widget.Button(this);
        login.setText("লগ ইন");
        login.setAllCaps(false);
        login.setTextSize(16);
        login.setTypeface(android.graphics.Typeface.DEFAULT, android.graphics.Typeface.BOLD);
        login.setTextColor(Color.WHITE);
        login.setEnabled(false);
        login.setBackground(pinShape(Color.rgb(218, 213, 207), 17, Color.TRANSPARENT, 0));
        android.widget.LinearLayout.LayoutParams loginParams = new android.widget.LinearLayout.LayoutParams(0, pinDp(56), 1f);
        loginParams.rightMargin = pinDp(12);
        actions.addView(login, loginParams);

        loginParams.rightMargin = 0;
        content.addView(actions);

        // The PIN screen must show the fingerprint control only when the
        // persisted setting is explicitly enabled and an App PIN exists.
        final boolean biometricEnabledByUser =
            getPreferences(MODE_PRIVATE).getBoolean(PREF_BIOMETRIC_LOCK, false);
        final boolean biometricReady = biometricEnabledByUser
            && hasAppPin() && isBiometricLockAvailable();
        if (biometricReady) {
            android.widget.LinearLayout fingerprintBlock = new android.widget.LinearLayout(this);
            fingerprintBlock.setOrientation(android.widget.LinearLayout.VERTICAL);
            fingerprintBlock.setGravity(Gravity.CENTER);
            android.widget.LinearLayout.LayoutParams blockParams =
                new android.widget.LinearLayout.LayoutParams(-1, -2);
            // Keep a clear visual gap between the Login button and fingerprint control.
            blockParams.topMargin = pinDp(24);
            blockParams.bottomMargin = pinDp(16);
            content.addView(fingerprintBlock, blockParams);

            android.widget.FrameLayout sensorWrap = new android.widget.FrameLayout(this);
            android.graphics.drawable.GradientDrawable sensorBackground =
                new android.graphics.drawable.GradientDrawable();
            sensorBackground.setShape(android.graphics.drawable.GradientDrawable.OVAL);
            sensorBackground.setColor(Color.WHITE);
            sensorBackground.setStroke(pinDp(2), Color.rgb(190, 226, 205));
            sensorWrap.setBackground(sensorBackground);
            sensorWrap.setElevation(pinDp(5));
            sensorWrap.setClickable(true);
            sensorWrap.setFocusable(true);
            sensorWrap.setContentDescription("ফিঙ্গারপ্রিন্ট দিয়ে আনলক করুন");
            FingerprintSensorView sensorIcon = new FingerprintSensorView(this);
            sensorWrap.addView(sensorIcon, new android.widget.FrameLayout.LayoutParams(
                pinDp(76), pinDp(76), Gravity.CENTER));
            android.widget.FrameLayout.LayoutParams sensorParams =
                new android.widget.FrameLayout.LayoutParams(pinDp(112), pinDp(112), Gravity.CENTER);
            fingerprintBlock.addView(sensorWrap, sensorParams);

            android.widget.TextView fingerprintTitle =
                pinText("ফিঙ্গারপ্রিন্ট দিয়ে আনলক করুন", 14, green, true);
            fingerprintTitle.setGravity(Gravity.CENTER);
            android.widget.LinearLayout.LayoutParams fpTitleParams =
                new android.widget.LinearLayout.LayoutParams(-1, -2);
            fpTitleParams.topMargin = pinDp(12);
            fingerprintBlock.addView(fingerprintTitle, fpTitleParams);
            android.widget.TextView fingerprintHint =
                pinText("সেন্সরে আঙুল স্পর্শ করুন", 11, muted, false);
            fingerprintHint.setGravity(Gravity.CENTER);
            fingerprintBlock.addView(fingerprintHint);

            android.view.animation.ScaleAnimation pulse = new android.view.animation.ScaleAnimation(
                1f, 1.055f, 1f, 1.055f,
                android.view.animation.Animation.RELATIVE_TO_SELF, 0.5f,
                android.view.animation.Animation.RELATIVE_TO_SELF, 0.5f);
            pulse.setDuration(1100);
            pulse.setRepeatMode(android.view.animation.Animation.REVERSE);
            pulse.setRepeatCount(android.view.animation.Animation.INFINITE);
            sensorWrap.startAnimation(pulse);
            sensorWrap.setOnClickListener(v -> authenticateForAppUnlock());
        }


        Runnable updateLoginState = () -> {
            boolean ready = pinInput.getText() != null && pinInput.getText().length() == 4;
            login.setEnabled(ready);
            login.setBackground(pinShape(ready ? green : Color.rgb(226, 220, 214), 17, Color.TRANSPARENT, 0));
            login.setTextColor(ready ? Color.WHITE : Color.rgb(145, 138, 132));
        };
        pinInput.addTextChangedListener(new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) { }
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                errorText.setText(" ");
                updateLoginState.run();
            }
            @Override public void afterTextChanged(android.text.Editable e) { }
        });
        login.setOnClickListener(v -> {
            String entered = pinInput.getText() == null ? "" : pinInput.getText().toString();
            if (verifyAppPinWithRateLimit(entered, errorText)) {
                android.view.inputmethod.InputMethodManager imm =
                    (android.view.inputmethod.InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) imm.hideSoftInputFromWindow(pinInput.getWindowToken(), 0);
                completeBiometricUnlock();
            } else {
                pinInput.setText("");
                pinInput.requestFocus();
            }
        });

        android.widget.TextView safeNote = pinText("আপনার PIN গোপন রাখুন। কারও সঙ্গে শেয়ার করবেন না।", 10, muted, false);
        safeNote.setGravity(Gravity.CENTER);
        safeNote.setPadding(0, pinDp(20), 0, 0);
        content.addView(safeNote);

        android.widget.TextView footer = pinText("E24 HISAB  •  নিরাপদ লগইন", 10, muted, false);
        footer.setGravity(Gravity.CENTER);
        android.widget.FrameLayout.LayoutParams footerParams = new android.widget.FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, pinDp(40), Gravity.BOTTOM);
        footerParams.leftMargin = pinDp(24);
        footerParams.rightMargin = pinDp(24);
        footerParams.bottomMargin = pinDp(8);
        screen.addView(footer, footerParams);

        biometricLockOverlay = screen;
        rootLayout.addView(biometricLockOverlay, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        biometricLockOverlay.setVisibility(View.VISIBLE);
        updateLoginState.run();

    }

    private void recordLockDiagnostic(String event) {
        try {
            android.content.SharedPreferences prefs = getPreferences(MODE_PRIVATE);
            String old = prefs.getString("e24_lock_debug_events", "");
            String line = System.currentTimeMillis() + " | " + event;
            String[] rows = old.isEmpty() ? new String[0] : old.split("\\n");
            StringBuilder next = new StringBuilder();
            int start = Math.max(0, rows.length - 39);
            for (int i = start; i < rows.length; i++) {
                if (!rows[i].isEmpty()) next.append(rows[i]).append('\n');
            }
            next.append(line);
            prefs.edit().putString("e24_lock_debug_events", next.toString()).commit();
            Log.i("E24LockDebug", line);
        } catch (Exception error) {
            Log.w("E24LockDebug", "Could not persist diagnostic event", error);
        }
    }

    private String getLockDiagnosticsJson() {
        JSONObject report = new JSONObject();
        try {
            report.put("package", getPackageName());
            report.put("androidSdk", Build.VERSION.SDK_INT);
            report.put("appPinConfigured", hasAppPin());
            report.put("biometricAvailable", isBiometricLockAvailable());
            report.put("savedBiometricEnabled", getPreferences(MODE_PRIVATE).getBoolean(PREF_BIOMETRIC_LOCK, false));
            report.put("wasBackgrounded", getPreferences(MODE_PRIVATE).getBoolean(PREF_WAS_BACKGROUND, false));
            report.put("effectiveAppLockEnabled", isAppLockEnabled());
            report.put("shouldLockOnResume", shouldLockOnResume);
            report.put("biometricPromptShowing", biometricPromptShowing);
            report.put("events", getPreferences(MODE_PRIVATE).getString("e24_lock_debug_events", ""));
            report.put("capturedAt", System.currentTimeMillis());
        } catch (Exception error) {
            try { report.put("diagnosticError", error.getClass().getSimpleName() + ": " + error.getMessage()); }
            catch (Exception ignored) {}
        }
        return report.toString();
    }

    private boolean isBiometricLockAvailable() {
        try {
            return BiometricManager.from(this).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK)
                == BiometricManager.BIOMETRIC_SUCCESS;
        } catch (Exception ignored) { return false; }
    }

    private void showBiometricLock() {
        if (!getPreferences(MODE_PRIVATE).getBoolean(PREF_BIOMETRIC_LOCK, false)
                || rootLayout == null || webView == null) return;
        if (biometricLockOverlay != null && biometricLockOverlay.getVisibility() == View.VISIBLE
                && !biometricPromptShowing) return;
        shouldLockOnResume = true;
        if (biometricLockOverlay == null) {
            android.widget.LinearLayout panel = new android.widget.LinearLayout(this);
            panel.setOrientation(android.widget.LinearLayout.VERTICAL);
            panel.setGravity(Gravity.CENTER);
            panel.setPadding(32, 32, 32, 32);
            panel.setBackgroundColor(Color.rgb(248, 249, 250));
            android.widget.TextView title = new android.widget.TextView(this);
            title.setText("E24 Hisab লক করা আছে");
            title.setTextColor(Color.rgb(0, 96, 42));
            title.setTextSize(22);
            title.setGravity(Gravity.CENTER);
            title.setTypeface(null, android.graphics.Typeface.BOLD);
            android.widget.TextView subtitle = new android.widget.TextView(this);
            subtitle.setText("Fingerprint / Face Unlock দিয়ে প্রবেশ করুন");
            subtitle.setTextColor(Color.rgb(70, 80, 74));
            subtitle.setTextSize(14);
            subtitle.setGravity(Gravity.CENTER);
            subtitle.setPadding(0, 12, 0, 22);
            android.widget.Button unlock = new android.widget.Button(this);
            unlock.setText("আবার চেষ্টা করুন");
            unlock.setOnClickListener(v -> authenticateForAppUnlock());
            panel.addView(title);
            panel.addView(subtitle);
            panel.addView(unlock);
            biometricLockOverlay = panel;
            rootLayout.addView(biometricLockOverlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        }
        biometricLockOverlay.setVisibility(View.VISIBLE);
    }

    private void authenticateForAppUnlock() {
        if (biometricPromptShowing || biometricLockOverlay == null
                || !getPreferences(MODE_PRIVATE).getBoolean(PREF_BIOMETRIC_LOCK, false)) return;
        if (!isBiometricLockAvailable()) return;
        try {
            BiometricPrompt.PromptInfo.Builder builder = new BiometricPrompt.PromptInfo.Builder()
                .setTitle("E24 Hisab আনলক করুন")
                .setSubtitle("আপনার পরিচয় যাচাই করুন");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK
                    | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                builder.setDeviceCredentialAllowed(true);
            } else {
                builder.setNegativeButtonText("PIN / Password");
            }
            BiometricPrompt prompt = new BiometricPrompt(this, ContextCompat.getMainExecutor(this),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        biometricPromptShowing = false;
                        completeBiometricUnlock();
                    }
                    @Override
                    public void onAuthenticationError(int errorCode, CharSequence errString) {
                        biometricPromptShowing = false;
                        if (errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON) {
                            launchDeviceCredentialFallback();
                        } else if (biometricLockOverlay != null) {
                            biometricLockOverlay.setVisibility(View.VISIBLE);
                        }
                    }
                });
            activeBiometricPrompt = prompt;
            biometricPromptShowing = true;
            prompt.authenticate(builder.build());
        } catch (Exception error) {
            biometricPromptShowing = false;
            Log.e("E24Biometric", "Biometric prompt could not start", error);
        }
    }

    private void completeBiometricUnlock() {
        shouldLockOnResume = false;
        credentialFallbackInProgress = false;
        getPreferences(MODE_PRIVATE).edit().putBoolean(PREF_WAS_BACKGROUND, false).apply();
        if (biometricLockOverlay != null && rootLayout != null) {
            rootLayout.removeView(biometricLockOverlay);
            biometricLockOverlay = null;
        }
        // Restore the transparent status bar so the shared SVG remains continuous.
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            android.view.WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) controller.setSystemBarsAppearance(
                0, android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                getWindow().getDecorView().getSystemUiVisibility() & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }
        if (navigationBarBackground != null) navigationBarBackground.setBackgroundColor(Color.rgb(237, 243, 239));
        getWindow().setNavigationBarColor(Color.rgb(237, 243, 239));
    }

    private void launchDeviceCredentialFallback() {
        try {
            android.app.KeyguardManager keyguard = (android.app.KeyguardManager)
                getSystemService(Context.KEYGUARD_SERVICE);
            if (keyguard == null || !keyguard.isDeviceSecure()) {
                if (webView != null) webView.evaluateJavascript(
                    "if(typeof showToast==='function')showToast('ফোনে PIN / Password সেট করা নেই।')", null);
                return;
            }
            Intent credentialIntent = keyguard.createConfirmDeviceCredentialIntent(
                "E24 Hisab আনলক করুন", "ফোনের PIN / Pattern / Password দিন");
            if (credentialIntent == null) return;
            credentialFallbackInProgress = true;
            skipNextBackgroundLock = true;
            startActivityForResult(credentialIntent, REQUEST_DEVICE_CREDENTIAL);
        } catch (Exception error) {
            credentialFallbackInProgress = false;
            skipNextBackgroundLock = false;
            Log.e("E24Biometric", "Device credential fallback unavailable", error);
        }
    }

    private boolean isAppLockEnabled() {
        // Never show a PIN lock when biometric unlock is unavailable on this device.
        // Keep the native lock gate consistent with the Settings checkbox.
        return hasAppPin()
            && isBiometricLockAvailable()
            && getPreferences(MODE_PRIVATE).getBoolean(PREF_BIOMETRIC_LOCK, false);
    }

    private void clearDisabledAppLockState() {
        shouldLockOnResume = false;
        getPreferences(MODE_PRIVATE).edit()
            .putBoolean(PREF_WAS_BACKGROUND, false)
            .apply();
        if (activeBiometricPrompt != null) {
            try { activeBiometricPrompt.cancelAuthentication(); } catch (Exception ignored) { }
            activeBiometricPrompt = null;
        }
        biometricPromptShowing = false;
        if (biometricLockOverlay != null && rootLayout != null) {
            rootLayout.removeView(biometricLockOverlay);
            biometricLockOverlay = null;
        }
    }

    private void setBiometricLockEnabled(boolean enabled) {
        recordLockDiagnostic("setBiometricLockEnabled requested=" + enabled
            + "; hasPin=" + hasAppPin() + "; biometricAvailable=" + isBiometricLockAvailable());
        if (enabled && !hasAppPin()) {
            recordLockDiagnostic("enable rejected: App PIN missing");
            if (webView != null) webView.post(() -> webView.evaluateJavascript(
                "if(typeof showToast==='function')showToast('Fingerprint চালু করার আগে ৪ সংখ্যার App PIN সেট করুন।')", null));
            return;
        }
        if (!enabled) {
            // Persist OFF before cleaning up any pending native lock UI.
            getPreferences(MODE_PRIVATE).edit()
                .putBoolean(PREF_BIOMETRIC_LOCK, false)
                .putBoolean(PREF_WAS_BACKGROUND, false)
                .commit();
            clearDisabledAppLockState();
            return;
        }
        if (enabled && !isBiometricLockAvailable()) {
            recordLockDiagnostic("enable rejected: biometric unavailable");
            if (webView != null) webView.post(() -> webView.evaluateJavascript(
                "if(typeof showToast==='function')showToast('এই ফোনে Biometric Unlock সেটআপ নেই। আগে Fingerprint বা Face Unlock সেট করুন।')", null));
            return;
        }
        boolean saved = getPreferences(MODE_PRIVATE).edit().putBoolean(PREF_BIOMETRIC_LOCK, enabled)
            .putBoolean(PREF_WAS_BACKGROUND, false).commit();
        shouldLockOnResume = false;
        recordLockDiagnostic("enable saved=" + saved + "; persisted="
            + getPreferences(MODE_PRIVATE).getBoolean(PREF_BIOMETRIC_LOCK, false));
    }

    public static class AndroidBiometricLockBridge {
        private final MainActivity activity;
        AndroidBiometricLockBridge(MainActivity activity) { this.activity = activity; }
        @JavascriptInterface public boolean isAvailable() { boolean value = activity.isBiometricLockAvailable(); activity.recordLockDiagnostic("JS bridge isAvailable=" + value); return value; }
        @JavascriptInterface public boolean hasPin() { boolean value = activity.hasAppPin(); activity.recordLockDiagnostic("JS bridge hasPin=" + value); return value; }
        @JavascriptInterface public String getDiagnostics() { return activity.getLockDiagnosticsJson(); }
        @JavascriptInterface public void setupPin() { activity.runOnUiThread(activity::setupAppPin); }
        @JavascriptInterface public boolean isEnabled() {
            return activity.getPreferences(MODE_PRIVATE).getBoolean(PREF_BIOMETRIC_LOCK, false);
        }
        @JavascriptInterface public void setEnabled(boolean enabled) {
            activity.recordLockDiagnostic("JS bridge setEnabled requested=" + enabled);
            if (!enabled) {
                // Persist OFF immediately on the JavaScript bridge thread. Do not
                // leave a window where Android can recreate the biometric control
                // before the UI-thread cleanup has run.
                activity.getPreferences(MODE_PRIVATE).edit()
                    .putBoolean(PREF_BIOMETRIC_LOCK, false)
                    .putBoolean(PREF_WAS_BACKGROUND, false)
                    .commit();
            }
            activity.runOnUiThread(() -> activity.setBiometricLockEnabled(enabled));
        }
    }

    private void checkForAppUpdate(boolean showUpToDate) {
        if (updateCheckInProgress) return;
        updateCheckInProgress = true;
        lastUpdateCheckAt = System.currentTimeMillis();
        updateExecutor.execute(() -> {
            try {
                JSONObject manifest = fetchUpdateManifest();
                String latestVersion = manifest.getString("version");
                String tag = manifest.getString("tag");
                String downloadUrl = manifest.getString("download_url");
                String expectedHash = manifest.getString("sha256");

                PackageInfo installed = getPackageManager().getPackageInfo(getPackageName(), 0);
                if (compareVersions(latestVersion, installed.versionName == null ? "0" : installed.versionName) <= 0) {
                    if (showUpToDate) runOnUiThread(() -> showUpdateMessage("আপনার E24 Hisab সর্বশেষ সংস্করণে আছে।"));
                    return;
                }

                runOnUiThread(() -> new AlertDialog.Builder(this)
                    .setTitle("E24 Hisab আপডেট")
                    .setMessage("নতুন সংস্করণ " + latestVersion + " পাওয়া গেছে। এখন ডাউনলোড করে ইনস্টল করবেন?")
                    .setNegativeButton("পরে", (dialog, which) -> dialog.dismiss())
                    .setPositiveButton("আপডেট", (dialog, which) -> downloadAndInstallUpdate(downloadUrl, expectedHash, latestVersion))
                    .show());
            } catch (Exception e) {
                Log.w("E24Updater", "Update check failed", e);
                String reason = safeDiagnosticText(String.valueOf(e.getMessage()));
                if (showUpToDate) {
                    runOnUiThread(() -> showUpdateMessage("আপডেট চেক করা যায়নি। আবার চেষ্টা করুন।\\nকারণ: " + reason));
                } else if (updateRetryCount < 3) {
                    updateRetryCount++;
                    long retryDelay = 20000L * updateRetryCount;
                    new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(
                        () -> checkForAppUpdate(false), retryDelay
                    );
                }
            } finally {
                updateCheckInProgress = false;
            }
        });
    }

    private JSONObject fetchUpdateManifest() throws Exception {
        String[] manifestUrls = new String[] {
            "https://raw.githubusercontent.com/mainulsm37/E24-Hisab-Move/main/docs/update.json",
            "https://mainulsm37.github.io/E24-Hisab-Move/update.json"
        };
        Exception lastError = null;
        for (String manifestUrl : manifestUrls) {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(manifestUrl).openConnection();
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(12000);
                connection.setReadTimeout(15000);
                connection.setInstanceFollowRedirects(true);
                connection.setRequestProperty("Accept", "application/json");
                connection.setRequestProperty("Cache-Control", "no-cache");
                connection.setRequestProperty("User-Agent", "E24-Hisab-Android-Updater");
                int responseCode = connection.getResponseCode();
                if (responseCode != HttpURLConnection.HTTP_OK) {
                    throw new IllegalStateException("Update manifest HTTP " + responseCode);
                }

                StringBuilder body = new StringBuilder();
                try (InputStream input = new BufferedInputStream(connection.getInputStream())) {
                    byte[] buffer = new byte[4096];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (body.length() + count > 32768) {
                            throw new IllegalStateException("Update manifest too large");
                        }
                        body.append(new String(buffer, 0, count, StandardCharsets.UTF_8));
                    }
                }

                JSONObject manifest = new JSONObject(body.toString());
                String version = manifest.optString("version", "");
                String tag = manifest.optString("tag", "");
                String downloadUrl = manifest.optString("download_url", "");
                String sha256 = manifest.optString("sha256", "");
                if (!version.matches("[0-9]+(?:\\.[0-9]+)+")
                        || !tag.equals("v" + version)
                        || !sha256.matches("[a-fA-F0-9]{64}")) {
                    throw new SecurityException("Invalid update manifest");
                }
                String trustedDownloadUrl = "https://github.com/mainulsm37/E24-Hisab-Move/releases/download/"
                    + tag + "/app-release.apk";
                if (!trustedDownloadUrl.equals(downloadUrl)) {
                    throw new SecurityException("Untrusted update download URL");
                }
                return manifest;
            } catch (Exception e) {
                lastError = e;
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
        if (lastError != null) throw lastError;
        throw new IllegalStateException("Update manifest unavailable");
    }

    private int compareVersions(String left, String right) {
        String[] a = left.split("\\.");
        String[] b = right.split("\\.");
        int length = Math.max(a.length, b.length);
        for (int i = 0; i < length; i++) {
            int av = i < a.length ? parseVersionPart(a[i]) : 0;
            int bv = i < b.length ? parseVersionPart(b[i]) : 0;
            if (av != bv) return Integer.compare(av, bv);
        }
        return 0;
    }

    private int parseVersionPart(String value) {
        String digits = value.replaceAll("[^0-9].*$", "");
        try { return digits.isEmpty() ? 0 : Integer.parseInt(digits); }
        catch (NumberFormatException ignored) { return 0; }
    }

    private void downloadAndInstallUpdate(String downloadUrl, String expectedHash, String expectedVersion) {
        updateExecutor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(downloadUrl).openConnection();
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(30000);
                connection.setInstanceFollowRedirects(true);
                connection.setRequestProperty("User-Agent", "E24-Hisab-Android-Updater");
                File updateDir = new File(getCacheDir(), "updates");
                if (!updateDir.exists() && !updateDir.mkdirs()) throw new IllegalStateException("Cannot create update folder");
                File apk = new File(updateDir, "e24-update.apk");
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream input = new BufferedInputStream(connection.getInputStream());
                     FileOutputStream output = new FileOutputStream(apk)) {
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        digest.update(buffer, 0, count);
                        output.write(buffer, 0, count);
                    }
                    output.flush();
                }
                StringBuilder actual = new StringBuilder();
                for (byte value : digest.digest()) actual.append(String.format(java.util.Locale.US, "%02x", value & 0xff));
                if (expectedHash != null && !expectedHash.isEmpty() && !expectedHash.equals(actual.toString())) {
                    apk.delete();
                    throw new SecurityException("Downloaded APK checksum mismatch");
                }
                if (!apk.isFile() || apk.length() == 0) throw new IllegalStateException("Empty APK");
                PackageInfo archive = getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), 0);
                if (archive == null || !getPackageName().equals(archive.packageName)
                        || !expectedVersion.equals(archive.versionName)) {
                    apk.delete();
                    throw new SecurityException("Downloaded APK identity/version mismatch");
                }
                pendingUpdateApk = apk;
                runOnUiThread(this::installPendingUpdate);
            } catch (Exception e) {
                Log.e("E24Updater", "APK download failed", e);
                runOnUiThread(() -> showUpdateMessage("আপডেট ডাউনলোড করা যায়নি। আবার চেষ্টা করুন।"));
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    private void installPendingUpdate() {
        if (pendingUpdateApk == null || !pendingUpdateApk.isFile()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getPackageName()));
            startActivityForResult(settings, REQUEST_INSTALL_PERMISSION);
            return;
        }
        try {
            Uri apkUri = FileProvider.getUriForFile(this, getPackageName() + ".provider", pendingUpdateApk);
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(apkUri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            install.setClipData(android.content.ClipData.newUri(getContentResolver(), "E24 update", apkUri));
            startActivity(install);
        } catch (Exception e) {
            Log.e("E24Updater", "Cannot launch package installer", e);
            showUpdateMessage("ইনস্টলার খোলা যায়নি। আবার চেষ্টা করুন।");
        }
    }

    private void showUpdateMessage(String message) {
        if (!isFinishing()) new AlertDialog.Builder(this).setMessage(message).setPositiveButton("ঠিক আছে", null).show();
    }

    public static class AndroidAppUpdateBridge {
        private final MainActivity activity;
        AndroidAppUpdateBridge(MainActivity activity) { this.activity = activity; }
        @JavascriptInterface
        public void checkForUpdate() {
            activity.runOnUiThread(() -> activity.checkForAppUpdate(true));
        }
        @JavascriptInterface
        public void checkForUpdateAfterLogin() {
            activity.runOnUiThread(() -> activity.checkForAppUpdate(false));
        }
    }

    private boolean compressTransactionCameraImage(Uri imageUri) {
        if (imageUri == null) return false;
        Bitmap decoded = null;
        Bitmap oriented = null;
        try {
            android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (InputStream input = getContentResolver().openInputStream(imageUri)) {
                if (input == null) return false;
                BitmapFactory.decodeStream(input, null, bounds);
            }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return false;

            int sample = 1;
            while (Math.max(bounds.outWidth / sample, bounds.outHeight / sample) > 640) sample *= 2;
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inSampleSize = sample;
            options.inPreferredConfig = Bitmap.Config.RGB_565;
            try (InputStream input = getContentResolver().openInputStream(imageUri)) {
                if (input == null) return false;
                decoded = BitmapFactory.decodeStream(input, null, options);
            }
            if (decoded == null) return false;

            int rotation = 0;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                try (InputStream exifInput = getContentResolver().openInputStream(imageUri)) {
                    if (exifInput != null) {
                        int orientation = new ExifInterface(exifInput).getAttributeInt(
                            ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL
                        );
                        if (orientation == ExifInterface.ORIENTATION_ROTATE_90) rotation = 90;
                        else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) rotation = 180;
                        else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) rotation = 270;
                    }
                } catch (Exception ignored) { }
            }
            if (rotation != 0) {
                Matrix matrix = new Matrix();
                matrix.postRotate(rotation);
                oriented = Bitmap.createBitmap(decoded, 0, 0, decoded.getWidth(), decoded.getHeight(), matrix, true);
            } else {
                oriented = decoded;
            }

            try (OutputStream output = getContentResolver().openOutputStream(imageUri, "wt")) {
                if (output == null || !oriented.compress(Bitmap.CompressFormat.JPEG, 65, output)) return false;
                output.flush();
            }
            return true;
        } catch (Exception e) {
            android.util.Log.w("E24Hisab", "Camera image compression skipped", e);
            return false;
        } finally {
            if (oriented != null && oriented != decoded) oriented.recycle();
            if (decoded != null && !decoded.isRecycled()) decoded.recycle();
        }
    }

    private void openTransactionImagePicker() {
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, "e24-transaction-" + System.currentTimeMillis() + ".jpg");
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/E24 Hisab");
            }
            transactionCameraUri = getContentResolver().insert(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values
            );

            Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            if (transactionCameraUri != null) {
                camera.putExtra(MediaStore.EXTRA_OUTPUT, transactionCameraUri);
                camera.setClipData(android.content.ClipData.newRawUri("", transactionCameraUri));
                camera.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            }

            Intent gallery = new Intent(Intent.ACTION_GET_CONTENT);
            gallery.setType("image/*");
            gallery.addCategory(Intent.CATEGORY_OPENABLE);
            Intent chooser = Intent.createChooser(gallery, "ছবি নির্বাচন করুন");
            if (camera.resolveActivity(getPackageManager()) != null) {
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] { camera });
            }
            skipNextBackgroundLock = true;
            startActivityForResult(chooser, REQUEST_TRANSACTION_IMAGE);
        } catch (Exception e) {
            skipNextBackgroundLock = false;
            if (transactionCameraUri != null) {
                getContentResolver().delete(transactionCameraUri, null, null);
                transactionCameraUri = null;
            }
            if (transactionImageCallback != null) {
                transactionImageCallback.onReceiveValue(null);
                transactionImageCallback = null;
            }
            if (webView != null) webView.evaluateJavascript("showToast('ক্যামেরা বা গ্যালারি খোলা যায়নি')", null);
        }
    }

    private void openPhoneBook(String target) {
        try {
            pendingContactTarget = "supplier".equals(target) ? "supplier" : "sms".equals(target) ? "sms" : "customer";
            Intent intent = new Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI);
            skipNextBackgroundLock = true;
            startActivityForResult(intent, REQUEST_PICK_PHONE);
        } catch (Exception e) {
            skipNextBackgroundLock = false;
            pendingContactTarget = null;
            if (webView != null) webView.evaluateJavascript("showToast('ফোনবুক খোলা যায়নি')", null);
        }
    }

    private void createBackupFile(String json, String filename) {
        pendingBackupJson = json;
        try {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/json");
            intent.putExtra(Intent.EXTRA_TITLE, filename);
            skipNextBackgroundLock = true;
            startActivityForResult(intent, REQUEST_SAVE_BACKUP);
        } catch (Exception e) {
            skipNextBackgroundLock = false;
            pendingBackupJson = null;
            if (webView != null) webView.evaluateJavascript("showToast('Backup সংরক্ষণের জায়গা খোলা যায়নি')", null);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_CAMERA_PERMISSION) return;
        PermissionRequest pending = pendingCameraPermissionRequest;
        pendingCameraPermissionRequest = null;
        if (pending == null) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            pending.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
        } else {
            pending.deny();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_TRANSACTION_IMAGE || requestCode == REQUEST_PICK_PHONE
                || requestCode == REQUEST_SAVE_BACKUP || requestCode == REQUEST_DEVICE_CREDENTIAL) {
            skipNextBackgroundLock = false;
        }
        if (requestCode == REQUEST_DEVICE_CREDENTIAL) {
            credentialFallbackInProgress = false;
            if (resultCode == RESULT_OK) completeBiometricUnlock();
            else if (biometricLockOverlay != null) biometricLockOverlay.setVisibility(View.VISIBLE);
            return;
        }
        if (requestCode == REQUEST_INSTALL_PERMISSION) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls()) installPendingUpdate();
            else showUpdateMessage("আপডেট ইনস্টল করতে এই অ্যাপের জন্য Install unknown apps অনুমতি চালু করতে হবে।");
            return;
        }
        if (requestCode == REQUEST_TRANSACTION_IMAGE) {
            Uri selected = resultCode == RESULT_OK && data != null ? data.getData() : null;
            if (selected == null && resultCode == RESULT_OK) selected = transactionCameraUri;
            // Downsample camera output natively before WebView receives it; full-resolution
            // camera JPEGs can exhaust memory on lower-RAM Android phones.
            if (selected != null && selected.equals(transactionCameraUri)) {
                compressTransactionCameraImage(selected);
            }
            if (transactionImageCallback != null) {
                transactionImageCallback.onReceiveValue(
                    selected == null ? null : new Uri[] { selected }
                );
                transactionImageCallback = null;
            }
            if (transactionCameraUri != null && !transactionCameraUri.equals(selected)) {
                getContentResolver().delete(transactionCameraUri, null, null);
            }
            transactionCameraUri = null;
            return;
        }
        if (requestCode == REQUEST_SAVE_BACKUP) {
            String json = pendingBackupJson;
            pendingBackupJson = null;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                if (webView != null) webView.evaluateJavascript("showToast('Backup সংরক্ষণ বাতিল হয়েছে')", null);
                return;
            }
            try (OutputStream output = getContentResolver().openOutputStream(data.getData())) {
                if (output == null || json == null) throw new IllegalStateException("Backup output unavailable");
                output.write(json.getBytes(StandardCharsets.UTF_8));
                output.flush();
                if (webView != null) webView.evaluateJavascript("showToast('Backup ফাইল সফলভাবে সংরক্ষিত হয়েছে')", null);
            } catch (Exception e) {
                if (webView != null) webView.evaluateJavascript("showToast('Backup ফাইল সংরক্ষণ করা যায়নি')", null);
            }
            return;
        }
        if (requestCode != REQUEST_PICK_PHONE || resultCode != RESULT_OK || data == null) return;
        Uri contactUri = data.getData();
        if (contactUri == null) return;
        String name = "";
        String phone = "";
        Cursor cursor = null;
        try {
            cursor = getContentResolver().query(
                contactUri,
                new String[] {
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                null, null, null
            );
            if (cursor != null && cursor.moveToFirst()) {
                int nameIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int phoneIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                if (nameIndex >= 0) name = cursor.getString(nameIndex);
                if (phoneIndex >= 0) phone = cursor.getString(phoneIndex);
            }
        } catch (Exception e) {
            if (webView != null) webView.evaluateJavascript("showToast('কন্টাক্ট পড়া যায়নি')", null);
            return;
        } finally {
            if (cursor != null) cursor.close();
        }
        pendingContactName = name;
        pendingContactPhone = phone;
        if (pendingContactTarget == null) pendingContactTarget = "customer";
        dispatchPendingPhoneBookContact();
    }

    private void dispatchPendingPhoneBookContact() {
        if (webView == null || pendingContactName == null || pendingContactPhone == null) return;
        final String pickedName = pendingContactName;
        final String pickedPhone = pendingContactPhone;
        final String pickedTarget = pendingContactTarget == null ? "customer" : pendingContactTarget;
        webView.post(() -> webView.evaluateJavascript(
            "(function(){var n=" + JSONObject.quote(pickedName) + ",p=" + JSONObject.quote(pickedPhone) + ",t=" + JSONObject.quote(pickedTarget) + ";" +
            "var fn=t==='supplier'?window.e24SetSupplierPhoneBookContact:t==='sms'?window.e24SetPhoneBookContact:window.e24SetCustomerPhoneBookContact;" +
            "if(typeof fn==='function'){var ok=fn(n,p);return ok!==false;}return false;})()",
            value -> {
                if ("true".equals(value)) {
                    pendingContactName = null;
                    pendingContactPhone = null;
                    pendingContactTarget = null;
                }
            }
        ));
    }

    public static class AndroidPushBridge {
        private final MainActivity activity;
        AndroidPushBridge(MainActivity activity) { this.activity = activity; }

        @JavascriptInterface
        public void requestPermission() {
            activity.runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33
                    && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    activity.requestPermissions(
                        new String[] { Manifest.permission.POST_NOTIFICATIONS }, 2405
                    );
                }
            });
        }
    }

    public static class AndroidStatusBarBridge {
        private final MainActivity activity;
        AndroidStatusBarBridge(MainActivity activity) { this.activity = activity; }
        @JavascriptInterface
        public void setColor(String overlayColor, String windowColor) {
            activity.runOnUiThread(() -> {
                try {
                    int parsedOverlayColor = Color.parseColor(overlayColor);
                    int parsedWindowColor = Color.parseColor(windowColor);
                    if (activity.statusBarBackground != null) {
                        activity.statusBarBackground.setBackgroundColor(parsedOverlayColor);
                    }
                    activity.getWindow().setStatusBarColor(parsedWindowColor);
                } catch (IllegalArgumentException ignored) {
                    // Ignore invalid colors from the WebView.
                }
            });
        }
    }

    public static class AndroidNavBarBridge {
        private final MainActivity activity;
        AndroidNavBarBridge(MainActivity activity) { this.activity = activity; }
        @JavascriptInterface
        public void setColor(String color) {
            activity.runOnUiThread(() -> {
                try {
                    int parsedColor = Color.parseColor(color);
                    if (activity.navigationBarBackground != null) {
                        activity.navigationBarBackground.setBackgroundColor(parsedColor);
                    }
                    Window window = activity.getWindow();
                    window.setNavigationBarColor(parsedColor);
                    boolean lightIcons = (Color.red(parsedColor) * 299
                        + Color.green(parsedColor) * 587
                        + Color.blue(parsedColor) * 114) / 1000 > 150;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        android.view.WindowInsetsController controller = window.getInsetsController();
                        if (controller != null) {
                            int appearance = lightIcons
                                ? android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS : 0;
                            controller.setSystemBarsAppearance(
                                appearance,
                                android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                            );
                        }
                    } else {
                        View decor = window.getDecorView();
                        int flags = decor.getSystemUiVisibility();
                        if (lightIcons) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                        else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                        decor.setSystemUiVisibility(flags);
                    }
                } catch (IllegalArgumentException ignored) {
                    // Ignore invalid colors from the WebView.
                }
            });
        }
    }

    public static class AndroidBackupBridge {
        private final MainActivity activity;
        AndroidBackupBridge(MainActivity activity) { this.activity = activity; }
        @JavascriptInterface
        public void saveBackup(String json, String filename) {
            activity.runOnUiThread(() -> activity.createBackupFile(json, filename));
        }
    }

    public static class AndroidContactsBridge {
        private final MainActivity activity;
        AndroidContactsBridge(MainActivity activity) { this.activity = activity; }
        @JavascriptInterface
        public void pickPhoneNumber(String target) {
            activity.runOnUiThread(() -> activity.openPhoneBook(target));
        }
    }

    public static class AndroidShareBridge {
        private final Activity activity;
        AndroidShareBridge(Activity activity) { this.activity = activity; }

        @JavascriptInterface
        public void copyText(String text, String message) {
            final String safeText = text == null ? "" : text;
            final String safeMessage = message == null || message.trim().isEmpty() ? "কপি হয়েছে" : message;
            activity.runOnUiThread(() -> {
                try {
                    android.content.ClipboardManager clipboard =
                        (android.content.ClipboardManager) activity.getSystemService(Activity.CLIPBOARD_SERVICE);
                    if (clipboard == null) throw new IllegalStateException("Clipboard unavailable");
                    clipboard.setPrimaryClip(android.content.ClipData.newPlainText("E24 Hisab", safeText));
                    android.widget.Toast.makeText(activity, safeMessage, android.widget.Toast.LENGTH_SHORT).show();
                } catch (Exception error) {
                    android.widget.Toast.makeText(activity, "কপি করা যায়নি", android.widget.Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void shareText(String title, String text) {
            shareToApp("share", title, text, "");
        }

        @JavascriptInterface
        public void shareToApp(String target, String title, String text, String phone) {
            final String safeTarget = target == null ? "" : target.trim().toLowerCase(java.util.Locale.ROOT);
            final String safeTitle = title == null || title.trim().isEmpty() ? "E24 Hisab" : title;
            final String safeText = text == null ? "" : text;
            final String safePhone = phone == null ? "" : phone.replaceAll("[^0-9+]", "");
            activity.runOnUiThread(() -> {
                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType("text/plain");
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, safeTitle);
                sendIntent.putExtra(Intent.EXTRA_TITLE, safeTitle);
                sendIntent.putExtra(Intent.EXTRA_TEXT, safeText);
                try {
                    if ("sms".equals(safeTarget)) {
                        Uri smsUri = Uri.parse("smsto:" + safePhone + "?body=" + Uri.encode(safeText));
                        Intent smsIntent = new Intent(Intent.ACTION_SENDTO, smsUri);
                        smsIntent.putExtra("sms_body", safeText);
                        smsIntent.putExtra(Intent.EXTRA_TEXT, safeText);
                        activity.startActivity(smsIntent);
                        return;
                    }
                    if ("whatsapp".equals(safeTarget)) sendIntent.setPackage("com.whatsapp");
                    else if ("messenger".equals(safeTarget)) sendIntent.setPackage("com.facebook.orca");
                    if ("share".equals(safeTarget)) {
                        activity.startActivity(Intent.createChooser(sendIntent, "শেয়ার করুন"));
                    } else {
                        try {
                            activity.startActivity(sendIntent);
                        } catch (Exception noTargetApp) {
                            // If the requested app is unavailable, show Android's chooser instead.
                            activity.startActivity(Intent.createChooser(
                                new Intent(Intent.ACTION_SEND).setType("text/plain")
                                    .putExtra(Intent.EXTRA_TEXT, safeText),
                                "অন্য অ্যাপে শেয়ার করুন"
                            ));
                        }
                    }
                } catch (Exception error) {
                    android.widget.Toast.makeText(activity, "শেয়ার অপশন খোলা যায়নি", android.widget.Toast.LENGTH_SHORT).show();
                }
            });
        }
    }

    public static class AndroidPrintBridge {
        private final Activity activity;
        private final WebView webView;
        AndroidPrintBridge(Activity activity, WebView webView) {
            this.activity = activity;
            this.webView = webView;
        }
        @JavascriptInterface
        public void printLedger() {
            activity.runOnUiThread(() -> {
                PrintManager printManager = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
                if (printManager != null) {
                    PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter("E24-Hisab-Khata");
                    printManager.print("E24 Hisab - Khata", adapter, null);
                }
            });
        }

        @JavascriptInterface
        public void printReport() {
            activity.runOnUiThread(() -> {
                PrintManager printManager = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
                if (printManager != null) {
                    PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter("E24-Hisab-Report");
                    printManager.print("E24 Hisab - Report", adapter, null);
                }
            });
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView != null) {
            if (!isTrustedAppAsset(Uri.parse(webView.getUrl())) && webView.canGoBack()) {
                webView.goBack();
                return;
            }
            webView.evaluateJavascript(
                "(function(){var active=document.querySelector('.app-page.active-page');" +
                "if(active && active.id === 'page-14'){if(window.e24HandleHeaderBack)window.e24HandleHeaderBack();return 'handled';}" +
                "var customerModal=document.getElementById('page-14');" +
                "if(customerModal && customerModal.classList.contains('show')){history.back();return 'handled';}" +
                "if(active && active.id !== 'page-1'){switchPage('1');return 'handled';}" +
                "return 'home';})()",
                value -> { if ("\"home\"".equals(value)) finish(); }
            );
        } else {
            super.onBackPressed();
        }
    }
}
