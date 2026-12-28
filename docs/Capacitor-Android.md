# Capacitor & Android Nativo — Codit (`TCC-Codit`)

## 1. Configuração de Build & Identidade do Pacote (`v0.1.47`)

- **`capacitor.config.ts`:**
  - `appId: "com.codit.app"`, `appName: "Codit"`, `webDir: "out"`, `server.androidScheme: "https"` (WebView roda em `https://localhost`, exigido para Secure Context de WebRTC, WebCrypto, Audio/MediaRecorder e WASM).
  - `SystemBars.insetsHandling: "disable"` (a `MainActivity` calcula e injeta manualmente os insets reais de barra de status, gestos e IME/teclado virtual via CSS custom properties `--codit-safe-*`).
  - `PushNotifications.presentationOptions: []` (o `CoditFirebaseMessagingService` assume 100% da renderização nativa `MessagingStyle` e chamadas).
- **`android/app/build.gradle`:**
  - `versionCode 48`, `versionName "0.1.47"`, artefato final renomeado para `Codit-mobile.apk`.
  - Java 21 / Android SDK 36 + `com.google.firebase:firebase-messaging:25.0.1` (`google-services.json` local/CI).
- **Regra Crítica de Empacotamento:** O APK carrega os arquivos estáticos gerados em `out/`. Sempre garanta que `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` estejam presentes em `.env.local` **antes** de rodar `npm run android:sync` (`npm run build && cap sync android`).

---

## 2. Arquitetura das 11 Classes Java (`android/app/src/main/java/com/codit/app/`)

| Classe Java | Papel Técnico & Integrações |
| :--- | :--- |
| **`MainActivity.java`** | Registra `@JavascriptInterface` `window.CoditNative`, gerencia Edge-to-Edge/IME insets, injeta cabeçalho CSP nas respostas da WebView (`BridgeWebViewClient`), valida assinatura interna de `Intent`s de navegação/ação, coordena permissão `MediaProjection` e despacha `CustomEvent`s JS para a WebView. |
| **`NativeSessionStore.java`** | Armazena sessão Supabase (`supabaseUrl`, `anonKey`, `userId`, `accessToken`, `refreshToken`, `expiresAtSec`) em `SharedPreferences` cifrada com **AES-GCM no `AndroidKeyStore`**. Permite ao receptor nativo autenticar chamadas REST mesmo com o processo da WebView morto, fazendo refresh automático do token quando necessário. |
| **`CoditFirebaseMessagingService.java`** | Substitui o serviço padrão do Capacitor; recebe payloads FCM HTTP v1 `data-only` de alta prioridade (`messages`, `voice_call`, `voice_call_cancel`, alertas sociais) e delega para `CoditNotificationHelper` / `CallForegroundService`. |
| **`CoditNotificationHelper.java`** | Constrói notificações `NotificationCompat.MessagingStyle` agrupadas por `conversationId`/`tag`, com `VISIBILITY_PRIVATE`, ação inline `RemoteInput` (*Responder*) e botões de atender/recusar chamadas. |
| **`NotificationActionReceiver.java`** | `BroadcastReceiver` que processa `ACTION_DIRECT_REPLY` (lê texto do `RemoteInput`, obtém JWT válido no `NativeSessionStore`, chama `POST /functions/v1/send-push` com `kind: "notification_reply"` e avisa a WebView se ativa), `ACTION_CALL_TOGGLE_MUTE` e `ACTION_CALL_HANGUP`. |
| **`NotificationAvatarLoader.java`** | Baixa e recorta avatares circulares para notificações em background, aplicando timeout curto, limite de bytes e allowlist estrita de domínios HTTPS (`*.supabase.co`, `*.googleusercontent.com`, `avatars.githubusercontent.com`). |
| **`CallForegroundService.java`** | Foreground Service (`NOTIFICATION_ID = 4101`, tipos `microphone`, `camera`, `mediaPlayback`) que mantém `PARTIAL_WAKE_LOCK` + `WIFI_MODE_FULL_HIGH_PERF` durante chamadas WebRTC com tela bloqueada ou app minimizado. |
| **`ScreenCaptureService.java`** | Foreground Service (`mediaProjection`) + `VirtualDisplay` + `ImageReader` que captura quadros da tela do Android e os expõe via `getScreenFrameSeq()` / `getScreenFrameDataUrl()` para suprir a ausência de `navigator.mediaDevices.getDisplayMedia` na WebView Android (`webrtc-media.ts`). |
| **`CoditWebChromeClient.java`** | Concede permissões de WebRTC (`RESOURCE_AUDIO_CAPTURE`, `RESOURCE_VIDEO_CAPTURE`) à origem local confiável `https://localhost` após checar permissões de runtime do Android (`RECORD_AUDIO`, `CAMERA`). |
| **`LauncherIconSwitcher.java`** | Garante o ícone padrão (`LauncherDefault`) e desliga o alias antigo `LauncherChristmas` quando o app sai da tela (`onStop`). |
| **`StudyWidgetProvider.java`** | Widget da tela inicial (2×1 e 2×2, `RemoteViews` por tamanho no Android 12+ e por altura antes): sequência, meta do dia (`ProgressBar` + "2/3") e próxima lição. Dados em `SharedPreferences` privadas `codit_study_widget`; `updatePeriodMillis` 30 min para a virada do dia ("Estude hoje"). Toque = `ACTION_OPEN_FROM_WIDGET` sem extras; a `MainActivity` lê a rota das prefs (só `/trilhas…`). |

---

## 3. Contrato da Ponte `window.CoditNative` (`src/lib/codit-native-bridge.ts`)

> **Ponte protegida por token (`20261218000001`):** o objeto Java é registrado como `window.__coditNativeRaw` e todo método exige um token aleatório por processo como 1º argumento. Só o documento da origem do app (`getServerUrl()`/`getLocalUrl()`, ex. `https://localhost`) recebe `window.CoditNative`, um invólucro congelado que guarda o token num closure (`WebViewCompat.addDocumentStartJavaScript` com regra de origem + reforço por `evaluateJavascript` no `onPageFinished` do frame principal). Iframes sandbox (código de alunos, projetos de outras pessoas, origem opaca) não alcançam a ponte. Dependência `androidx.webkit:webkit`. `NativeSessionStore` e `NotificationAvatarLoader` aceitam só o host do projeto Supabase.

### 3.1 Métodos JS → Java
- **Layout & Navegação:** `getInsets(): string` (JSON `{ top, right, bottom, left, imeBottom }`) · `consumePendingNavigationHref(): string`.
- **Arquivos:** `saveFile(requestId, fileName, mimeType, base64Data)` abre o "Salvar como" do sistema (`ACTION_CREATE_DOCUMENT`) e responde com o evento `codit:native-file-save-result` (`saved` | `cancelled` | `error`). Todo download gerado no cliente usa `saveFile()` de `codit-native-bridge.ts`; o WebView ignora `<a download>` com `blob:`.
- **Ícone do launcher:** o método `setLauncherIcon` da ponte saiu com o tema natalino. `MainActivity.onStop` chama `LauncherIconSwitcher`, que mantém o activity-alias `LauncherDefault` ativo (`DONT_KILL_APP`). O alias `LauncherChristmas` segue no manifesto só para migração; desabilitar um alias sem ter o padrão ativo deixa o app sem ícone.
- **Sessão Background:** `syncAuthSession(sessionJson: string): void` · `clearAuthSession(): void` (também limpa o widget).
- **Notificações & Chamadas:** `showRichNotification(payloadJson: string): void` · `dismissNotificationTag(tag: string): void` · `startOrUpdateCallNotification(callJson: string): void` · `stopCallNotification(): void`.
- **Compartilhamento de Tela:** `isScreenCaptureSupported(): boolean` · `startScreenCapture(): void` · `stopScreenCapture(): void` · `getScreenFrameSeq(): number` · `getScreenFrameDataUrl(): string` · `getScreenDimensions(): string`.
- **Widget de estudo:** `updateWidget(payloadJson)` · `clearWidget()`. JSON de `src/lib/native-widget.ts` (`{ v: 1, streak, goalDone, goalTarget, studiedToday, nextLessonTitle, nextLessonHref, updatedAt }`), revalidado em `StudyWidgetProvider.parse`: até 2048 caracteres, só essas chaves, inteiros 0–99999 (sequência) e 0–99 (meta), booleano estrito, título até 80 caracteres sem controles/bidi, href `null` ou `/trilhas[/?#]…` (até 200, mesma regex do TS), `updatedAt` ISO UTC; qualquer desvio descarta o payload inteiro. Sem PII: só números e título da lição; com "Ocultar prévia" ligado o título não é enviado.

### 3.2 Eventos Java → WebView (`window.addEventListener(...)`)
- **Captura de Tela:** `codit:native-screen-started`, `codit:native-screen-stopped`, `codit:native-screen-cancelled`, `codit:native-screen-error`.
- **Controles de Chamada (`NativeCallActionDetail`):** `codit:native-call-action` (`{ action: "toggle-mute" | "hangup" | "return", conversationId }`).
- **Respostas Rápidas (`NativeReplyEventDetail`):** `codit:native-reply-sent` / `codit:native-notification-reply` (`{ conversationId, content, sentViaRest }`).
- **Roteamento Interno:** `codit:native-navigate` (encaminhado ao router Next.js sem full reload).

---

## 4. Permissões, Hardening & Diferenças Web vs. WebView

- **`AndroidManifest.xml` & Rede:**
  - `android:allowBackup="false"` e `android:usesCleartextTraffic="false"` + `res/xml/network_security_config.xml` (apenas HTTPS).
  - Deep link customizado `com.codit.app://auth/callback` + App Link verificado `https://codit-omega.vercel.app/auth/native-callback` (`android:autoVerify="true"`).
- **Diferenças Críticas de Runtime:**
  1. **Download de Manifesto OTA (`src/lib/app-updater.ts`):** usa `CapacitorHttp.get` no Android para ler `latest.json` do GitHub Releases sem bloqueio de CORS no redirecionamento `302`.
  2. **Service Worker Desativado no Capacitor:** `ServiceWorkerRegister` detecta ambiente nativo (`window.CoditNative` / protocolo Capacitor) e não registra `/sw.js`, pois os assets já são locais no APK e o push é tratado nativamente pelo FCM.
  3. **Teclado Virtual (IME):** sincronizado em conjunto por `NativeInsetsSync` (`--codit-ime-bottom`) e `useVisualViewport` para evitar que a barra de digitação de `/mensagens` ou o cursor do CodeMirror em `/projetos` fiquem escondidos atrás do teclado.

---

## 5. Comandos de Build & Verificação
- Sincronizar Web → Android: `npm run android:sync`
- Abrir no Android Studio: `npm run android:open`
- Compilar APK Debug (linha de comando / CI): `cd android && .\gradlew.bat assembleDebug --no-daemon`

## 6. Navegação
[[INDEX]] · [[Auth-Seguranca]] · [[Arquitetura]] · [[Backend]] · [[Frontend]] · [[Fluxos-Criticos]] · [[STATE]]
