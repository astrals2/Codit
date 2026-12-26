# Arquitetura do Sistema — Codit (`TCC-Codit`)

## 1. Modelo Arquitetural & Separação de Camadas

- **Client-First Static Export (`output: "export"`):** `next.config.ts` exporta estaticamente para `out/` em qualquer build de produção padrão (`npm run build`), permitindo que o **mesmo artefato estático** alimente a Web/PWA (Vercel), o Desktop Windows (Tauri v2 `frontendDist: "../out"`) e o Android (Capacitor 8 `webDir: "out"`). O modo servidor dinâmico só é ativado se `CODIT_BUILD_TARGET=server` (ou durante `next dev`).
- **Backend Serverless Gerenciado (Supabase):** O cliente fala diretamente com Auth PKCE, PostgREST (100% sob RLS), RPCs PostgreSQL `SECURITY DEFINER`, Storage (`chat-attachments`, `profile-media`, `badge-media`), canais Realtime privados e 4 Edge Functions Deno (`send-push`, `lesson-ai-tutor`, `code-runner`, `turn-credentials`). **Não há execução de código de alunos no servidor Next.js.**
- **Anatomia Interna de Cada Domínio (`src/modules/<dominio>/`):**
  - `*-schemas.ts` / `*-catalog.ts`: contratos Zod, constantes imutáveis e validadores puros isentos de I/O.
  - `*-service.ts`: chamadas PostgREST/RPC/Storage/Edge, validação anti-IDOR via `assertSessionMatchesUserId()` (`src/lib/supabase/session-guard.ts`) e tradução de falhas via `mapSupabaseDatabaseError()` (`src/lib/supabase/errors.ts` → RFC 9457 `ProblemDetails` + `app-toast.ts`).
  - `*-provider.tsx` / hooks: estado reativo compartilhado, assinatura de canais Realtime privados (`config: { private: true }`) e sincronização com pontes nativas (`window.CoditNative` / plugins Tauri).

---

## 2. Ciclo de Vida e Árvore de Inicialização (`src/app/layout.tsx`)

### 2.1 Hierarquia Exata de Providers e Observadores Globais
`RootLayout` carrega as 3 famílias base (`Plus Jakarta Sans`, `Geist`, `JetBrains Mono`), define `viewport` com `viewportFit: "cover"` e `interactiveWidget: "resizes-content"` (essencial para o teclado virtual mobile redimensionar o Estúdio e o Chat sem cobrir o cursor), e monta na ordem estrita:

```text
AuthProvider                        # Sessão PKCE, ensureProfile(), syncNativeAuthSession(), push register/unregister
 └─ I18nProvider                    # Locale ('system' | 'pt-BR' | 'en'), dicionário tipado e sync de document.documentElement.lang
     └─ AppearanceProvider          # data-color-mode, data-ui-theme (6), data-wallpaper (8), data-wallpaper-intensity (3)
         └─ NotificationsProvider   # Feed notifications, preferências, canal privado codit:notifications:<uid> e toasts
             └─ VoiceCallProvider   # Sessão WebRTC global, canal codit:user-inbox:<uid>, ringing 60s e ponte CallForegroundService
                 ├─ TelemetryErrorObserver       # Captura sanitizada zero-PII -> client_error_logs (throttle 5/sessão, autenticados)
                 ├─ ObservabilityErrorObserver   # Captura estruturada -> error_events (dedup 10s, anônimos e autenticados)
                 ├─ NativeInsetsSync             # Injeta --codit-safe-{top,right,bottom,left} e --codit-ime-bottom no Android
                 ├─ ServiceWorkerRegister        # Registra /sw.js (v3) apenas em Web/PWA (ignorado em Tauri/Capacitor)
                 ├─ OfflineBanner                # Indicador reativo via useIsOnline()
                 ├─ AppUpdateModal               # Verificador OTA GitHub Releases (Tauri updater / APK download)
                 ├─ PrivacyConsentGate           # Exige aceite de termos/privacidade versionado sem bloquear /privacidade ou exclusão
                 ├─ NotificationToastViewport    # Fila acessível de toasts de app, notificações e ProblemDetails
                 ├─ GlobalCallOverlay            # Barra/modal flutuante de chamada recebida ou ativa fora de /mensagens
                 └─ AppShell                     # Sidebar desktop (>= lg), Top Bar + Bottom Tab Bar (< lg) e CommandPalette (Ctrl+K)
```

> **Exceção deliberada de rota (`/auth/native-callback`):** Nesta rota ponte do Android, `detectSessionInUrl`, a busca de sessão do `AuthProvider` e a navegação do `AppShell` ficam desativados para não consumir o `code` PKCE no navegador externo antes de entregá-lo ao APK via `intent://`.

---

## 3. Arquitetura dos 4 Motores de Execução de Código

| `runtime_target` | Linguagens (`language-catalog.ts`) | Arquivos de Implementação | Isolamento & Orçamentos de Tempo |
| :--- | :--- | :--- | :--- |
| **`client_iframe`** | `html_css_js`, `html`, `css`, `javascript`, `typescript`, `react` (e lições JS) | `src/modules/sandbox/{sandbox-runner,typescript-runner}.ts`, `src/modules/learning/assert-runner.ts` | `<iframe sandbox="allow-scripts">` **sem** `allow-same-origin` (origem opaca `null`), meta CSP interna bloqueando rede, transpilação TS/JSX sob demanda com `sucrase`, resolução de `<link>`/`<script src>` relativos do mapa multi-arquivo, handshake `ping`→`ready` antes do envio e watchdog de **`4s`–`5s`**. |
| **`client_pyodide`** | `python` (Estúdio multi-arquivo e lições Python) | `public/workers/pyodide-runner.worker.js`, `src/modules/sandbox/pyodide-runner.ts`, `src/modules/learning/pyodide-runner.ts` | Web Worker instanciado **dentro de `<iframe sandbox="allow-scripts">`** (origem opaca: zero acesso a cookies, `localStorage`, `caches` ou `indexedDB` do app), carrega Pyodide `v0.27.4` de `cdn.jsdelivr.net`, grava arquivos `.py` do projeto no FS virtual para permitir `import` entre módulos, stdout/stderr limitados a `16 KB`, orçamento separado de **bootstrap (`45s`)** vs **execução (`5s`)** com `worker.terminate()` duro em loop infinito. |
| **`client_sql_wasm`** | `sql` | `public/workers/sql-runner.worker.js`, `public/wasm/sql-wasm.{js,wasm}`, `src/modules/sandbox/sql-runner.ts` | SQLite compilado em WASM (`sql.js`) rodando em Worker isolado com banco em memória pré-populado com tabelas didáticas; orçamento separado de **bootstrap (`20s`)** vs **execução (`5s`)**. |
| **`remote_judge0` / `remote_piston`** | `nodejs`, `java`, `csharp`, `cpp`, `go`, `rust`, `php` | `src/modules/sandbox/remote-runner.ts` → `supabase/functions/code-runner/{index,helpers}.ts` | Proxy autenticado via JWT; código `<= 32 KB`, stdin `<= 4 KB`, payload `<= 48 KB`, CPU `5s`, RAM `128 MB`, saída `16 KB`, timeout `15s`, rate limit persistente `10 req/min` (fallback degradado `3 req/min`). Retorna `service_not_configured` (`503`) se `SANDBOX_API_URL` não estiver configurado. |

---

## 4. Matriz Obrigatória de Sincronização de CSP & Allowlists (5 Pontos)

> **ARMADILHA CRÍTICA:** Como `output: "export"` desativa `headers()` do `next.config.ts` no build estático, toda mudança em diretivas CSP (`script-src`, `worker-src`, `img-src`, `media-src`, `connect-src`) **DEVE** ser sincronizada nos **5 arquivos abaixo**:

| Plataforma / Ambiente | Arquivo Fonte da CSP | Particularidades Obrigatórias |
| :--- | :--- | :--- |
| **1. Next Dev / Server Build** | `next.config.ts` (`buildGlobalCsp`) | Inclui `'unsafe-eval'` e `ws: wss:` apenas quando `isDev === true`; rota `/sw.js` tem CSP própria estrita (`default-src 'self'; script-src 'self'`). |
| **2. Produção Web / PWA** | `vercel.json` | Cabeçalhos HTTP reais de produção (`script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net/pyodide/v0.27.4/full/`, `worker-src 'self' blob:`, `media-src 'self' blob: https://*.supabase.co`, `img-src` com `*.supabase.co`, `*.googleusercontent.com`, `avatars.githubusercontent.com`). |
| **3. Suíte E2E Estática** | `scripts/serve-static-out.mjs` | Lê e injeta automaticamente os headers do `vercel.json` ao servir `out/` para o Playwright detectar regressões reais de CSP em CI. |
| **4. Desktop Windows (Tauri v2)** | `src-tauri/tauri.conf.json` (`security.csp` & `devCsp`) | **Exige** `"dangerousDisableAssetCspModification": ["script-src", "style-src"]` (caso contrário o Tauri injeta nonces que anulam `'unsafe-inline'` e quebram os `<iframe srcdoc>`), além de `ipc:`, `asset.localhost` e domínios do GitHub Releases (`github.com`, `release-assets.githubusercontent.com`, `objects.githubusercontent.com`) em `connect-src`. |
| **5. Android WebView (Capacitor)** | `android/app/src/main/java/com/codit/app/MainActivity.java` | CSP injetada nas respostas interceptadas pelo `BridgeWebViewClient`. Se adicionar novo host de avatar, atualizar também `NotificationAvatarLoader.java`, `src/modules/profiles/profile-service.ts` e constraints SQL em `public.profiles`. |

- **Host Supabase fixo (v0.1.47):** as CSPs liberam só `yirtthdqdttxufoxvvml.supabase.co` (https/wss), não `*.supabase.co`. Trocar de projeto Supabase exige atualizar os 4 arquivos com valor literal e `tests/unit/avatar-csp-and-telemetry.test.ts`.
- **`img-src` de GIF de status:** `*.giphy.com`, `media.tenor.com`, `c.tenor.com`, iguais ao CHECK `chk_profiles_octopy_status_gif` e a `src/modules/profiles/status-gif.ts`.
- **Por que `script-src 'unsafe-inline'` fica:** o export estático do Next injeta scripts inline sem nonce, e os `iframe srcdoc` dos sandboxes herdam a CSP da página. Tirar exige hashes gerados no build para cada página e outro mecanismo para os sandboxes.

---

## 5. Desktop Tauri (`src-tauri/`) & Instalador Octopy (`installer/`)

- **App Principal (`src-tauri/`, `com.codit.app`):**
  - `src/lib.rs`: inicializa `tauri-plugin-process`, `tauri-plugin-notification`, `tauri-plugin-opener` e `tauri-plugin-updater` (chave pública Minisign em `tauri.conf.json`); concede `Microphone` e `Camera` apenas para origens locais confiáveis (`tauri://localhost`, `http(s)://tauri.localhost` e `localhost` em debug).
  - `src/oauth.rs`: sobe servidor HTTP efêmero em `127.0.0.1:43823` (`prepare_desktop_oauth`, `open_desktop_oauth_url`, `cancel_desktop_oauth`) para capturar o redirect PKCE sem expor portas na rede.
- **Instalador Portátil (`installer/`, `com.codit.installer`):**
  - App Tauri separado em React + Rust (`detector.rs`, `dialog.rs`, `installer.rs`, `shortcut.rs`, `models.rs`) com wizard em 4 etapas (Termos, Componentes/WebView2/Winget, Progresso e Conclusão com mascote `OctopyMascotStage`).
  - Embute `Codit.exe` compactado (`payload/codit.exe.gz`), cria atalhos COM nativos no Menu Iniciar/Área de Trabalho, registra chave Uninstall no Registro do Windows e suporta execução silenciosa de atualização (`CODIT UPDATE`) disparada por `src/lib/desktop-updater.ts`.

---

## 6. Variáveis de Ambiente, Contingências & Portas

### 6.1 Bundle Público (`NEXT_PUBLIC_*` — embutidas em `out/` no `npm run build`)
> **Importante:** Builds Tauri (`npm run tauri:build`) e Android (`npm run android:sync`) compilam `out/` localmente e **precisam** de `.env.local` preenchido na máquina de build. Nunca coloque segredos em `NEXT_PUBLIC_*`.

| Variável | Obrigatória? | Uso & Fallback |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Sim | URL do projeto Supabase (`src/lib/supabase/config.ts`). Sem ela, o cliente entra em modo desconfigurado seguro (sem crash). |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Sim | Chave pública `anon` (protegida por RLS). |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Opcional | Chave pública VAPID (`B...`) para Web Push (`web-push-service.ts`). Se ausente, `NotificationPreferencesPanel` reporta `missing_vapid` e desativa o toggle Web Push sem erro. |
| `NEXT_PUBLIC_SUPABASE_AUTH_REDIRECT_URL` | Opcional | URL canônica Web para callback OAuth/e-mail (fallback: `window.location.origin + "/auth/callback"`). |
| `NEXT_PUBLIC_SUPABASE_NATIVE_REDIRECT_URL` | Opcional | Ponte HTTPS OAuth Android (padrão: `https://codit-omega.vercel.app/auth/native-callback`). |
| `NEXT_PUBLIC_WEBRTC_ICE_SERVERS_JSON` | Opcional | JSON de servidores STUN/TURN estáticos extras (fallback: STUN públicos Google/Cloudflare + fetch dinâmico em `turn-credentials`). |
| `NEXT_PUBLIC_APP_VERSION` | Automática | Injetada automaticamente por `next.config.ts` a partir de `package.json` (`0.1.41`). |

### 6.2 Secrets Server-Side das Edge Functions (`supabase secrets set`)

| Edge Function | Secrets Lidos (`Deno.env.get`) | Comportamento de Contingência se Ausentes |
| :--- | :--- | :--- |
| **`send-push`** | `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_TOKEN_URI` (opc.), `PUSH_WEBHOOK_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CORS_ALLOWED_ORIGINS` (opc.) | Se VAPID estiver ausente, despacha normalmente FCM Android e ignora dispositivos `web`; se FCM estiver ausente, ainda processa estado de `call_sessions` e `notification_reply`. |
| **`lesson-ai-tutor`** | `AI_PROVIDER` (`gemini`\|`openai`), `AI_PROVIDER_API_KEY` / `AI_PROVIDER_API_KEYS` / `AI_PROVIDER_API_KEY_1..10`, `AI_MODEL` (opc.), `AI_FALLBACK_PROVIDER`, `AI_FALLBACK_API_KEY*`, `AI_FALLBACK_MODEL` | Usa só a primeira chave de cada provedor (sem rodízio, `20261218000001`) e faz failover para o provedor/modelo secundário em `429`/`401`/`403`; se nenhuma chave existir, retorna HTTP `503` amigável ao `LessonAiAssistant`. |
| **`code-runner`** | `SANDBOX_API_URL`, `SANDBOX_PROVIDER` (`judge0` padrão \| `piston`), `SANDBOX_API_KEY` (opc.) | Retorna HTTP `503` `{ code: "service_not_configured" }` sem vazar nomes de secrets; linguagens client-side (Web, TS, React, Python, SQL) continuam 100% operacionais. |
| **`turn-credentials`** | `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_KEY_API_TOKEN` | Retorna HTTP `503` `{ error: "turn_not_configured" }`; `VoiceCallSessionManager` prossegue a chamada usando STUN direto (`host`/`srflx`). |

### 6.3 Portas & URLs Fixas
- **Dev Web / Tauri:** `http://localhost:3000`
- **Loopback OAuth Tauri Desktop:** `http://127.0.0.1:43823/auth/callback` → evento interno / deep link `codit://oauth-callback`
- **Ponte OAuth Android:** `https://codit-omega.vercel.app/auth/native-callback` → `com.codit.app://auth/callback`
- **Manifesto Auto-Update:** `https://github.com/siriuszzz17/Codit/releases/latest/download/latest.json`
- **Runtime Pyodide WASM (v0.1.56):** todo export estático (web, desktop e Android) leva a cópia local em `/pyodide/v0.27.4/full/`: o `prebuild` (`scripts/copy-pyodide.mjs`) copia o pacote npm `pyodide` para `public/pyodide/` (fora do git, ignorado no ESLint) antes do `next build`; `CODIT_SELF_HOST_PYODIDE=0` volta ao CDN. **O app baixa os 5 arquivos uma vez** (`src/modules/sandbox/pyodide-assets.ts`: Cache Storage `pyodide-runtime-v<versão>`, fora do prefixo `codit-` que o `sw.js` limpa, + memória da sessão, com checagem de bytes mágicos contra fallback de SPA) e repassa os bytes ao iframe opaco, que os transfere ao worker; o worker sobe o Pyodide por `blob:` + `fetch` interceptado só durante o boot, sem rede (o iframe opaco não aproveita o cache HTTP e baixava ~14 MB a cada iframe novo). Se o app não conseguir baixar, o worker cai para a rede (cópia local, depois CDN). **Pré-aquecimento:** `usePythonWarmup` (lição, prática rápida e `SandboxPreview` em Python) chama `retainPythonRuntime()`, que sobe o interpretador em segundo plano (mensagem `warm`, `runId` `codit-pyodide-warm`); depois de tempo limite, erro ou troca de projeto um interpretador novo já sobe; sem tela de Python por 5 min, ele é liberado; com economia de dados só reaquece se os bytes já estão em memória. A ponte do iframe só aceita mensagens da janela pai.

---

## 7. Decisões Arquiteturais Permanentes (`DEC-XXX`)
- **`DEC-001` (Migrações Determinísticas):** SQL puro sequencial em `supabase/migrations/` (38 arquivos) espelhado manualmente em `src/lib/supabase/database.types.ts` e validado em cada PR via `supabase start` + `npm run test:rls` + Playwright E2E.
- **`DEC-002` (Tutor IA Socrático):** Centralizado na Edge Function `lesson-ai-tutor` com prompt socrático que proíbe entregar a resposta pronta, failover de provedor (uma chave por provedor) e rate limit persistente no PostgreSQL.
- **`DEC-003` (Auth Multiplataforma):** `@supabase/supabase-js` PKCE unificado nos 3 clientes, com sessão cifrada em `AndroidKeyStore` apenas para ações Android em background (`RemoteInput`).
- **`DEC-004` (Segurança Database-First):** Zero confiança no bundle cliente; mutações sensíveis exigem RPCs `SECURITY DEFINER` com `SET search_path = public`, GUC flags transacionais e canais Realtime privados (`realtime.messages` RLS).

## Componentes da plataforma de IA
`Estúdio → ai-gateway (Edge) → provedor` para o assistente web e desktop. `Estúdio → comandos Tauri → PTY ou sidecar Node → Codex app-server / Claude Agent SDK` somente no desktop. Agentes são adaptadores registrados em `sidecar/src/main.mjs`. Node e SDKs não são empacotados: o usuário instala. Antigravity adiado (ver [[Plataforma-IA-Avaliacoes]]).

---

## 8. Navegação
[[INDEX]] · [[STATE]] · [[Backend]] · [[Banco-Dados]] · [[Frontend]] · [[Auth-Seguranca]] · [[Capacitor-Android]] · [[Fluxos-Criticos]] · [[DESIGN]] · [[design-system]] · [[call-diagnostics-report]]

---

## Decisões da Plataforma de IA (aprovadas)

- **DEC-AI-001:** ordem oficial 0 → 3a → 3b → 1 → 2 → 4; segurança/observabilidade em cada fase; cada fase valida critérios de aceite antes da próxima.
- **DEC-AI-002:** shell, terminal e agentes externos somente no desktop Tauri (webview carrega `../out` local); sem relé de comandos pela web; sidecar autenticado, pastas autorizadas e aprovação explícita.
- **DEC-AI-003:** provedor só entra no catálogo após avaliação documentada (retenção, treinamento, região, termos SaaS, LGPD, limites); grupos separados: subsidiado pelo Codit, gratuito do provedor, BYOK; proibido somar contas gratuitas; nenhuma promessa de privacidade sem fonte.
- **DEC-AI-004:** dependências aprovadas (ainda não instaladas): xterm.js e sidecar Node com SDKs oficiais, em adaptadores modulares; avaliar licença, tamanho e memória antes.

## Release do instalador Windows (Octopy)

`npm run release:windows` (`scripts/build-windows-release.mjs`): compila o app (`tauri build --no-bundle`), compacta o `codit.exe` em `installer/src-tauri/payload/codit.exe.gz`, compila o Octopy (`installer/`) e deixa `release-out/Codit_<versão>_x64-setup.exe`. Com `--sign` (e `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) gera o `.sig` com `~/.tauri/codit.key`. Publique o `.exe` e o `.sig` no release e copie a assinatura para `platforms.windows-x86_64(-nsis).signature` do `latest.json`. Não suba o NSIS padrão do `tauri build` (6 MB): as releases 0.1.41 a 0.1.36 saíram assim por engano.

## Mapa das mudanças de 2026-12-26
- Prévia do Estúdio (`src/modules/sandbox/`): `guest/` (diálogos, formulários, console), `loop-guard.ts`, `error-location.ts`, `console-format.ts`, `react-preview.ts` (React gerado por `scripts/build-react-sandbox.mjs`, fora do git).
- Python: runtime em `public/workers/pyodide-runner.worker.js`; tela em `use-python-session.ts` e `python-output.tsx`. `time.sleep` não consome os 5 s.
- Partes sob demanda: todo `dynamic()` usa `importWithRetry` (`src/lib/lazy-import.ts`).
- Desktop em segundo plano: `src-tauri/src/background.rs`. No Linux exige `libayatana-appindicator3`.
