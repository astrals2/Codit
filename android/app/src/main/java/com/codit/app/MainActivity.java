package com.codit.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.drawable.ColorDrawable;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.WindowMetrics;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.activity.EdgeToEdge;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.json.JSONObject;

/**
 * Atividade principal (Capacitor) em modo edge-to-edge.
 *
 * Expõe `window.CoditNative` para:
 * - Safe-area CSS e teclado IME;
 * - Projeção de tela `MediaProjection` (`ScreenCaptureService`);
 * - Salvamento de arquivos pelo seletor do sistema (`saveFile`);
 * - Sessão nativa Supabase (`NativeSessionStore`) para `RemoteInput` em background;
 * - Notificações ricas com avatar circular e chamada ativa persistente (`CallForegroundService`).
 */
public class MainActivity extends BridgeActivity {
    public static final String HIGH_PRIORITY_CHANNEL_ID =
        CoditNotificationHelper.HIGH_PRIORITY_CHANNEL_ID;
    public static final String ACTION_OPEN_FROM_NOTIFICATION =
        "com.codit.app.action.OPEN_FROM_NOTIFICATION";
    public static final String ACTION_CALL_RETURN =
        "com.codit.app.action.CALL_RETURN";
    public static final String EXTRA_INTERNAL_INTENT_TOKEN =
        "codit_internal_intent_token";
    private static final String INTERNAL_INTENT_PREFS = "codit_internal_intents";
    private static final String KEY_INTERNAL_INTENT_SECRET = "secret";
    private static String internalIntentSecret;
    private static final String ANDROID_WEBVIEW_CSP =
        "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net/pyodide/v0.27.4/full/; " +
        "worker-src 'self' blob:; " +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob: https://yirtthdqdttxufoxvvml.supabase.co https://*.googleusercontent.com https://*.giphy.com https://media.tenor.com https://c.tenor.com https://avatars.githubusercontent.com; " +
        "font-src 'self' data:; " +
        "media-src 'self' blob: https://yirtthdqdttxufoxvvml.supabase.co; " +
        "connect-src 'self' https://yirtthdqdttxufoxvvml.supabase.co wss://yirtthdqdttxufoxvvml.supabase.co https://cdn.jsdelivr.net/pyodide/v0.27.4/full/ https://api.github.com https://github.com https://release-assets.githubusercontent.com https://objects.githubusercontent.com; " +
        "frame-src 'self' https://codit-sandbox.vercel.app; " +
        "object-src 'none'; " +
        "base-uri 'self'; " +
        "form-action 'self'";

    public static void signInternalIntent(@NonNull Context context, @NonNull Intent intent) {
        intent.putExtra(EXTRA_INTERNAL_INTENT_TOKEN, internalIntentSecret(context));
    }

    /** Fica gravado: o aviso continua na barra depois que o processo que o criou morre. */
    private static synchronized String internalIntentSecret(@NonNull Context context) {
        if (internalIntentSecret == null) {
            SharedPreferences prefs = context
                .getApplicationContext()
                .getSharedPreferences(INTERNAL_INTENT_PREFS, Context.MODE_PRIVATE);
            String saved = prefs.getString(KEY_INTERNAL_INTENT_SECRET, null);
            if (saved == null) {
                saved = UUID.randomUUID().toString();
                prefs.edit().putString(KEY_INTERNAL_INTENT_SECRET, saved).commit();
            }
            internalIntentSecret = saved;
        }
        return internalIntentSecret;
    }

    // Mesmos valores de --background em src/app/globals.css (claro / escuro).
    private static final int LIGHT_BACKGROUND = Color.parseColor("#F8F7FC");
    private static final int DARK_BACKGROUND = Color.parseColor("#0B0A16");

    private static volatile WeakReference<MainActivity> activeInstanceRef =
        new WeakReference<>(null);
    private static volatile boolean appInForeground = false;
    private static volatile String pendingNavigationHref = null;
    /** "Atender" tocado antes de a página existir (`consumePendingCallAnswer`). */
    private static volatile String pendingCallAnswer = null;
    private static volatile long pendingCallAnswerExpiresAtMs = 0L;
    /** O Capacitor reentrega o intent original dentro do próprio `onCreate`. */
    private boolean isRestoring = false;

    private volatile int insetTop = 0;
    private volatile int insetRight = 0;
    private volatile int insetBottom = 0;
    private volatile int insetLeft = 0;

    private static final class WebPermissionRequest {
        final String[] permissions;
        final CoditWebChromeClient.RuntimePermissionCallback callback;

        WebPermissionRequest(
            String[] permissions,
            CoditWebChromeClient.RuntimePermissionCallback callback
        ) {
            this.permissions = permissions;
            this.callback = callback;
        }
    }

    /** O Android responde vazio a um segundo pedido feito com o primeiro na tela. */
    private final ArrayDeque<WebPermissionRequest> webPermissionQueue = new ArrayDeque<>();

    private final ActivityResultLauncher<String[]> webPermissionLauncher =
        registerForActivityResult(
            new ActivityResultContracts.RequestMultiplePermissions(),
            (Map<String, Boolean> grantMap) -> {
                WebPermissionRequest answered = webPermissionQueue.poll();
                if (answered != null) {
                    answered.callback.onResult(grantMap);
                }
                launchNextWebPermission();
            }
        );

    private void requestWebPermissions(
        String[] permissions,
        CoditWebChromeClient.RuntimePermissionCallback callback
    ) {
        webPermissionQueue.add(new WebPermissionRequest(permissions, callback));
        if (webPermissionQueue.size() == 1) {
            launchNextWebPermission();
        }
    }

    private void launchNextWebPermission() {
        WebPermissionRequest next = webPermissionQueue.peek();
        if (next != null) {
            webPermissionLauncher.launch(next.permissions);
        }
    }

    private final ActivityResultLauncher<Intent> screenCaptureLauncher =
        registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            this::handleScreenCaptureResult
        );

    private String pendingSaveRequestId;
    private byte[] pendingSaveBytes;

    private final ActivityResultLauncher<Intent> saveFileLauncher =
        registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            this::handleSaveFileResult
        );

    private final ScreenCaptureService.Listener screenCaptureListener =
        new ScreenCaptureService.Listener() {
            @Override
            public void onStarted(int width, int height) {
                dispatchWindowEvent(
                    "codit:native-screen-started",
                    String.format(Locale.US, "{\"width\":%d,\"height\":%d}", width, height)
                );
            }

            @Override
            public void onStopped() {
                dispatchWindowEvent("codit:native-screen-stopped", "null");
            }

            @Override
            public void onError(String message) {
                String safeJson = JSONObject.quote(
                    message != null ? message : "Erro no compartilhamento de tela."
                );
                dispatchWindowEvent(
                    "codit:native-screen-error",
                    String.format(Locale.US, "{\"message\":%s}", safeJson)
                );
            }
        };

    public static boolean isAppInForeground() {
        return appInForeground;
    }

    public static void dispatchCallActionFromReceiver(
        @NonNull String action,
        @NonNull String conversationId
    ) {
        MainActivity instance = activeInstanceRef.get();
        if (instance == null) {
            return;
        }
        String payload = String.format(
            Locale.US,
            "{\"action\":%s,\"conversationId\":%s}",
            JSONObject.quote(action),
            JSONObject.quote(conversationId)
        );
        instance.dispatchWindowEvent("codit:native-call-action", payload);
    }

    public static void notifyDirectReplySyncedFromReceiver(
        @NonNull String conversationId,
        @NonNull String content
    ) {
        MainActivity instance = activeInstanceRef.get();
        if (instance == null) {
            return;
        }
        String payload = String.format(
            Locale.US,
            "{\"conversationId\":%s,\"content\":%s,\"sentViaRest\":true}",
            JSONObject.quote(conversationId),
            JSONObject.quote(content)
        );
        instance.dispatchWindowEvent("codit:native-reply-sent", payload);
    }

    public static boolean dispatchDirectReplyToWebViewFromReceiver(
        @NonNull String conversationId,
        @NonNull String content
    ) {
        MainActivity instance = activeInstanceRef.get();
        if (instance == null || instance.getBridge() == null || instance.getBridge().getWebView() == null) {
            return false;
        }
        String payload = String.format(
            Locale.US,
            "{\"conversationId\":%s,\"content\":%s}",
            JSONObject.quote(conversationId),
            JSONObject.quote(content)
        );
        instance.dispatchWindowEvent("codit:native-notification-reply", payload);
        return true;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        setTheme(R.style.AppTheme_NoActionBar);
        EdgeToEdge.enable(this);
        isRestoring = savedInstanceState != null;
        super.onCreate(savedInstanceState);
        activeInstanceRef = new WeakReference<>(this);
        CoditNotificationHelper.ensureChannels(this);
        applyBackgrounds();
        ScreenCaptureService.setListener(screenCaptureListener);
        installNativeBridge();
        captureNotificationIntent(getIntent(), false);
        isRestoring = false;
    }

    @Override
    public void onResume() {
        super.onResume();
        activeInstanceRef = new WeakReference<>(this);
        appInForeground = true;
    }

    @Override
    public void onPause() {
        appInForeground = false;
        super.onPause();
    }

    @Override
    public void onStop() {
        super.onStop();
        // Ícone sazonal: aplica a troca pedida pelo front só com o app fora da tela.
        // Alguns launchers fecham o app na troca, o que derrubaria a chamada.
        if (!CallForegroundService.isActive() && !ScreenCaptureService.isRunning()) {
            LauncherIconSwitcher.applyPending(this);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureNotificationIntent(intent, true);
    }

    @Override
    public void onDestroy() {
        appInForeground = false;
        MainActivity current = activeInstanceRef.get();
        if (current == this) {
            activeInstanceRef = new WeakReference<>(null);
        }
        ScreenCaptureService.setListener(null);
        if (CallForegroundService.isActive()) {
            CallForegroundService.stop(this);
        }
        super.onDestroy();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        EdgeToEdge.enable(this);
        applyBackgrounds();
    }

    private void captureNotificationIntent(@Nullable Intent intent, boolean dispatchImmediately) {
        // Recriada pelo sistema ou reaberta pelos recentes: esse intent já foi atendido.
        if (
            intent == null ||
            isRestoring ||
            (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
        ) {
            return;
        }
        if (StudyWidgetProvider.ACTION_OPEN_FROM_WIDGET.equals(intent.getAction())) {
            // Toque no widget: sem extras confiáveis; a rota vem das prefs privadas
            // do widget (validada na escrita e de novo na leitura).
            String widgetHref = StudyWidgetProvider.readSafeHref(this);
            if (widgetHref != null) {
                pendingNavigationHref = widgetHref;
                if (dispatchImmediately) {
                    dispatchWindowEvent(
                        "codit:native-navigate",
                        String.format(Locale.US, "{\"linkHref\":%s}", JSONObject.quote(widgetHref))
                    );
                }
            }
            return;
        }
        String intentToken = intent.getStringExtra(EXTRA_INTERNAL_INTENT_TOKEN);
        if (!internalIntentSecret(this).equals(intentToken)) {
            return;
        }
        String rawHref = intent.getStringExtra(CoditNotificationHelper.EXTRA_LINK_HREF);
        if (rawHref == null || rawHref.trim().isEmpty()) {
            Bundle extras = intent.getExtras();
            if (extras != null) {
                rawHref = extras.getString("linkHref");
            }
        }
        if (rawHref == null || rawHref.trim().isEmpty()) {
            return;
        }
        String safeHref = CoditNotificationHelper.sanitizeSafeHref(rawHref);
        pendingNavigationHref = safeHref;

        String callAction = intent.getStringExtra(CoditNotificationHelper.EXTRA_CALL_ACTION);
        String convId = intent.getStringExtra(CoditNotificationHelper.EXTRA_CONVERSATION_ID);

        long answerExpiresAtMs = intent.getLongExtra(
            CoditNotificationHelper.EXTRA_CALL_EXPIRES_AT_MS,
            0L
        );
        boolean isAnswer =
            "answer".equals(callAction) &&
            convId != null &&
            System.currentTimeMillis() < answerExpiresAtMs;
        if (isAnswer) {
            // Tocar numa ação não fecha o aviso, e o toque continuaria.
            CoditNotificationHelper.dismissByTag(this, "call:" + convId);
            pendingCallAnswer = convId;
            pendingCallAnswerExpiresAtMs = answerExpiresAtMs;
        }

        if (dispatchImmediately) {
            if ("return".equals(callAction) || isAnswer) {
                String callPayload = String.format(
                    Locale.US,
                    "{\"action\":%s,\"conversationId\":%s,\"linkHref\":%s}",
                    JSONObject.quote(callAction),
                    JSONObject.quote(convId != null ? convId : ""),
                    JSONObject.quote(safeHref)
                );
                dispatchWindowEvent("codit:native-call-action", callPayload);
            }
            dispatchWindowEvent(
                "codit:native-navigate",
                String.format(Locale.US, "{\"linkHref\":%s}", JSONObject.quote(safeHref))
            );
        }
    }

    private void applyBackgrounds() {
        boolean isNight =
            (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES;
        int color = isNight ? DARK_BACKGROUND : LIGHT_BACKGROUND;
        getWindow().setBackgroundDrawable(new ColorDrawable(color));
        getWindow().getDecorView().setBackgroundColor(color);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(color);
        }
    }

    private void installNativeBridge() {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }

        final WebView webView = getBridge().getWebView();
        webView.setWebViewClient(
            new BridgeWebViewClient(getBridge()) {
                @Override
                public WebResourceResponse shouldInterceptRequest(
                    WebView view,
                    WebResourceRequest request
                ) {
                    WebResourceResponse response = super.shouldInterceptRequest(view, request);
                    if (
                        response != null &&
                        response.getMimeType() != null &&
                        response.getMimeType().toLowerCase(Locale.US).contains("text/html")
                    ) {
                        Map<String, String> headers = new HashMap<>();
                        if (response.getResponseHeaders() != null) {
                            headers.putAll(response.getResponseHeaders());
                        }
                        headers.put("Content-Security-Policy", ANDROID_WEBVIEW_CSP);
                        headers.put("X-Content-Type-Options", "nosniff");
                        response.setResponseHeaders(headers);
                    }
                    return response;
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    // Reforço para WebViews sem script de início de documento:
                    // `evaluateJavascript` roda só no frame principal.
                    if (isAppOrigin(url)) {
                        view.evaluateJavascript(buildBridgeWrapperScript(), null);
                    }
                }
            }
        );
        webView.setWebChromeClient(
            new CoditWebChromeClient(
                this,
                getBridge(),
                this::requestWebPermissions
            )
        );
        installTokenGatedBridge(webView);

        final View decor = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(
            decor,
            (view, insets) -> {
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                boolean imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime());

                // Com o teclado aberto, a area do WebView encolhe ate o topo do teclado.
                view.setPadding(0, 0, 0, imeVisible ? ime.bottom : 0);

                float density = getResources().getDisplayMetrics().density;
                insetTop = Math.round(bars.top / density);
                insetRight = Math.round(bars.right / density);
                insetLeft = Math.round(bars.left / density);
                insetBottom = imeVisible ? 0 : Math.round(bars.bottom / density);

                pushInsetsToPage(webView);

                if (imeVisible) {
                    return new WindowInsetsCompat.Builder(insets)
                        .setInsets(
                            WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                            Insets.of(bars.left, bars.top, bars.right, 0)
                        )
                        .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                        .setVisible(WindowInsetsCompat.Type.ime(), false)
                        .build();
                }

                return insets;
            }
        );
        ViewCompat.requestApplyInsets(decor);
    }

    private int[] readActivityDisplayMetrics() {
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int width = dm.widthPixels;
        int height = dm.heightPixels;
        int densityDpi = dm.densityDpi;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                WindowMetrics wm = getWindowManager().getCurrentWindowMetrics();
                Rect bounds = wm.getBounds();
                if (bounds.width() > 0 && bounds.height() > 0) {
                    width = bounds.width();
                    height = bounds.height();
                }
            } catch (Throwable ignored) {}
        }

        return new int[] {
            Math.max(width, 720),
            Math.max(height, 1280),
            Math.max(densityDpi, 160)
        };
    }

    private void handleScreenCaptureResult(ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            dispatchWindowEvent("codit:native-screen-cancelled", "null");
            return;
        }

        int[] metrics = readActivityDisplayMetrics();
        Intent serviceIntent = new Intent(this, ScreenCaptureService.class);
        serviceIntent.setAction(ScreenCaptureService.ACTION_START);
        serviceIntent.putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, result.getResultCode());
        serviceIntent.putExtra(ScreenCaptureService.EXTRA_RESULT_DATA, result.getData());
        serviceIntent.putExtra(ScreenCaptureService.EXTRA_DISPLAY_WIDTH, metrics[0]);
        serviceIntent.putExtra(ScreenCaptureService.EXTRA_DISPLAY_HEIGHT, metrics[1]);
        serviceIntent.putExtra(ScreenCaptureService.EXTRA_DISPLAY_DENSITY, metrics[2]);
        ContextCompat.startForegroundService(this, serviceIntent);
    }

    private void handleSaveFileResult(ActivityResult result) {
        final String requestId = pendingSaveRequestId;
        final byte[] bytes = pendingSaveBytes;
        pendingSaveRequestId = null;
        pendingSaveBytes = null;
        if (requestId == null || bytes == null) {
            return;
        }
        Intent data = result.getData();
        final Uri target = data != null ? data.getData() : null;
        if (result.getResultCode() != Activity.RESULT_OK || target == null) {
            dispatchFileSaveResult(requestId, "cancelled");
            return;
        }
        new Thread(() -> {
            try (OutputStream out = getContentResolver().openOutputStream(target, "wt")) {
                if (out == null) {
                    dispatchFileSaveResult(requestId, "error");
                    return;
                }
                out.write(bytes);
            } catch (Exception err) {
                dispatchFileSaveResult(requestId, "error");
                return;
            }
            dispatchFileSaveResult(requestId, "saved");
        }).start();
    }

    private void dispatchFileSaveResult(String requestId, String status) {
        dispatchWindowEvent(
            "codit:native-file-save-result",
            String.format(
                Locale.US,
                "{\"requestId\":%s,\"status\":%s}",
                JSONObject.quote(requestId),
                JSONObject.quote(status)
            )
        );
    }

    void dispatchWindowEvent(final String eventName, final String detailJsonLiteral) {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final WebView webView = getBridge().getWebView();
        final String script = String.format(
            Locale.US,
            "try{window.dispatchEvent(new CustomEvent(%s,{detail:%s}));}catch(e){}",
            JSONObject.quote(eventName),
            detailJsonLiteral
        );
        webView.post(() -> webView.evaluateJavascript(script, null));
    }

    private void pushInsetsToPage(final WebView webView) {
        final String script = String.format(
            Locale.US,
            "try{var s=document.documentElement.style;" +
            "s.setProperty('--safe-area-inset-top','%dpx');" +
            "s.setProperty('--safe-area-inset-right','%dpx');" +
            "s.setProperty('--safe-area-inset-bottom','%dpx');" +
            "s.setProperty('--safe-area-inset-left','%dpx');}catch(e){}",
            insetTop,
            insetRight,
            insetBottom,
            insetLeft
        );
        webView.post(() -> webView.evaluateJavascript(script, null));
    }

    // -------------------------------------------------------------------------
    // Ponte protegida por token
    //
    // `addJavascriptInterface` expõe o objeto a TODOS os frames, inclusive os
    // iframes sandbox que rodam código de alunos e projetos de outras pessoas.
    // Por isso o objeto bruto exige um token aleatório por processo, e só o
    // documento do app (origem do Capacitor) recebe `window.CoditNative`, um
    // invólucro que guarda o token num closure.
    // -------------------------------------------------------------------------
    private static final String RAW_BRIDGE_NAME = "__coditNativeRaw";
    private static final String BRIDGE_TOKEN = newBridgeToken();
    private static final String[] BRIDGE_METHODS = {
        "getInsets",
        "setLauncherIcon",
        "isScreenCaptureSupported",
        "startScreenCapture",
        "stopScreenCapture",
        "getScreenFrameSeq",
        "getScreenFrameDataUrl",
        "getScreenDimensions",
        "syncAuthSession",
        "getAuthSession",
        "clearAuthSession",
        "showRichNotification",
        "dismissNotificationTag",
        "isNotificationShowing",
        "startOrUpdateCallNotification",
        "stopCallNotification",
        "saveFile",
        "consumePendingNavigationHref",
        "consumePendingCallAnswer",
        "isBatteryUnrestricted",
        "openAppSettings",
        "updateWidget",
        "clearWidget",
    };

    private static String newBridgeToken() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        StringBuilder hex = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) {
            hex.append(String.format(Locale.US, "%02x", value));
        }
        return hex.toString();
    }

    private static boolean isBridgeTokenValid(String token) {
        if (token == null) {
            return false;
        }
        return MessageDigest.isEqual(
            token.getBytes(StandardCharsets.UTF_8),
            BRIDGE_TOKEN.getBytes(StandardCharsets.UTF_8)
        );
    }

    @Nullable
    private String resolveAppOrigin() {
        if (getBridge() == null) {
            return null;
        }
        String base = getBridge().getServerUrl();
        if (base == null || base.trim().isEmpty()) {
            base = getBridge().getLocalUrl();
        }
        return originOf(base);
    }

    @Nullable
    private static String originOf(@Nullable String url) {
        if (url == null) {
            return null;
        }
        Uri uri = Uri.parse(url);
        if (uri.getScheme() == null || uri.getHost() == null) {
            return null;
        }
        String origin = uri.getScheme().toLowerCase(Locale.US) + "://" + uri.getHost().toLowerCase(Locale.US);
        return uri.getPort() == -1 ? origin : origin + ":" + uri.getPort();
    }

    private boolean isAppOrigin(@Nullable String url) {
        String appOrigin = resolveAppOrigin();
        return appOrigin != null && appOrigin.equals(originOf(url));
    }

    private static String buildBridgeWrapperScript() {
        StringBuilder names = new StringBuilder();
        for (String method : BRIDGE_METHODS) {
            if (names.length() > 0) {
                names.append(',');
            }
            names.append('"').append(method).append('"');
        }
        return "(function(){"
            + "if(window.CoditNative&&window.CoditNative.__codit)return;"
            + "var raw=window." + RAW_BRIDGE_NAME + ";if(!raw)return;"
            + "var token=\"" + BRIDGE_TOKEN + "\";"
            + "var api={};"
            + "[" + names + "].forEach(function(name){"
            + "api[name]=function(){var args=Array.prototype.slice.call(arguments);"
            + "args.unshift(token);return raw[name].apply(raw,args);};"
            + "});"
            + "Object.defineProperty(api,\"__codit\",{value:true});"
            + "Object.freeze(api);"
            + "Object.defineProperty(window,\"CoditNative\",{value:api,writable:false,configurable:false});"
            + "})();";
    }

    private void installTokenGatedBridge(WebView webView) {
        webView.addJavascriptInterface(new CoditNativeBridge(), RAW_BRIDGE_NAME);
        String appOrigin = resolveAppOrigin();
        if (appOrigin == null) {
            return;
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            try {
                // Só documentos da origem do app; iframes sandbox (origem opaca)
                // e páginas externas não recebem o token.
                WebViewCompat.addDocumentStartJavaScript(
                    webView,
                    buildBridgeWrapperScript(),
                    Collections.singleton(appOrigin)
                );
            } catch (Throwable ignored) {
                // Sem script de início: `onPageFinished` injeta no frame principal.
            }
        }
        webView.post(() -> {
            if (isAppOrigin(webView.getUrl())) {
                webView.evaluateJavascript(buildBridgeWrapperScript(), null);
            }
        });
    }

    /**
     * Objeto bruto (`window.__coditNativeRaw`). Todo método exige o token como
     * primeiro argumento; sem ele, não faz nada e devolve um valor neutro.
     */
    public final class CoditNativeBridge {

        @JavascriptInterface
        public String getInsets(String token) {
            if (!isBridgeTokenValid(token)) return "";
            return String.format(Locale.US, "%d,%d,%d,%d", insetTop, insetRight, insetBottom, insetLeft);
        }

        /** `"christmas"` ou `"default"`; aplicado em `onStop` (LauncherIconSwitcher). */
        @JavascriptInterface
        public void setLauncherIcon(String token, String variant) {
            if (!isBridgeTokenValid(token)) return;
            LauncherIconSwitcher.request(MainActivity.this, variant);
        }

        @JavascriptInterface
        public boolean isScreenCaptureSupported(String token) {
            return isBridgeTokenValid(token);
        }

        @JavascriptInterface
        public void startScreenCapture(String token) {
            if (!isBridgeTokenValid(token)) return;
            runOnUiThread(() -> {
                MediaProjectionManager manager =
                    (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
                if (manager == null) {
                    dispatchWindowEvent(
                        "codit:native-screen-error",
                        "{\"message\":\"Projeção de tela indisponível neste dispositivo.\"}"
                    );
                    return;
                }
                try {
                    screenCaptureLauncher.launch(manager.createScreenCaptureIntent());
                } catch (Throwable err) {
                    dispatchWindowEvent(
                        "codit:native-screen-error",
                        "{\"message\":\"Não foi possível abrir a autorização de captura de tela.\"}"
                    );
                }
            });
        }

        @JavascriptInterface
        public void stopScreenCapture(String token) {
            if (!isBridgeTokenValid(token)) return;
            runOnUiThread(() -> {
                if (!ScreenCaptureService.isRunning()) {
                    return;
                }
                Intent stopIntent = new Intent(MainActivity.this, ScreenCaptureService.class);
                stopIntent.setAction(ScreenCaptureService.ACTION_STOP);
                startService(stopIntent);
            });
        }

        @JavascriptInterface
        public long getScreenFrameSeq(String token) {
            if (!isBridgeTokenValid(token)) return 0L;
            return ScreenCaptureService.getLatestFrameSeq();
        }

        @JavascriptInterface
        public String getScreenFrameDataUrl(String token) {
            if (!isBridgeTokenValid(token)) return "";
            return ScreenCaptureService.getLatestFrameDataUrl();
        }

        @JavascriptInterface
        public String getScreenDimensions(String token) {
            if (!isBridgeTokenValid(token)) return "";
            int width = ScreenCaptureService.getCaptureWidth();
            int height = ScreenCaptureService.getCaptureHeight();
            if (width <= 0 || height <= 0) {
                return "";
            }
            return String.format(Locale.US, "%dx%d", width, height);
        }

        @JavascriptInterface
        public void syncAuthSession(String token, String sessionJson) {
            if (!isBridgeTokenValid(token)) return;
            NativeSessionStore.saveFromJson(getApplicationContext(), sessionJson);
        }

        /** Sessão renovada aqui (resposta pela notificação); vazio sem sessão. */
        @JavascriptInterface
        public String getAuthSession(String token) {
            if (!isBridgeTokenValid(token)) return "";
            return NativeSessionStore.toJson(getApplicationContext());
        }

        @JavascriptInterface
        public void clearAuthSession(String token) {
            if (!isBridgeTokenValid(token)) return;
            NativeSessionStore.clear(getApplicationContext());
            // Sem sessão, o widget não mostra dados da conta anterior.
            StudyWidgetProvider.clear(getApplicationContext());
        }

        /** JSON de `src/lib/native-widget.ts`; validado em `StudyWidgetProvider.parse`. */
        @JavascriptInterface
        public void updateWidget(String token, String payloadJson) {
            if (!isBridgeTokenValid(token)) return;
            StudyWidgetProvider.saveFromJson(getApplicationContext(), payloadJson);
        }

        @JavascriptInterface
        public void clearWidget(String token) {
            if (!isBridgeTokenValid(token)) return;
            StudyWidgetProvider.clear(getApplicationContext());
        }

        @JavascriptInterface
        public void showRichNotification(String token, String payloadJson) {
            if (!isBridgeTokenValid(token)) return;
            CoditNotificationHelper.dispatchRichNotificationFromJson(
                getApplicationContext(),
                payloadJson
            );
        }

        @JavascriptInterface
        public void dismissNotificationTag(String token, String tag) {
            if (!isBridgeTokenValid(token)) return;
            CoditNotificationHelper.dismissByTag(getApplicationContext(), tag);
        }

        @JavascriptInterface
        public boolean isNotificationShowing(String token, String tag) {
            if (!isBridgeTokenValid(token)) return false;
            return CoditNotificationHelper.isShowing(getApplicationContext(), tag);
        }

        @JavascriptInterface
        public void startOrUpdateCallNotification(String token, String callJson) {
            if (!isBridgeTokenValid(token)) return;
            if (callJson == null || callJson.trim().isEmpty()) {
                return;
            }
            runOnUiThread(() -> {
                try {
                    JSONObject obj = new JSONObject(callJson);
                    String conversationId = CoditNotificationHelper.text(obj, "conversationId", "");
                    String conversationTitle = CoditNotificationHelper.text(obj, "conversationTitle", "Chamada Codit");
                    boolean isGroup = obj.optBoolean("isGroup", false);
                    boolean isMuted = obj.optBoolean("isMuted", false);
                    boolean cameraEnabled = obj.optBoolean("cameraEnabled", false);
                    int participantCount = Math.max(1, obj.optInt("participantCount", 1));
                    long startedAtMs = obj.optLong("startedAtMs", System.currentTimeMillis());
                    String avatarUrl = CoditNotificationHelper.text(obj, "avatarUrl", "");
                    String username = CoditNotificationHelper.text(obj, "username", "");

                    Intent serviceIntent = new Intent(MainActivity.this, CallForegroundService.class);
                    serviceIntent.setAction(CallForegroundService.ACTION_START_OR_UPDATE);
                    serviceIntent.putExtra(CallForegroundService.EXTRA_CONVERSATION_ID, conversationId);
                    serviceIntent.putExtra(CallForegroundService.EXTRA_CONVERSATION_TITLE, conversationTitle);
                    serviceIntent.putExtra(CallForegroundService.EXTRA_IS_GROUP, isGroup);
                    serviceIntent.putExtra(CallForegroundService.EXTRA_IS_MUTED, isMuted);
                    serviceIntent.putExtra(CallForegroundService.EXTRA_CAMERA_ENABLED, cameraEnabled);
                    serviceIntent.putExtra(CallForegroundService.EXTRA_PARTICIPANT_COUNT, participantCount);
                    serviceIntent.putExtra(CallForegroundService.EXTRA_STARTED_AT_MS, startedAtMs);
                    serviceIntent.putExtra(CallForegroundService.EXTRA_AVATAR_URL, avatarUrl);
                    serviceIntent.putExtra(CallForegroundService.EXTRA_USERNAME, username);

                    if (CallForegroundService.isActive()) {
                        startService(serviceIntent);
                    } else {
                        ContextCompat.startForegroundService(MainActivity.this, serviceIntent);
                    }
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public void stopCallNotification(String token) {
            if (!isBridgeTokenValid(token)) return;
            runOnUiThread(() -> CallForegroundService.stop(MainActivity.this));
        }

        @JavascriptInterface
        public void saveFile(String token, String requestId, String fileName, String mimeType, String base64Data) {
            if (!isBridgeTokenValid(token)) return;
            if (requestId == null || fileName == null || base64Data == null) {
                return;
            }
            runOnUiThread(() -> {
                if (pendingSaveRequestId != null) {
                    dispatchFileSaveResult(requestId, "error");
                    return;
                }
                try {
                    pendingSaveBytes = Base64.decode(base64Data, Base64.DEFAULT);
                    pendingSaveRequestId = requestId;
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType(mimeType == null ? "application/octet-stream" : mimeType);
                    intent.putExtra(Intent.EXTRA_TITLE, fileName.replaceAll("[\\\\/\\p{Cntrl}]", "_"));
                    saveFileLauncher.launch(intent);
                } catch (Exception err) {
                    pendingSaveRequestId = null;
                    pendingSaveBytes = null;
                    dispatchFileSaveResult(requestId, "error");
                }
            });
        }

        @JavascriptInterface
        public String consumePendingNavigationHref(String token) {
            if (!isBridgeTokenValid(token)) return "";
            String href = pendingNavigationHref;
            pendingNavigationHref = null;
            return href != null ? href : "";
        }

        /** Conversa em que a pessoa tocou em "Atender" na notificação. */
        @JavascriptInterface
        public String consumePendingCallAnswer(String token) {
            if (!isBridgeTokenValid(token)) return "";
            String conversationId = pendingCallAnswer;
            pendingCallAnswer = null;
            return (
                conversationId != null &&
                System.currentTimeMillis() < pendingCallAnswerExpiresAtMs
            )
                ? conversationId
                : "";
        }

        @JavascriptInterface
        public boolean isBatteryUnrestricted(String token) {
            if (!isBridgeTokenValid(token)) return true;
            PowerManager manager = (PowerManager) getSystemService(Context.POWER_SERVICE);
            return manager == null || manager.isIgnoringBatteryOptimizations(getPackageName());
        }

        /** Tela do Codit nas configurações do Android (bateria, permissões). */
        @JavascriptInterface
        public void openAppSettings(String token) {
            if (!isBridgeTokenValid(token)) return;
            runOnUiThread(() -> {
                try {
                    startActivity(
                        new Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", getPackageName(), null)
                        )
                    );
                } catch (RuntimeException ignored) {
                    // Aparelho sem essa tela: nada a abrir.
                }
            });
        }
    }
}
