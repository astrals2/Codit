package com.codit.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Locale;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Armazenamento privado (`MODE_PRIVATE`) da sessão autenticada do Supabase para
 * permitir envio direto de respostas rápidas (`RemoteInput`) em segundo plano,
 * mesmo quando a WebView está suspensa ou encerrada pelo Android.
 */
public final class NativeSessionStore {
    private static final String PREFS_NAME = "codit_native_auth";
    private static final String KEY_SUPABASE_URL = "supabase_url";
    private static final String KEY_ANON_KEY = "anon_key";
    private static final String KEY_USER_ID = "user_id";
    private static final String KEY_ACCESS_TOKEN = "access_token";
    private static final String KEY_REFRESH_TOKEN = "refresh_token";
    private static final String KEY_EXPIRES_AT_SEC = "expires_at_sec";

    private static final int HTTP_CONNECT_TIMEOUT_MS = 6_000;
    private static final int HTTP_READ_TIMEOUT_MS = 8_000;
    private static final Pattern UUID_PATTERN = Pattern.compile(
        "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$"
    );

    private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
    private static final String KEY_ALIAS = "codit_native_auth_aes_v1";
    private static final String ENC_PREFIX = "v1:";
    private static final int GCM_IV_LEN = 12;
    private static final int GCM_TAG_BITS = 128;

    private static final Object LOCK = new Object();

    @Nullable
    private static SecretKey getOrCreateSecretKey() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return null;
        }
        try {
            KeyStore ks = KeyStore.getInstance(KEYSTORE_PROVIDER);
            ks.load(null);
            if (ks.containsAlias(KEY_ALIAS)) {
                KeyStore.Entry entry = ks.getEntry(KEY_ALIAS, null);
                if (entry instanceof KeyStore.SecretKeyEntry) {
                    return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
                }
            }
            KeyGenerator keyGenerator = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES,
                KEYSTORE_PROVIDER
            );
            KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build();
            keyGenerator.init(spec);
            return keyGenerator.generateKey();
        } catch (Throwable ignored) {
            return null;
        }
    }

    @NonNull
    private static String encryptSecret(@NonNull String plain) {
        if (plain.isEmpty()) {
            return "";
        }
        SecretKey key = getOrCreateSecretKey();
        if (key == null) {
            return "";
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV();
            byte[] ciphertext = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[iv.length + ciphertext.length];
            System.arraycopy(iv, 0, combined, 0, iv.length);
            System.arraycopy(ciphertext, 0, combined, iv.length, ciphertext.length);
            return ENC_PREFIX + Base64.encodeToString(combined, Base64.NO_WRAP);
        } catch (Throwable ignored) {
            return "";
        }
    }

    @NonNull
    private static String decryptSecret(@Nullable String stored) {
        if (stored == null || stored.isEmpty()) {
            return "";
        }
        if (!stored.startsWith(ENC_PREFIX)) {
            return "";
        }
        SecretKey key = getOrCreateSecretKey();
        if (key == null) {
            return "";
        }
        try {
            byte[] combined = Base64.decode(stored.substring(ENC_PREFIX.length()), Base64.NO_WRAP);
            if (combined.length <= GCM_IV_LEN) {
                return "";
            }
            byte[] iv = new byte[GCM_IV_LEN];
            byte[] ciphertext = new byte[combined.length - GCM_IV_LEN];
            System.arraycopy(combined, 0, iv, 0, GCM_IV_LEN);
            System.arraycopy(combined, GCM_IV_LEN, ciphertext, 0, ciphertext.length);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_BITS, iv));
            byte[] plain = cipher.doFinal(ciphertext);
            return new String(plain, StandardCharsets.UTF_8);
        } catch (Throwable ignored) {
            return "";
        }
    }

    public static final class SessionSnapshot {
        public final String supabaseUrl;
        public final String anonKey;
        public final String userId;
        public final String accessToken;
        public final String refreshToken;
        public final long expiresAtSec;

        SessionSnapshot(
            String supabaseUrl,
            String anonKey,
            String userId,
            String accessToken,
            String refreshToken,
            long expiresAtSec
        ) {
            this.supabaseUrl = supabaseUrl;
            this.anonKey = anonKey;
            this.userId = userId;
            this.accessToken = accessToken;
            this.refreshToken = refreshToken;
            this.expiresAtSec = expiresAtSec;
        }
    }

    private NativeSessionStore() {}

    public static boolean isValidUuid(@Nullable String candidate) {
        return candidate != null && UUID_PATTERN.matcher(candidate.trim()).matches();
    }

    static final String SUPABASE_PROJECT_HOST = "yirtthdqdttxufoxvvml.supabase.co";

    private static boolean isAllowedSupabaseBaseUrl(@Nullable String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return false;
        }
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null) {
                return false;
            }
            if ("https".equalsIgnoreCase(scheme)) {
                // Só o projeto do Codit: a sessão (refresh token) nunca vai para outro host.
                return SUPABASE_PROJECT_HOST.equals(host.toLowerCase(Locale.US));
            }
            return (
                "http".equalsIgnoreCase(scheme) &&
                ("localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host))
            );
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static void saveFromJson(@NonNull Context context, @Nullable String rawJson) {
        if (rawJson == null || rawJson.trim().isEmpty()) {
            return;
        }
        try {
            JSONObject obj = new JSONObject(rawJson);
            String supabaseUrl = obj.optString("supabaseUrl", "").trim().replaceAll("/+$", "");
            String anonKey = obj.optString("anonKey", "").trim();
            String userId = obj.optString("userId", "").trim();
            String accessToken = obj.optString("accessToken", "").trim();
            String refreshToken = obj.optString("refreshToken", "").trim();
            long expiresAtSec = obj.optLong("expiresAtSec", 0L);

            if (
                !isAllowedSupabaseBaseUrl(supabaseUrl) ||
                anonKey.isEmpty() ||
                !isValidUuid(userId) ||
                accessToken.isEmpty()
            ) {
                return;
            }

            String encAccess = encryptSecret(accessToken);
            String encRefresh = encryptSecret(refreshToken);
            if (encAccess.isEmpty()) {
                return;
            }

            synchronized (LOCK) {
                SharedPreferences prefs =
                    context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs
                    .edit()
                    .putString(KEY_SUPABASE_URL, supabaseUrl)
                    .putString(KEY_ANON_KEY, anonKey)
                    .putString(KEY_USER_ID, userId)
                    .putString(KEY_ACCESS_TOKEN, encAccess)
                    .putString(KEY_REFRESH_TOKEN, encRefresh)
                    .putLong(KEY_EXPIRES_AT_SEC, expiresAtSec)
                    .apply();
            }
        } catch (Throwable ignored) {}
    }

    public static void clear(@NonNull Context context) {
        synchronized (LOCK) {
            SharedPreferences prefs =
                context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().clear().apply();
        }
    }

    @Nullable
    public static SessionSnapshot read(@NonNull Context context) {
        synchronized (LOCK) {
            SharedPreferences prefs =
                context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String supabaseUrl = prefs.getString(KEY_SUPABASE_URL, "");
            String anonKey = prefs.getString(KEY_ANON_KEY, "");
            String userId = prefs.getString(KEY_USER_ID, "");
            String accessToken = decryptSecret(prefs.getString(KEY_ACCESS_TOKEN, ""));
            String refreshToken = decryptSecret(prefs.getString(KEY_REFRESH_TOKEN, ""));
            long expiresAtSec = prefs.getLong(KEY_EXPIRES_AT_SEC, 0L);

            if (
                !isAllowedSupabaseBaseUrl(supabaseUrl) ||
                anonKey == null ||
                anonKey.isEmpty() ||
                !isValidUuid(userId) ||
                accessToken == null ||
                accessToken.isEmpty()
            ) {
                return null;
            }

            return new SessionSnapshot(
                supabaseUrl,
                anonKey,
                userId,
                accessToken,
                refreshToken != null ? refreshToken : "",
                expiresAtSec
            );
        }
    }

    /** Mesmo formato de `saveFromJson`, para a página adotar a sessão renovada aqui. */
    @NonNull
    public static String toJson(@NonNull Context context) {
        SessionSnapshot session = read(context);
        if (session == null || session.refreshToken.isEmpty()) {
            return "";
        }
        try {
            return new JSONObject()
                .put("userId", session.userId)
                .put("accessToken", session.accessToken)
                .put("refreshToken", session.refreshToken)
                .put("expiresAtSec", session.expiresAtSec)
                .toString();
        } catch (JSONException impossible) {
            return "";
        }
    }

    @Nullable
    private static SessionSnapshot refreshAccessToken(
        @NonNull Context context,
        @NonNull SessionSnapshot current
    ) {
        if (current.refreshToken.isEmpty()) {
            return null;
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(current.supabaseUrl + "/auth/v1/token?grant_type=refresh_token");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(HTTP_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(HTTP_READ_TIMEOUT_MS);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("apikey", current.anonKey);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");

            JSONObject body = new JSONObject();
            body.put("refresh_token", current.refreshToken);
            byte[] payloadBytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = conn.getOutputStream()) {
                out.write(payloadBytes);
            }

            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
                return null;
            }

            String responseJson = readStreamUtf8(conn.getInputStream(), 64 * 1024);
            JSONObject parsed = new JSONObject(responseJson);
            String nextAccess = parsed.optString("access_token", "").trim();
            String nextRefresh = parsed.optString("refresh_token", current.refreshToken).trim();
            long expiresIn = parsed.optLong("expires_in", 3600L);
            long nextExpiresAt = parsed.optLong(
                "expires_at",
                (System.currentTimeMillis() / 1000L) + expiresIn
            );

            if (nextAccess.isEmpty()) {
                return null;
            }

            SessionSnapshot updated = new SessionSnapshot(
                current.supabaseUrl,
                current.anonKey,
                current.userId,
                nextAccess,
                nextRefresh,
                nextExpiresAt
            );

            String encAccess = encryptSecret(updated.accessToken);
            String encRefresh = encryptSecret(updated.refreshToken);
            if (!encAccess.isEmpty()) {
                synchronized (LOCK) {
                    SharedPreferences prefs =
                        context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                    prefs
                        .edit()
                        .putString(KEY_ACCESS_TOKEN, encAccess)
                        .putString(KEY_REFRESH_TOKEN, encRefresh)
                        .putLong(KEY_EXPIRES_AT_SEC, updated.expiresAtSec)
                        .apply();
                }
            }
            return updated;
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {}
            }
        }
    }

    /**
     * Envia resposta rápida diretamente para `public.chat_messages` respeitando RLS (`sender_id = auth.uid()`).
     */
    public static boolean sendDirectReplyViaSupabase(
        @NonNull Context context,
        @NonNull String conversationId,
        @NonNull String rawContent
    ) {
        String cleanConvId = conversationId.trim();
        String trimmedContent = rawContent.trim();
        if (!isValidUuid(cleanConvId) || trimmedContent.isEmpty() || trimmedContent.length() > 2000) {
            return false;
        }

        SessionSnapshot session = postWithFreshSession(context, (current) ->
            postJson(
                current,
                "/rest/v1/chat_messages",
                new JSONObject()
                    .put("conversation_id", cleanConvId)
                    .put("sender_id", current.userId)
                    .put("message_type", "text")
                    .put("content", trimmedContent),
                HTTP_CONNECT_TIMEOUT_MS,
                HTTP_READ_TIMEOUT_MS
            )
        );
        if (session == null) {
            return false;
        }
        try {
            postJson(
                session,
                "/rest/v1/rpc/mark_conversation_read",
                new JSONObject().put("p_conversation_id", cleanConvId),
                3_000,
                3_000
            );
        } catch (JSONException impossible) {
            // A mensagem já saiu; marcar como lida é complementar.
        }
        return true;
    }

    /** Recusa a chamada no servidor, que avisa quem ligou e os outros aparelhos. */
    public static boolean declineCallViaSupabase(
        @NonNull Context context,
        @NonNull String conversationId,
        @NonNull String callId
    ) {
        if (!isValidUuid(conversationId)) {
            return false;
        }
        return postWithFreshSession(context, (current) -> {
            JSONObject payload = new JSONObject()
                .put("kind", "voice_call_decline")
                .put("conversationId", conversationId);
            if (isValidUuid(callId)) {
                payload.put("callId", callId);
            }
            return postJson(
                current,
                "/functions/v1/send-push",
                payload,
                HTTP_CONNECT_TIMEOUT_MS,
                HTTP_READ_TIMEOUT_MS
            );
        }) != null;
    }

    private interface AuthorizedPost {
        int send(@NonNull SessionSnapshot session) throws JSONException;
    }

    /** Envia com a sessão salva, renovando-a se venceu. Devolve a sessão aceita ou `null`. */
    @Nullable
    private static SessionSnapshot postWithFreshSession(
        @NonNull Context context,
        @NonNull AuthorizedPost post
    ) {
        SessionSnapshot session = read(context);
        if (session == null) {
            return null;
        }

        long nowSec = System.currentTimeMillis() / 1000L;
        boolean refreshedAlready = false;
        if (session.expiresAtSec > 0L && nowSec + 30L >= session.expiresAtSec) {
            SessionSnapshot refreshed = refreshAccessToken(context, session);
            if (refreshed != null) {
                session = refreshed;
                refreshedAlready = true;
            }
        }

        try {
            int status = post.send(session);
            if (status == 401 && !refreshedAlready) {
                SessionSnapshot refreshed = refreshAccessToken(context, session);
                if (refreshed != null) {
                    session = refreshed;
                    status = post.send(session);
                }
            }
            return status >= 200 && status < 300 ? session : null;
        } catch (JSONException impossible) {
            return null;
        }
    }

    /**
     * Busca o `avatar_url` do remetente/parceiro em `public_profiles` (timeout curto 2.2s)
     * quando o push FCM legado não incluiu `actorAvatarUrl` em `data`.
     */
    @Nullable
    public static String lookupPeerAvatarUrl(
        @NonNull Context context,
        @Nullable String conversationId,
        @Nullable String actorId
    ) {
        SessionSnapshot session = read(context);
        if (session == null) {
            return null;
        }

        HttpURLConnection conn = null;
        try {
            String queryUrl = null;
            if (isValidUuid(actorId)) {
                queryUrl = String.format(
                    Locale.US,
                    "%s/rest/v1/public_profiles?id=eq.%s&select=avatar_url&limit=1",
                    session.supabaseUrl,
                    Uri.encode(actorId.trim())
                );
            } else if (isValidUuid(conversationId)) {
                String memberUrl = String.format(
                    Locale.US,
                    "%s/rest/v1/chat_conversation_members?conversation_id=eq.%s&left_at=is.null&user_id=neq.%s&select=user_id&limit=1",
                    session.supabaseUrl,
                    Uri.encode(conversationId.trim()),
                    Uri.encode(session.userId)
                );
                String memberJson = quickGetRest(memberUrl, session, 1800);
                if (memberJson != null) {
                    JSONArray members = new JSONArray(memberJson);
                    if (members.length() > 0) {
                        String peerId = members.getJSONObject(0).optString("user_id", "");
                        if (isValidUuid(peerId)) {
                            queryUrl = String.format(
                                Locale.US,
                                "%s/rest/v1/public_profiles?id=eq.%s&select=avatar_url&limit=1",
                                session.supabaseUrl,
                                Uri.encode(peerId)
                            );
                        }
                    }
                }
            }

            if (queryUrl == null) {
                return null;
            }

            String profileJson = quickGetRest(queryUrl, session, 1800);
            if (profileJson == null) {
                return null;
            }
            JSONArray rows = new JSONArray(profileJson);
            if (rows.length() == 0) {
                return null;
            }
            String avatarUrl = rows.getJSONObject(0).optString("avatar_url", "").trim();
            return avatarUrl.isEmpty() || "null".equalsIgnoreCase(avatarUrl) ? null : avatarUrl;
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {}
            }
        }
    }

    @Nullable
    private static String quickGetRest(
        @NonNull String urlString,
        @NonNull SessionSnapshot session,
        int timeoutMs
    ) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlString).openConnection();
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("apikey", session.anonKey);
            conn.setRequestProperty("Authorization", "Bearer " + session.accessToken);
            conn.setRequestProperty("Accept", "application/json");
            if (conn.getResponseCode() != 200) {
                return null;
            }
            return readStreamUtf8(conn.getInputStream(), 16 * 1024);
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {}
            }
        }
    }

    private static int postJson(
        @NonNull SessionSnapshot session,
        @NonNull String path,
        @NonNull JSONObject payload,
        int connectTimeoutMs,
        int readTimeoutMs
    ) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(session.supabaseUrl + path).openConnection();
            conn.setConnectTimeout(connectTimeoutMs);
            conn.setReadTimeout(readTimeoutMs);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("apikey", session.anonKey);
            conn.setRequestProperty("Authorization", "Bearer " + session.accessToken);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Prefer", "return=minimal");

            byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = conn.getOutputStream()) {
                out.write(bytes);
            }
            return conn.getResponseCode();
        } catch (Throwable ignored) {
            return -1;
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {}
            }
        }
    }

    @NonNull
    private static String readStreamUtf8(@NonNull InputStream in, int maxBytes) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream(1024);
        byte[] buf = new byte[2048];
        int total = 0;
        int n;
        while ((n = in.read(buf)) != -1) {
            total += n;
            if (total > maxBytes) {
                break;
            }
            out.write(buf, 0, n);
        }
        return out.toString(StandardCharsets.UTF_8.name());
    }
}
