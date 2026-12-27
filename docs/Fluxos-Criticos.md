# Fluxos Críticos Ponta a Ponta — Codit (`TCC-Codit`)

> Use este documento para depurar fluxos multi-camada sem precisar rastrear chamadas manualmente entre UI, services, RPCs, triggers e clientes nativos.

---

## 1. Autenticação, OAuth Multiplataforma & Consentimento LGPD
1. **Entrada (`src/components/auth/auth-screen.tsx`):** valida `loginSchema` ou `signUpSchema` (`acceptTerms: true`) → `signInWithEmail()` / `signUpWithEmail()` (`src/modules/auth/auth-service.ts`).
2. **Criação no Banco:** trigger `handle_new_user()` cria `public.profiles` (`enforce_founder_on_profile_insert()` atribui `founder` se e-mail oficial verificado) e `sync_public_profile()` popula `public.public_profiles`.
3. **Retorno OAuth PKCE:**
   - **Web:** `/auth/callback` → `exchangeCodeForSession(code)`.
   - **Tauri Desktop:** `src/lib/native-oauth.ts` → `prepare_desktop_oauth` (`src-tauri/src/oauth.rs` em `127.0.0.1:43823`) → navegador externo → loopback entrega `code` ao app.
   - **Android:** `/auth/native-callback` (sem `AuthProvider` ativo) → `intent://auth/callback?...#Intent;scheme=com.codit.app;package=com.codit.app;end` → `MainActivity` → `AuthProvider`.
4. **Pós-Sessão (`src/modules/auth/auth-provider.tsx`):**
   - Executa `ensureProfile()`, carrega `normalizeProfileRow()` (incluindo `role`, `discord_badges`, `terms_accepted_at`, `privacy_version`, `preferred_locale`).
   - Sincroniza `syncNativeAuthSession(session)` no `NativeSessionStore` (Android) e registra push (`register_push_device` FCM / `register_web_push_device` VAPID se autorizado).
   - Se `terms_accepted_at` estiver ausente ou `privacy_version < CURRENT_PRIVACY_VERSION`, `PrivacyConsentGate` exibe o aceite único e chama `record_privacy_consent()` (`public.privacy_consents` + `profiles`).

---

## 2. Trilhas, Runners Isolados (JS/Python), Tutor IA, SM-2 & Desafio Diário
1. **Catálogo (`/trilhas` → `TracksOverview`):** carrega `listPublishedTracksWithProgress()`, `getDueLessonReviews()`, `getDailyChallenge()` e `getLearningAnalyticsSummary()`.
2. **Tutoria Socrática (`/trilhas/licao?slug=` → `LessonAiAssistant`):**
   - Envia código atual + erros + dúvida via `lesson-ai-tutor-service.ts` para `POST /functions/v1/lesson-ai-tutor` (máx. 3 interações/lição).
   - A Edge Function valida JWT, consome `consume_ai_tutor_rate_limit` (`6 req/min`, fallback `2 req/min`) e consulta `Gemini`/`OpenAI` com rotação de chaves em cooldown.
3. **Execução & Correção de Casos de Teste (`LessonWorkbench` / `QuickPracticeModal`):**
   - **JavaScript:** `runLessonAssertions()` (`src/modules/learning/assert-runner.ts`) roda `test_cases` em `<iframe sandbox="allow-scripts">` (watchdog `4s`, comparação numérica IEEE 754).
   - **Python:** `runPythonLessonAssertions()` (`src/modules/learning/pyodide-runner.ts`) sobe Worker Pyodide `v0.27.4` dentro de `iframe` opaco (`45s` bootstrap / `5s` exec; `worker.terminate()` em timeout).
4. **Persistência & Gamificação:**
   - `recordLessonAttempt()` invoca a RPC `record_lesson_attempt` (ou `complete_daily_challenge` no desafio do dia).
   - A RPC grava `exercise_submissions` (com `failed_case_ids`), avança `user_lesson_progress`, credita XP monotônico (50% se dica nível 3), atualiza `current_streak`, agenda revisão SM-2 em `lesson_reviews` (`_upsert_lesson_review_internal`) e desbloqueia conquistas, atualizando `AuthProvider.refreshProfile()`.

---

## 3. Estúdio IDE Multi-Arquivo, 4 Runners, Snapshots & Colaboração Yjs
1. **Abertura & Edição (`/projetos` → `ProjectStudioModal`):**
   - Normaliza `files` JSONB e `entry_file` (`sandbox-files.ts`, retrocompatível com `source_code` legado).
   - `ProjectFileExplorer` valida cada criação/renomeação com `sandbox-files-config.ts` (máx. 20 arquivos, 3 pastas, 19 extensões, 200k chars/arquivo, 1M total).
   - Edições disparam auto-save com debounce de `1.5s` em `sandbox-project-service.ts` checando `version` (lock otimista); o banco revalida via trigger `validate_sandbox_project_files()`.
2. **Execução (`SandboxPreview`):**
   - Limpa resultado anterior e roteia por `runtime_target`: `sandbox-runner.ts` + `typescript-runner.ts` (`sucrase` + links relativos em `iframe`), `sandbox/pyodide-runner.ts` (grava todos os `.py` no FS virtual permitindo `import` local), `sql-runner.ts` (`sql.js` WASM Worker) ou `remote-runner.ts` (`POST /functions/v1/code-runner`).
3. **Histórico & `.zip`:** `ProjectStudioVersionsDrawer` carrega `sandbox_project_versions`, renderiza diff com `sandbox-diff.ts` antes de restaurar, e `sandbox-files.ts` exporta/importa `.zip` via `fflate` preservando subpastas.
4. **Colaboração Tempo Real (`use-project-collaboration.ts` + `SupabaseYjsProvider`):**
   - Dono convida amigo via `invite_project_collaborator`; colaborador aceita via `respond_project_collaborator_invite`.
   - Clientes pedem o endereço da sala (`get_project_collab_topic`), entram no canal privado e sincronizam `Y.Doc` + cursores `yCollab`; apenas a sessão do `owner_id` grava snapshots no PostgreSQL.
   - **Um `Y.Doc` por sessão (`collab-session.ts`, sem React):** a lista de arquivos vive dentro do documento, então criar, renomear, mover e excluir não recria a sessão. Trocar de aba, cair e voltar também não.
   - **Nada some calado:** quem abre só escreve por cima depois de receber o documento de quem já está lá; o texto escrito sem rede é unido por linha ao voltar (`mergeThreeWay` guarda as duas versões quando as duas pessoas mexeram na mesma linha); a dona confirma o que recebeu (`yjs:ack`) e, sem confirmação, fechar o Estúdio pede para confirmar.
   - **Perda de acesso troca a sala:** remoção, bloqueio ou amizade desfeita muda o endereço no banco e o servidor avisa a sala antiga. Quem ficou segue para a nova; um cliente modificado que ignore o aviso fica numa sala vazia.
   - **Código de outra pessoa não roda sozinho (2026-12-27):** projeto compartilhado, clonado ou criado pelo botão "Abrir como projeto" do chat (`chat-code-project.ts`) abre com a prévia parada (`startPaused` em `sandbox-preview.tsx`) até tocar em Executar. `received-projects.ts` lembra os ids neste aparelho; em outro aparelho o projeto abre como os demais, ainda no ambiente isolado. Teste: `tests/e2e/received-code.spec.ts`.
   - **Seguir colega (2026-12-27):** tocar no avatar em `collab-presence-bar.tsx` abre o arquivo da pessoa e leva a tela ao cursor dela (`use-follow-peer.ts`, `collab/follow-peer.ts`). Clicar, rolar, digitar ou abrir outro arquivo devolve o controle.
   - O arquivo aberto viaja pelo awareness, junto do cursor. **Não chame `track()` a cada troca:** o Realtime encerra o canal acima de 5 em 30 s, e trocar de arquivo derrubava a sessão. Teste: `tests/e2e/collab-follow.spec.ts`.

---

## 4. Chat Rico, Voz, Push (FCM + Web Push) & `RemoteInput` Offline
1. **Envio (`MessageComposer` → `messaging-service.ts`):**
   - Mídia binária (`image`, `file`, `audio` gravado em `VoiceNoteRecorder`) sobe primeiro para o bucket privado `chat-attachments` (`<convId>/<senderId>/<uuid>.<ext>`, `<= 5 MB`) e referencia o path em `metadata_json`.
   - `INSERT` em `public.chat_messages` passa por `can_send_chat_message()` (membro ativo + amizade/não-bloqueio em DM) e `is_valid_reply_target()`.
2. **Fan-out Server-Side & Push:**
   - Trigger `on_chat_message_inserted()` atualiza `last_message_preview` (`[Áudio]`, `[Imagem]`, `[Arquivo]`, `[Código]`), avança `last_read_at` do remetente (`codit.chat_rpc = '1'`) e publica `message:notify` via `realtime.send` privado para `codit:user-inbox:<recipientId>`.
   - Trigger `trg_chat_messages_push_edge` dispara `pg_net` (`x-codit-webhook-secret`) → `POST /functions/v1/send-push`, que filtra `user_blocks` e `notification_prefs` (aplicando `hidePushPreview` se ativo) e envia FCM HTTP v1 `data-only` (`android`) + Web Push RFC 8291 (`web` → `public/sw.js`).
3. **Resposta Rápida Android sem WebView (`NotificationActionReceiver.java`):**
   - Usuário responde na barra de notificações (`ACTION_DIRECT_REPLY`) → `NativeSessionStore` descriptografa/renova o JWT via `AndroidKeyStore` → envia `POST /functions/v1/send-push` (`kind: "notification_reply"`) → insere em `chat_messages` e emite `codit:native-reply-sent` caso a WebView esteja aberta.

---

## 5. Chamadas WebRTC Mesh, TURN Temporário & Telemetria Zero-PII
1. **Início e Toque (`VoiceCallProvider.joinVoiceCall`):**
   - Entra no canal privado `codit:call:<conversationId>`, chama RPC `notify_incoming_call` e invoca `send-push` (`kind: "voice_call"`), que grava `call_sessions` (`ringing` 60s) e agenda `CallRingingRegistry` para expirar em `missed` se ninguém atender.
2. **ICE/TURN & Negociação Resiliente (`VoiceCallSessionManager` + `voice-call/*`):**
   - Busca credenciais temporárias em `POST /functions/v1/turn-credentials` (Cloudflare TTL 4h, sem porta 53; fallback para STUN se `503`).
   - Enfileira sinais recebidos antes do sync de `presence`, negocia `RTCPeerConnection` mesh com resolução de colisão polite-peer (`isPolitePeer`), confirma entrega de sinais e aciona watchdog de ICE restart (até 4 tentativas) se a conexão travar.
   - O Realtime derruba o canal acima de 5 `track()` por cliente em 30 s: `call-presence-tracker.ts` limita o presence e o estado (mudo, fone, câmera, tela) vai na hora pelo broadcast `call:state`.
   - No Android, ativa `CallForegroundService` (`4101`) e, em screen share, captura frames via `ScreenCaptureService` (`MediaProjection`).
- **Aviso perdido:** ao abrir ou voltar ao app, `ringing-recovery.ts` lê `call_sessions` em `ringing` e mostra "Atender". A `send-push` depende dos `GRANT`s de `20261206000001`.
- **Juntos na chamada (`call-plus.tsx`):** na chamada 1:1 e no menu da DM, "Estudar junto" cria `study_sessions` e abre `/trilhas/licao?slug=&estudo=<id>` (`StudyBuddyBanner` mostra o parceiro pelo canal privado `codit:study:<id>`, só estado, nunca código); "Programar junto" convida pelas RPCs de colaboração (limite 4, bloqueios) e posta `project_share` com `collab_invite`; o foco 25/5 ou 50/10 viaja em `call:pomodoro` (`shared-pomodoro.ts`, contador derivado do relógio; `pomodoro-bridge.ts` liga o canal do `VoiceCallSessionManager` à UI).
3. **Encerramento & Diagnóstico:** `leaveCall()` envia `hangup`, limpa trilhas/serviço nativo e emite 1 resumo sanitizado `webrtc:call_summary` (`call-telemetry.ts` → `error_events`, detalhado em [[call-diagnostics-report]]).
- **Ler a tela de outra pessoa (2026-12-27):** `zoomable-screen.tsx` aproxima até 5 vezes por botão, teclado (`+`, `-`, `0`, setas), Ctrl + roda, dois cliques e pinça; a conta fica em `screen-zoom.ts`. A tela cheia agora é do cartão inteiro, para manter esses controles, e "Janela flutuante" aparece só onde o navegador oferece. Teste: `tests/e2e/shared-screen.spec.ts`.
- **Removido do grupo sai da chamada (2026-12-27):** `use-call-inbox-channel.ts` confere os membros quando chega mensagem no grupo (a remoção gera uma mensagem do sistema) e a cada 30 s. Cada participante corta a própria conexão com quem saiu, sem depender do aplicativo dessa pessoa, e quem entra no grupo durante a chamada passa a ser aceito. Antes, a pessoa removida continuava ouvindo. Teste: `tests/e2e/group-call-removal.spec.ts`.
- **Limite conhecido:** os canais `codit:conv:*` e `codit:call:*` só conferem o acesso na entrada. Quem já estava dentro continua vendo o aviso de mensagem nova e a sinalização da chamada (que inclui endereços de rede), mas nunca o texto das mensagens nem a mídia.


---

## 6. Personalização de Perfil, Status Octopy, Nameplates & Painel Admin
1. **Upload e Crop de Mídia (`/conta` → `ProfileStyleSections`):**
   - `ProfileMediaCropModal` + `profile-media-processor.ts` recortam a imagem (1:1 avatar, 3:1 banner/nameplate), re-encodam removendo metadados EXIF e enviam para `profile-media/<uid>/<slot>-<id>.webp`.
   - `profile-media-service.ts` chama a RPC `update_profile_customization(...)` (`codit.profile_rpc = '1'`), que valida paths/fontes/opacidade e sincroniza `public_profiles`.
2. **Admin & Emblemas (`/admin` → `AdminWorkspace`):**
   - `AdminBadgesTab` (`is_staff()`) cria emblemas em `public.badges` (ícone em `badge-media`) e vincula em `public.user_badges`; triggers recompilam automaticamente `discord_badges` exibidos pelo `BadgeList` e `UserNameplateCard`.
   - `AdminRolesTab` (`is_founder()`) lista contas via `admin_list_users` e promove/remove `admin` via `set_user_admin_role`.

---

## 7. Bloqueio Bilateral & Portabilidade / Exclusão LGPD
1. **Bloqueio (`ReportBlockModal` → `social-moderation-service.ts`):** `INSERT` em `user_blocks` dispara triggers que apagam amizade em `friendships`, revogam `sandbox_project_collaborators` e bloqueiam imediatamente DMs, visibilidade de projetos, mídia customizada e pushes nos dois sentidos.
2. **Exclusão Completa (`PrivacyDataPanel` → `deleteMyAccount`):** limpa objetos do usuário em `profile-media` e `chat-attachments` via Storage API, remove `push_devices`, limpa `NativeSessionStore` e executa `delete_my_account(p_confirm_username)` apagando `auth.users` em cascata.

---

## 8. Observabilidade Dual de Erros & Auto-Update Nativo
1. **Erros de Banco/Rede/Runtime:** `mapSupabaseDatabaseError()` converte falhas em `ProblemDetails` RFC 9457 → exibe toast acessível (`emitProblemToast`) → erros `>= 500`, `window.onerror`, `unhandledrejection` e falhas de Worker passam por sanitização de PII e alimentam `TelemetryErrorObserver` (`client_error_logs`, máx. 5/sessão) e `ObservabilityErrorObserver` (`error_events`, dedup 10s).
   - **Opt-in (PRIV-02):** antes do envio, `isErrorTelemetryAllowed()` exige escolha registrada (`errorTelemetryDecidedAt`). Sem ela, nada sai do aparelho; a pergunta aparece desmarcada no cadastro e no `PrivacyConsentGate`.
2. **Auto-Update (`AppUpdateModal` + `app-updater.ts` / `desktop-updater.ts`):** compara `NEXT_PUBLIC_APP_VERSION` (`0.1.41`) com `latest.json` do GitHub Releases; no Tauri verifica assinatura Minisign e dispara atualização (`CODIT UPDATE`), e no Android usa `CapacitorHttp.get` e abre o download da `Codit-mobile.apk`.

---

## 9. Navegação
[[INDEX]] · [[Arquitetura]] · [[Backend]] · [[Banco-Dados]] · [[Frontend]] · [[Auth-Seguranca]] · [[Capacitor-Android]] · [[call-diagnostics-report]] · [[STATE]]
