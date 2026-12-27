# Backend, Storage, Realtime & Edge Functions — Codit (`TCC-Codit`)

## 1. Visão Geral das Camadas de Backend

1. **Rota Next.js Estática (`src/app/api/v1/health/route.ts`):**
   - `GET /api/v1/health` (`export const dynamic = "force-static"`, `Cache-Control: no-store`).
   - Resposta `200 OK`: `{ "status": "ok", "service": "codit", "version": "0.1.47", "timestamp": "<ISO-8601>" }`.
2. **Supabase PostgREST + RPCs `SECURITY DEFINER`:**
   - URL base REST: `${NEXT_PUBLIC_SUPABASE_URL}/rest/v1/<table>` e `${NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/<fn>`.
   - Headers padrão injetados por `src/lib/supabase/client.ts`: `apikey: <ANON_KEY>`, `Authorization: Bearer <access_token>`.
   - Erros normalizados em `src/lib/supabase/errors.ts` para **RFC 9457 Problem Details** (`src/lib/problem-details.ts` / `problem-response.ts`), reportando falhas HTTP `>= 500` automaticamente ao observador de telemetria.
3. **6 Edge Functions Deno (`supabase/functions/`), com CORS único em `_shared/cors.ts` (`buildSharedCorsHeaders`, `resolveCorsOrigin`; origens extras via `CORS_ALLOWED_ORIGINS`):**
   - Base URL: `${NEXT_PUBLIC_SUPABASE_URL}/functions/v1/<function-name>`.
   - CORS dinâmico com `Vary: Origin` restrito à allowlist (`https://codit-omega.vercel.app`, `http(s)://localhost`, `capacitor://localhost`, `tauri://localhost`, `http(s)://tauri.localhost`, `http://localhost:3000`, `http://127.0.0.1:3000` + `CORS_ALLOWED_ORIGINS`).

---

## 2. Contratos Detalhados das Edge Functions

### 2.1 `POST /functions/v1/send-push` (`supabase/functions/send-push/{index,delivery,helpers,web-push}.ts`)

`delivery.ts` concentra a entrega FCM/Web Push e a limpeza de tokens mortos. Corpo acima de 64 KiB recebe `413` antes do parse.
Orquestra push Android (**FCM HTTP v1 `data-only`**, OAuth2 JWT RS256 com cache de token/chave) e **Web Push VAPID** (**RFC 8291 `aes128gcm`** + JWT ES256, allowlist anti-SSRF de endpoints push: FCM/Mozilla/Apple/Windows), além do ciclo de vida de `call_sessions` e resposta rápida offline.

- **Modo A — Webhook Interno do Banco (`x-codit-webhook-secret`):**
  - Acionado via `pg_net` pelos triggers `trg_notifications_push_edge` e `trg_chat_messages_push_edge` (`notify_push_edge_on_event()`).
  - Valida o segredo com comparação SHA-256 em tempo constante (`timingSafeEqualStrings`).
  - Filtra bloqueios bilaterais (`user_blocks`), verifica `profiles.notification_prefs` (incluindo redação `hidePushPreview`), despacha para `push_devices` (`platform = 'android'` e `'web'`) e remove registros inválidos (`UNREGISTERED`/`INVALID_ARGUMENT` no FCM; HTTP `404`/`410` no Web Push).
- **Modo B — Chamada Autenticada (`Authorization: Bearer <jwt>`):**
  - `kind: "voice_call"`: rate limit de `10s` por chamador e conversa (Map em memória + RPC persistente `consume_voice_call_push_slot`, máx. 20 conversas/hora), valida participação ativa + amizade em DM + ausência de bloqueio, cria/atualiza `public.call_sessions` (`status = 'ringing'`, `60s`), envia push `HIGH` de chamada e agenda `CallRingingRegistry` (`EdgeRuntime.waitUntil`) para expirar em `60s` (`status = 'missed'`, broadcast `call:timeout` e push `voice_call_cancel`).
  - `kind: "voice_call_answer"` | `"voice_call_cancel"`: transiciona `call_sessions` para `active` ou `cancelled`, cancela o timer pendente e notifica os demais membros para dispensar o toque.
  - `kind: "reply"` | `"notification_reply"`: usado inclusive pelo `NotificationActionReceiver` Android em background (sem WebView aberta). Valida `1..2000` chars, membro ativo, amizade em DM e ausência de bloqueio, inserindo em `public.chat_messages` (disparando `on_chat_message_inserted` para atualizar preview, `last_read_at` e fan-out Realtime).
- **Auditoria `20261218000001`:** a resposta rápida grava em `chat_messages` com o **JWT de quem responde** + `SUPABASE_ANON_KEY` (RLS, bloqueios e silenciamento da moderação valem; recusa → `403`). Filtro de bloqueios e `consume_voice_call_push_slot` falham fechados. `callId` do cliente que já pertence a outra conversa/chamador ganha UUID novo; `call_sessions` grava com `ignore-duplicates` e todo PATCH filtra por `id` **e** `conversation_id`. CORS aplicado por requisição no `Deno.serve` (sem global). Links internos recusam `//` e `\`.

### 2.2 `POST /functions/v1/lesson-ai-tutor` (`supabase/functions/lesson-ai-tutor/{index,helpers}.ts`)
Proxy autenticado do **Assistente IA Socrático do Octopy** (`src/modules/learning/lesson-ai-tutor-service.ts`).
- **Headers:** `Authorization: Bearer <jwt>`, `Content-Type: application/json` (payload máx. `32 KB`).
- **Payload de Entrada (`LessonTutorInput`):** contexto da lição (`lessonSlug`, `lessonTitle`, `language`, enunciado/regras), `studentCode`, resultados/erros recentes de execução, pergunta do aluno e histórico curto da sessão (máx. 3 interações/lição na UI).
- **Rate Limit em 2 Níveis:**
  1. Persistente via RPC `consume_ai_tutor_rate_limit(p_user_id)` (timeout `3s`): **`6 req/min`** e **cooldown `4s`** por usuário.
  2. Se o RPC falhar/expirar, entra em **fallback local degradado** (`UserRateLimiter`): **`2 req/min`** e **cooldown `10s`** (retorna `429` com header `Retry-After` e `retryAfterSeconds`).
- **Failover de Provedor (uma chave por provedor, `20261218000001`):** monta cadeia a partir de `AI_PROVIDER` (`gemini` `v1beta/...:generateContent` ou `openai` `/v1/chat/completions`, timeout `12s`) usando só a **primeira** chave configurada (rodízio de chaves para driblar limite viola os termos; extras são ignoradas) e cai para `AI_FALLBACK_*` (mesmo provedor = mesma chave, outro modelo); `ProviderKeyCooldownTracker` pula o slot em `429`/`401`/`403`.
- **Respostas:** `200 { reply: string }` · `400` validação · `401` sessão inválida · `413` >32 KB · `429` rate limit · `502`/`503`/`504` falha upstream sanitizada.

### 2.3 `POST /functions/v1/code-runner` (`supabase/functions/code-runner/{index,helpers}.ts`)
Proxy autenticado para linguagens compiladas/backend (`src/modules/sandbox/remote-runner.ts`).
- **Headers:** `Authorization: Bearer <jwt>`, `Content-Type: application/json` (payload máx. `48 KB`).
- **Allowlist de Linguagens:** `nodejs`, `java`, `csharp`, `cpp`, `go`, `rust`, `php`.
- **Limites Estritos:** código `<= 32 KB`, `stdin` `<= 4 KB`, CPU `5s`, memória `128 MB`, stdout/stderr truncados em `16 KB`, timeout HTTP ao provedor `15s`.
- **Rate Limit em 2 Níveis:** RPC `consume_code_runner_rate_limit` (timeout `3s`, **`10 req/min`**, **cooldown `3s`**); em falha transitória do RPC, fallback local degradado (**`3 req/min`**, **cooldown `10s`**).
- **Códigos Estruturados de Erro (`{ code, error, retryAfterSeconds? }`):** `unauthorized` (`401`), `validation_error` (`400`/`413`), `service_not_configured` (`503` quando `SANDBOX_API_URL` não está definido — nunca expõe nomes de env vars), `rate_limited` (`429`), `timeout` (`504`), `service_unavailable` (`503`).

### 2.4 `POST /functions/v1/turn-credentials` (`supabase/functions/turn-credentials/index.ts`)
Emite servidores ICE (STUN + TURN temporário Cloudflare) para chamadas WebRTC (`VoiceCallSessionManager`).
- **Headers:** `Authorization: Bearer <jwt>` (timeout de validação `/auth/v1/user`: `5s`). `Cache-Control: no-store`.
- **Provedor:** `POST https://rtc.live.cloudflare.com/v1/turn/keys/<KEY_ID>/credentials/generate-ice-servers` com `{ ttl: 14400 }` (4h, timeout `8s`), removendo URLs na porta `:53` (bloqueada por browsers).
- **Respostas:** `200 { iceServers: RTCIceServer[] }` · `401 { error: "unauthorized" }` · `503 { error: "turn_not_configured" | "auth_unavailable" }` · `502 { error: "turn_provider_error" }` · `504 { error: "turn_provider_timeout" }`.

---

## 3. Buckets do Supabase Storage (`storage.buckets`)

| Bucket | Público? | Limite de Tamanho | MIMEs Permitidos | Padrão de Path & Políticas RLS (`storage.objects`) |
| :--- | :---: | :--- | :--- | :--- |
| **`chat-attachments`** | **Não** (URLs assinadas) | `5 MB` (`5_242_880` B) | Imagens (`png`, `jpeg`, `webp`, `gif`), Áudio (`webm`, `mp4`, `ogg`, `mpeg`, `wav`) e Arquivos seguros (código/texto/PDF/zip conforme `messaging-schemas.ts`) | Path `<conversation_id>/<sender_id>/<uuid>.<ext>`. `SELECT` e `INSERT` exigem `is_active_chat_member(<conv_id>)`; `DELETE` (`chat_attachments_delete_own`) restrito ao `sender_id` dono (acionado ao apagar mensagem ou conta). |
| **`profile-media`** | **Sim** (leitura pública) | `2 MB` (`avatar`, `nameplate`) · `3 MB` (`banner`, `background`) | `image/png`, `image/jpeg`, `image/webp` | Path `<auth.uid()>/<slot>-<id>.(png\|jpg\|jpeg\|webp)` sem `..`. Escrita/exclusão restritas à pasta `<auth.uid()>/`. Mídia é processada no cliente (`profile-media-processor.ts` remove EXIF e aplica crop) e limpa na Storage API antes de `delete_my_account`. Em caso de `user_blocks`, a UI/queries ocultam mídias customizadas entre bloqueados. |
| **`badge-media`** | **Sim** (leitura pública) | `512 KB` (`524_288` B) | `image/png`, `image/jpeg`, `image/webp` | Path `badges/<slug-id>.(png\|jpg\|jpeg\|webp)`. `INSERT`/`UPDATE`/`DELETE` exclusivos para `public.is_staff()`. |

> **Avatares Externos:** Além do slot `avatar` em `profile-media`, `profiles.avatar_url` aceita ícones locais `/icons/*`, `avatars.githubusercontent.com` e `*.googleusercontent.com` (preservando foto original do login Google).

---

## 4. Canais Supabase Realtime Privados (`config: { private: true }`)

Todos os canais exigem `private: true` no cliente e são autorizados em `realtime.messages` pelas políticas `codit_realtime_messages_select_authenticated` e `codit_realtime_messages_insert_authenticated`:

| Tópico | Regra de Autorização RLS | Eventos Principais & Origem |
| :--- | :--- | :--- |
| `codit:conv:<conversationId>` | `is_active_chat_member(conversationId)` | Typing, reações, edições, recibos de leitura e sincronização ao vivo na conversa aberta (`use-conversation-realtime.ts`). |
| `codit:call:<conversationId>` | `is_active_chat_member(conversationId)` | Presence WebRTC + sinais mesh (`offer`, `answer`, `ice-candidate`, `hangup`, `media-state`) em `voice-call-signaling.ts`. |
| `codit:user-inbox:<userId>` | `topic uuid = auth.uid()` | `message:notify` (emitido server-side por `on_chat_message_inserted` via `realtime.send`), `call:incoming` (`notify_incoming_call`) e `call:timeout`/`call:cancelled` (`send-push`). |
| `codit:notifications:<userId>` | `topic uuid = auth.uid()` | Alertas instantâneos de curtidas, comentários, pedidos/aceites de amizade e convites de grupo/colaboração (`use-notification-channels.ts`). |
| `codit:presence:<userId>` | `topic uuid = auth.uid()` | `postgres_changes` de `profile_presence` dos usuários visíveis na tela (`presence-store.ts`). |
| `codit:collab:<projectId>[:<sala>]` | `can_join_collab_topic(topic)`: só a sala atual do projeto (dono ou colaborador `accepted` não bloqueado). A terceira parte aparece depois da primeira perda de acesso | CRDT Yjs em `supabase-yjs-provider.ts` (máx. 4 peers, doc `<= 200k` chars): `yjs:update` (até 64 KB), `yjs:sync-step1/2` (até 260 KB), `yjs:awareness`, `yjs:ack` (a dona confirma o que recebeu), `collab:room-changed` (enviado pelo banco), `collab:revoked`. Mensagens levam `seed`, a origem do documento, para não misturar dois documentos criados em separado. |
| `codit:classlive:<classroomId>` | dono ou membro da turma | `postgres_changes` de `classroom_live_status`/`classroom_live_sessions` (RLS: aluno vê só a própria linha). |
| `codit:duel:<duelId>` | participante do duelo | `postgres_changes` de `code_duels` (placar ao vivo). |

---

## 5. Catálogo Completo de RPCs `SECURITY DEFINER` (`public.*`)

| Domínio | Função RPC (`supabase.rpc(...)`) | Parâmetros Principais → Retorno | Comportamento & Regras Críticas |
| :--- | :--- | :--- | :--- |
| **Educação & SM-2** | `record_lesson_attempt` | `(p_lesson_id, p_code, p_passed, p_passed_cases, p_total_cases, p_execution_ms?, p_hint_level_used?, p_failed_case_ids?)` → `RecordLessonAttemptRpcResult` | Grava `exercise_submissions`, avança `user_lesson_progress` monotonicamente, credita XP (50% se `p_hint_level_used >= 3`), atualiza `current_streak` UTC, desbloqueia badges (`first_lesson`, `streak_3`, `xp_250`, `track_finisher`, `python_fundamentals_complete`, `memory_keeper`) via `codit.profile_rpc` e agenda revisão SM-2 em `lesson_reviews`. |
| **Educação & SM-2** | `schedule_lesson_review` | `(p_lesson_id, p_passed, p_hint_level_used?, p_reviewed_at?)` → `LessonReviewScheduleResult` | Recalcula `interval_days`, `ease_factor`, `repetitions`, `lapses` e `next_review_at` na `QuickPracticeModal`. |
| **Educação & SM-2** | `get_daily_challenge` / `complete_daily_challenge` | `(p_date?)` / `(p_lesson_id, p_code, p_passed, ...)` | Seleciona deterministicamente o desafio UTC do dia adaptado ao nível do aluno; `complete_daily_challenge` concede bônus de XP 1x/dia em `daily_challenge_completions` e badges `daily_challenger` / `daily_streak_7`. |
| **Trilhas & mini prova** | `get_track_unlock_states` · `get_track_exam` · `submit_track_exam` | `()` → `TrackUnlockStateRow[]` · `(p_track_id)` → `GetTrackExamRpcResult` · `(p_track_id, p_answers int[])` → `SubmitTrackExamRpcResult` | Estado de desbloqueio por trilha (`lock_reason` `tutorial`/`previous_level`). A prova só devolve as questões (sem gabarito) com a trilha aberta e todas as lições feitas. `submit` corrige no servidor (aprova com `CEIL(n*0.8)`), espera 60 s após reprovação (`P0001`), valida respostas (`22023`); gabarito e explicações só voltam na aprovação, junto com `unlocked_tracks`. |
| **Analytics** | `get_learning_retention_analytics` / `get_learning_analytics_summary` | `(p_track_slug?)` / `()` | Retorna funil de tentativas, aprovação, `retention_rate` e `due_reviews_count` por lição sem expor dados de terceiros. |
| **Colaboração IDE** | `invite_project_collaborator` · `respond_project_collaborator_invite` · `remove_project_collaborator` · `can_collaborate_on_project` · `get_project_collab_topic` | `(p_project_id, p_friend_id)` · `(p_project_id, p_accept)` · `(p_project_id, p_target_user_id?)` · `(p_project_id, p_user_id?)` · `(p_project_id)` | Exige amizade aceita e ausência de `user_blocks`; limita a 4 colaboradores ativos; persistência final em `sandbox_projects` continua exclusiva do `owner_id`. |
| **Perfil & Status** | `update_profile_customization` | `(p_avatar_path?, p_banner_path?, p_background_path?, p_background_preset?, p_background_opacity?, p_profile_font?, p_banner_preset?, p_accent_theme?, p_avatar_frame?, p_octopy_companion?, p_avatar_url?, p_update_avatar_url?, p_nameplate_type?, p_nameplate_preset?, p_nameplate_path?, p_nameplate_image_url?, p_update_nameplate?)` → `ProfileRow` | Única via autorizada (`codit.profile_rpc = '1'`) para gravar mídia customizada, fonte, opacidade e nameplate em `profiles` (espelhados em `public_profiles`). |
| **Presença & Títulos** | `set_profile_presence` · `touch_profile_presence` · `get_my_title_progress` · `equip_title` | `(p_presence, p_status_text?, p_status_emoji?, p_expires_at?)` · `()` · `()` → `jsonb` · `(p_title_id?)` | Status personalizado, sinal de atividade (2 min) e títulos. |
| **Atividade** | `set_profile_activity` | `(p_name?)` → `boolean` | Jogo atual na linha de presença; `null` limpa. Reenvio a cada 2 min, vence em 5 min. |
| **Perfil & Status** | `update_profile_status` · `touch_last_seen` | `(p_status_text?, p_status_emoji?, p_status_gif_url?)` → `boolean` · `()` → `timestamptz` | Atualiza status público do Octopy (texto, emoji, GIF HTTPS permitido) e presença `last_seen_at`. |
| **Admin & Staff** | `is_founder` · `is_staff` · `admin_list_users` · `set_user_admin_role` | `()` · `()` · `(p_query?, p_limit?)` · `(p_target_user_id, p_is_admin)` | `admin_list_users` faz cast explícito `::TEXT` (evita erro PG `42804`) para staff; `set_user_admin_role` (`codit.founder_role_rpc = '1'`) é exclusivo do `founder` e jamais altera o próprio `founder`. |
| **Social & Ranking** | `get_friends_weekly_xp_ranking` · `get_profile_friend_count` · `are_users_friends` · `is_friend_with_current_user` | `()` → `FriendsWeeklyXpRankingRow[]` | Ranking soma XP ganho na semana UTC apenas do usuário autenticado e amigos `accepted` não bloqueados (zero PII). `are_users_friends` bloqueia enumeração de pares onde `auth.uid()` não participa. |
| **Chat & Voz** | `get_or_create_direct_conversation` · `create_group_conversation` · `add_group_conversation_members` · `remove_or_leave_group_member` · `rename_group_conversation` · `mark_conversation_read` · `edit_chat_message` · `search_conversation_messages` · `notify_incoming_call` | Ver `src/lib/supabase/database.types.ts` (`Functions`) | Operam com `codit.chat_rpc = '1'` (única forma de mutar `chat_conversation_members`), respeitam limite de 10 membros ativos por grupo, amizade obrigatória em DM, bloqueio bilateral e busca `ILIKE` escapada. |
| **Notificações & Push** | `mark_all_notifications_read` · `clear_read_notifications` · `register_push_device` · `register_web_push_device` · `unregister_push_device` | `(p_token)` / `(p_endpoint, p_p256dh, p_auth)` | Mantém até 10 dispositivos push por usuário (`android` FCM ou `web` VAPID) e limpa notificações lidas. |
| **Moderação & LGPD** | `are_users_blocked` · `record_privacy_consent` · `accept_privacy_terms` · `export_my_account_data` · `delete_my_account` | `(p_confirm_username)` → `boolean` | `record_privacy_consent` grava registro imutável em `privacy_consents` + atualiza `profiles`; `export_my_account_data` gera bundle JSON completo do titular; `delete_my_account` exige `@username` exato e remove `auth.users` em cascata. |
| **Rate Limits (`service_role`)** | `consume_ai_tutor_rate_limit` · `consume_code_runner_rate_limit` | `(p_user_id, ...)` → `{ allowed, retry_after_seconds }` | Execução revogada de `anon`/`authenticated` e concedida apenas a `service_role` (chamadas pelas Edge Functions). |

---

## Edge Function `ai-gateway` (assistente de IA)
- `POST /functions/v1/ai-gateway` com JWT. `action:"chat"` responde SSE (`meta|fallback|delta|tool|patch|usage|error|done`); `action:"models"` lista modelos da chave do usuário.
- Núcleo testável em `supabase/functions/_shared/ai/*`. Cota via `consume_ai_gateway_quota` (falha fechada); concorrência 2 por usuário em todas as instâncias (vaga com prazo de 180 s via `acquire_ai_gateway_slot`/`release_ai_gateway_slot`; sem confirmação da vaga: `503 quota_unavailable`); até 6 turnos de modelo. Espera do provedor: 90 s sem dados. Erros: `no_credit` (402 ou `insufficient_quota`), `auth_error`, `rate_limited`, `bad_request`, `model_not_found`, `too_long`, `overloaded` (503/529), `timeout`, `upstream_error`; o log guarda só status e código curto.
- Secrets: `AI_GATEWAY_KEY_<PROVIDER>`, `AI_GATEWAY_CLOUDFLARE_ACCOUNT_ID`, `CORS_ALLOWED_ORIGINS`.
- RPCs: `upsert_ai_credential`, `revoke_ai_credential`, `record_ai_patch_decision`, `export_my_ai_data`, `review_ai_provider_assessment` (founder), `admin_ai_usage_summary` (staff), `get_ai_credential_secret`, `consume_ai_gateway_quota`, `acquire_ai_gateway_slot` e `release_ai_gateway_slot` (somente `service_role`).

---

## Edge Function `github-bridge` (integração GitHub)
- Publicada com `--no-verify-jwt`: o `GET` recebe o callback OAuth do GitHub (`?code&state`) e o atalho `?action=authorize&state`; o `POST { action }` valida o JWT em `/auth/v1/user`.
- Ações: `status`, `connect_start { returnTo? }`, `connect_finish { finishToken }`, `disconnect` (revoga o grant), `list_repos`, `list_branches`, `get_tree`, `get_files` (até 20, 256 KB, só texto UTF-8), `link_project`, `push { projectId, message, newBranch? }` (Git Data API a partir de `sandbox_projects.files` salvo; `409 remote_changed` se a branch andou) e `set_featured_repos` (só públicos, até 6).
- **Conexão em 2 etapas (`20261218000001`):** o callback do GitHub não grava a conexão; guarda o token cifrado como pendente em `github_oauth_states` e redireciona para o `returnTo` com `?github_finish=<token>` (web: página atual; Android: `/auth/native-callback` → app; desktop: `http://127.0.0.1:<porta>/auth/callback`). O app chama `connect_finish` com o próprio JWT; se o fluxo foi iniciado por outra conta → `403 github_account_mismatch` (link de autorização repassado não prende o GitHub de quem clicou). `ACTIONS` usa `Object.hasOwn`; `assertRepo` recusa segmentos `.`/`..`.
- Token OAuth (escopo `public_repo read:user`; `repo read:user` só quando o connect pede `?acesso=privado`, opt-in "Incluir repositórios privados") cifrado AES-GCM em `github_connections`. Secrets: `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` (OAuth App com callback `${SUPABASE_URL}/functions/v1/github-bridge`) e `GITHUB_TOKEN_ENCRYPTION_KEY` (32 bytes base64). O login com GitHub usa outro OAuth App, configurado no provider do Supabase Auth.

## Edge Function `storage-cleanup` (limpeza de mídia de perfil)
- Apaga do bucket `profile-media` os arquivos sem referência em `profiles` e com mais de 24 h (lotes de 100, até 1.000 por execução), via RPC `list_orphan_profile_media` + API do Storage com a service role.
- Publicada com `--no-verify-jwt`; autenticação pelo cabeçalho `x-codit-cron-secret` (comparação em tempo constante com o secret `STORAGE_CLEANUP_SECRET`). Sem o cabeçalho certo responde `401`.
- Chamada pelo pg_cron `codit-profile-media-cleanup` (07:15 UTC) através de `public.invoke_profile_media_cleanup()`, que lê URL e segredo do Vault (`codit_storage_cleanup_url`, `codit_storage_cleanup_secret`). Resposta: `{ removed, freedBytes }`.

## 6. Navegação
[[INDEX]] · [[Banco-Dados]] · [[Arquitetura]] · [[Auth-Seguranca]] · [[Frontend]] · [[Capacitor-Android]] · [[Fluxos-Criticos]] · [[STATE]]

## Horário de silêncio (push)

`profiles.notification_prefs` aceita `quiet_hours_enabled`, `quiet_hours_start`/`quiet_hours_end` (`HH:MM`) e `quiet_hours_timezone` (IANA). `send-push` (`isWithinQuietHours` em `helpers.ts`) suprime pushes dentro da janela (cruzando a meia-noite), exceto `voice_calls`; dados inválidos nunca silenciam. Configurável em `/conta` > Notificações. Função publicada em produção.

## `lesson-ai-tutor`: rastreio e geração de exercícios
- Modo tutor aceita `rastreio?` (texto ≤1500 caracteres, de `summarizeTraceForTutor`): o prompt ganha o bloco `[RASTREIO]` com linha e variáveis do passo a passo.
- `{ modo: "gerar_exercicio", tema, linguagem: "javascript"|"python", nivel, observacoes }` (só dono de turma ou staff; senão `403`) pede um exercício em JSON (`responseMimeType`/`response_format`). A resposta continua `{ reply }`; o cliente (`classroom-lesson-service.ts`) valida com Zod e confere no sandbox (solução passa, código inicial falha) antes de `upsert_classroom_lesson`.
