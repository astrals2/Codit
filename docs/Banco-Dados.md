# Banco de Dados & Modelo Relacional — Codit (`TCC-Codit`)

## 1. Histórico Completo das 38 Migrações (`supabase/migrations/`)

> **Regra Imutável (`DEC-001`):** Nunca edite migrações já commitadas na `master`. Sempre adicione um novo arquivo `YYYYMMDDHHMMSS_descricao.sql` e espelhe imediatamente os tipos em `src/lib/supabase/database.types.ts`.

| # | Arquivo SQL | Entregas Estruturais |
| ---: | :--- | :--- |
| 01 | `20261122000001_init_profiles_and_sandbox_projects.sql` | Criação de `profiles`, `sandbox_projects`, trigger `handle_new_user()` e RLS base por `user_id`. |
| 02 | `20261123000001_enhance_profiles_and_projects.sql` | Customização inicial de perfil e suporte a 15 linguagens (`primary_language`, `runtime_target`, `version`). |
| 03 | `20261123000002_add_social_network.sql` | `public_profiles` (espelho sem PII), `friendships`, `project_likes`, `project_comments`. |
| 04 | `20261123000003_fix_grants_rls_and_username_cooldown.sql` | `GRANT`s de privilégio mínimo, cooldown de `30 dias` em `username` e `is_reserved_or_impersonation_username()`. |
| 05 | `20261124000001_sync_public_profile_customization.sql` | Sincronização de temas/molduras/Octopy em `sync_public_profile()`. |
| 06 | `20261124000002_add_embedded_messaging.sql` | `chat_conversations`, `chat_conversation_members`, `chat_messages` e RPCs de DM/grupo. |
| 07 | `20261124000003_add_app_appearance_preferences.sql` | `color_mode`, `app_theme`, `wallpaper_preset`, `wallpaper_intensity` em `profiles`. |
| 08 | `20261124000004_add_notifications_system.sql` | `notifications` (poda automática em 60 itens/usuário), `profiles.notification_prefs` e triggers sociais. |
| 09 | `20261125000001_add_android_push_notifications.sql` | `push_devices` (poda em 10/usuário) e triggers `pg_net` → `notify_push_edge_on_event()`. |
| 10 | `20261125000002_add_call_sessions_and_push_reply.sql` | `call_sessions` (`ringing` 60s, `active`, `missed`, `cancelled`, `ended`). |
| 11 | `20261126000001_harden_rls_and_soft_deleted_messages.sql` | Anti-enumeração em `are_users_friends`/`is_active_chat_member` e redação física `[Mensagem removida]` no soft-delete. |
| 12 | `20261126000002_harden_realtime_rls_and_security_definers.sql` | Políticas `codit_realtime_messages_*` em `realtime.messages`, revogação de `UPDATE` direto em `chat_conversation_members` (`codit.chat_rpc`), `notify_incoming_call` e fan-out `realtime.send`. |
| 13 | `20261126000004_add_python_track_and_telemetry.sql` | `tracks`, `lessons`, trilha Python, `client_error_logs`, `learning_lesson_attempts` e `get_learning_retention_analytics`. |
| 14 | `20261126000005_add_learning_mvp_and_gamification.sql` | Gamificação (`xp_total`, `current_streak`, `badges`, `onboarding_completed_at`), `user_lesson_progress`, `exercise_submissions`, `record_lesson_attempt` e seed inicial JS/Python. |
| 15 | `20261126000006_add_rich_chat_moderation_and_lgpd.sql` | `user_blocks`, `moderation_reports`, `chat_message_reactions`, `metadata_json`, `search_conversation_messages`, bucket `chat-attachments` e RPCs LGPD (`accept_privacy_terms`, `export_my_account_data`, `delete_my_account`). |
| 16 | `20261126000007_add_observability_and_learning_analytics.sql` | `error_events` e `get_learning_analytics_summary()`. |
| 17 | `20261127000001_add_sandbox_multifile_and_versions.sql` | `sandbox_projects.files` (JSONB) e `sandbox_project_versions` (histórico imutável do dono). |
| 18 | `20261127000002_add_failed_case_ids_to_lesson_attempts.sql` | `exercise_submissions.failed_case_ids`, 8º parâmetro `p_failed_case_ids` em `record_lesson_attempt` e badge `python_fundamentals_complete`. |
| 19 | `20261127000003_fix_lesson_markdown_and_precision.sql` | Normalização de `\n` em `lessons.content_md` e precisão IEEE 754 em `funcoes-e-calculos`. |
| 20 | `20261128000001_security_audit_hardening.sql` | Trigger `prevent_profile_role_escalation` (`codit.profile_rpc`), `GRANT SELECT` por coluna em `lessons` (oculta `solution_code`/`hints`), filtro `user_blocks` e `ai_tutor_rate_limits`. |
| 21 | `20261128000002_restore_google_profile_avatars.sql` | Libera URLs `googleusercontent.com` na constraint de `avatar_url` e restaura avatares preservados. |
| 22 | `20261203000001_chat_replies_edits_receipts_files.sql` | `reply_to_message_id`, `edited_at`, `edit_chat_message`, `is_valid_reply_target` e anexos `file` em `chat-attachments`. |
| 23 | `20261203000002_community_likes_and_weekly_ranking.sql` | `sandbox_projects.likes_count` desnormalizado por trigger, índices de cursor e `get_friends_weekly_xp_ranking()`. |
| 24 | `20261203000003_seed_more_tracks_and_lessons.sql` | Ampliação para 16 lições JS/Python publicadas com coluna/filtro `level` (`beginner` / `intermediate`). |
| 25 | `20261203000004_add_code_runner_rate_limits.sql` | `runtime_target` `'client_sql_wasm'`, tabela `code_runner_rate_limits` e RPC `consume_code_runner_rate_limit`. |
| 26 | `20261203000005_add_web_push_devices.sql` | `push_devices` multi-plataforma (`android` \| `web`, `p256dh`, `auth_secret`) e `register_web_push_device`. |
| 27 | `20261203000006_add_project_collaboration.sql` | `sandbox_project_collaborators`, RPCs de convite/aceite/remoção, revogação por `user_blocks` e RLS Realtime `codit:collab:<projectId>`. |
| 28 | `20261203000007_add_spaced_repetition_and_daily_challenge.sql` | `lesson_reviews` (SM-2), `daily_challenge_completions`, `schedule_lesson_review`, `get_daily_challenge` e `complete_daily_challenge`. |
| 29 | `20261203000008_add_chat_voice_messages.sql` | `message_type = 'audio'`, MIMEs de áudio em `chat-attachments` e política `chat_attachments_delete_own`. |
| 30 | `20261203000009_add_profile_preferred_locale.sql` | `profiles.preferred_locale` (`'system'`, `'pt-BR'`, `'en'`). |
| 31 | `20261204000001_add_privacy_consents.sql` | `privacy_consents` imutável, backfill legado e RPC `record_privacy_consent`. |
| 32 | `20261204000002_add_profile_media_and_customization.sql` | Bucket `profile-media`, colunas `avatar_path`, `banner_path`, `background_path`, `background_preset`, `background_opacity`, `profile_font` e RPC `update_profile_customization`. |
| 33 | `20261204000003_add_custom_profile_status.sql` | Status público do Octopy (`status_text`, `status_emoji`, `status_gif_url`) e RPC `update_profile_status`. |
| 34 | `20261204000004_cleanup_profile_media_on_account_delete.sql` | Tentativa inicial de trigger SQL sobre `storage.objects` (substituída na migração 35). |
| 35 | `20261204000005_remove_unsupported_storage_delete_trigger.sql` | Remove trigger direto em `storage.objects` (bloqueado pelo Supabase Storage); limpeza é feita via Storage API antes da RPC `delete_my_account`. |
| 36 | `20261204000006_founder_admin_badges_and_nameplates.sql` | Roles `founder`/`admin` (`is_founder()`, `is_staff()`), `badges`, `user_badges`, cache `discord_badges`, bucket `badge-media` e nameplates (`nameplate_type`, `nameplate_preset`, `nameplate_path`, `nameplate_image_url`). |
| 37 | `20261204000007_fix_admin_list_users_return_types.sql` | Cast explícito `::TEXT` nas colunas retornadas por `admin_list_users` (corrige erro PostgreSQL `42804`). |
| 38 | `20261204000008_sandbox_multifile_limits.sql` | `entry_file` e trigger `validate_sandbox_project_files()` (20 arquivos, 3 pastas, 200k chars/arq, 1M total, 19 extensões) em `sandbox_projects` e `sandbox_project_versions`. |

---

## 2. Catálogo Completo das 31 Tabelas (`public.*`)

### 2.1 Identidade, Governança Staff, Perfil & LGPD (5 tabelas)
1. **`profiles`** (PK `id UUID → auth.users ON DELETE CASCADE`):
   - **PII & Preferências Privadas (visíveis apenas ao dono):** `email`, `notification_prefs` (JSONB), `preferred_locale` (`system|pt-BR|en`), `color_mode`, `app_theme`, `wallpaper_preset`, `wallpaper_intensity`, `terms_accepted_at`, `privacy_version`, `last_activity_date`, `onboarding_completed_at`.
   - **Identidade & Gamificação:** `username` (`UNIQUE`, cooldown `30d`), `display_name`, `bio`, `skills`, `role` (`student|admin|founder`), `xp_total`, `current_streak`, `badges` (legado/conquistas), `discord_badges` (cache JSONB de `user_badges`), `last_seen_at`.
   - **Mídia, Estilo & Status:** `avatar_url`, `avatar_path`, `banner_preset`, `banner_path`, `background_preset`, `background_path`, `background_opacity` (`0..1`), `profile_font` (10 fontes), `accent_theme`, `avatar_frame`, `octopy_companion`, `nameplate_type` (`none|preset|image`), `nameplate_preset` (6 presets + `none`), `nameplate_path`, `nameplate_image_url`, `status_text`, `status_emoji`, `status_gif_url`.
   - **Guarda Anti-Escalação (`prevent_profile_role_escalation`):** Bloqueia qualquer `UPDATE` direto via PostgREST em `role`, `email`, `created_at`, `xp_total`, `current_streak`, `last_activity_date`, `badges`, `discord_badges`, `terms_accepted_at`, `privacy_version`, `avatar_path`, `banner_path`, `background_path`, `background_preset`, `background_opacity`, `profile_font` e `nameplate_*` (exige GUC `codit.profile_rpc = '1'` ou `codit.founder_role_rpc = '1'`).
2. **`public_profiles`** (PK `id UUID`): espelho sem PII mantido automaticamente pelo trigger `sync_public_profile()`. Legível por autenticados/público conforme RLS; **nunca** contém `email` ou `notification_prefs`.
3. **`privacy_consents`** (PK `id UUID`, `UNIQUE(user_id, document_type, document_version)`): trilha de auditoria LGPD **imutável** (`Update: never`, sem IP/User-Agent). RLS permite apenas `SELECT` pelo próprio titular; inserção ocorre exclusivamente via RPC `record_privacy_consent`.
4. **`badges`** (PK `id UUID`, `slug UNIQUE`): catálogo de emblemas administrativos (`name`, `description`, `color`, `icon_key`, `icon_url`, `is_system`, `is_founder_exclusive`, `sort_order`). Protegida por `protect_founder_badge()` (impede excluir/alterar o emblema `founder` ou criar outro `is_founder_exclusive = TRUE`).
5. **`user_badges`** (PK `(user_id, badge_id)`): atribuições de emblemas feitas por `is_staff()`. Triggers `enforce_user_badge_rules()` e `on_user_badges_changed()` impedem atribuir `founder` a terceiros e recompilam `discord_badges` em `profiles` + `public_profiles`.

### 2.2 Currículo, Progresso, SM-2 & Analytics (7 tabelas)
6. **`tracks`** (PK `id UUID`, `slug UNIQUE`): trilhas publicadas (`language`: `javascript|python`, `difficulty`, `level`, `estimated_minutes`, `order_index`, `is_published`).
7. **`lessons`** (PK `id UUID`, `UNIQUE(track_id, slug)`): **Segurança de Colunas** — `REVOKE SELECT` na tabela inteira e `GRANT SELECT` explícito apenas nas colunas públicas (`id`, `track_id`, `slug`, `title`, `summary`, `content_md`, `starter_code`, `language`, `level`, `xp_reward`, `test_cases`, `assertions_json`, `order_index`, `is_published`, `created_at`, `updated_at`), ocultando `solution_code` e `hints` de consultas client-side.
8. **`user_lesson_progress`** (PK `(user_id, lesson_id)`): estado monotônico (`not_started` → `in_progress` → `completed`), `attempts_count`, `best_code`, `xp_awarded`, `completed_at`.
9. **`exercise_submissions`** (PK `id UUID`): histórico append-only de tentativas (`code`, `passed`, `passed_cases`, `total_cases`, `execution_ms`, `xp_earned`, `failed_case_ids TEXT[]`).
10. **`learning_lesson_attempts`** (PK `id UUID`): telemetria analítica granular por tentativa usada em `get_learning_retention_analytics`.
11. **`lesson_reviews`** (PK `(user_id, lesson_id)`): estado SM-2 (`next_review_at`, `interval_days`, `ease_factor`, `repetitions`, `lapses`, `reviews_total`, `reviews_passed`, `last_quality`). Escrita exclusiva via RPC.
12. **`daily_challenge_completions`** (PK `(user_id, challenge_date)`): garante bônus diário idempotente 1x por data UTC (`lesson_id`, `xp_bonus`, `hint_level_used`).

### 2.3 Estúdio Multi-Arquivo, Versões, Colaboração & Social (8 tabelas)
13. **`sandbox_projects`** (PK `id UUID`): projetos de 15 linguagens (`primary_language`, `runtime_target`, `source_code`, `files JSONB`, `entry_file VARCHAR(180)`, `visibility` `private|friends|public`, `likes_count`, lock otimista `version`, soft-delete `deleted_at`).
    - **Trigger `trg_sandbox_projects_validate_files` (`validate_sandbox_project_files`):** máx. **20 arquivos**, máx. **3 níveis de pastas** (4 segmentos), segmento `<= 60` chars, sem path traversal (`..`, `\`, `/`), **19 extensões permitidas** (`.py`, `.js`, `.mjs`, `.ts`, `.jsx`, `.tsx`, `.html`, `.css`, `.json`, `.sql`, `.md`, `.txt`, `.java`, `.cs`, `.cpp`, `.h`, `.go`, `.rs`, `.php`), `<= 200.000` chars/arquivo e `<= 1.000.000` chars totais.
    - **RLS de Leitura:** dono, colaboradores `accepted` ou `can_view_sandbox_project(id)` (que checa `visibility`, amizade e ausência de `user_blocks`). **RLS de Escrita (`UPDATE`/`DELETE`):** exclusivamente `user_id = auth.uid()`.
14. **`sandbox_project_versions`** (PK `id UUID`, `UNIQUE(project_id, version)`): snapshots históricos (`source_code`, `files`, `entry_file`, `summary`). RLS estrito ao dono (`user_id = auth.uid()`) e validado pelo mesmo trigger `validate_sandbox_project_files`.
15. **`sandbox_project_collaborators`** (PK `id UUID`, `UNIQUE(project_id, collaborator_id)`): status `pending|accepted|declined|revoked`, `role = 'editor'`. Apenas `SELECT` direto liberado; mutações somente via RPCs `invite_project_collaborator` / `respond_project_collaborator_invite` / `remove_project_collaborator`.
16. **`friendships`** (PK `id UUID`): solicitações e amizades (`requester_id`, `addressee_id`, `status`: `pending|accepted|declined`), protegida por `guard_friendship_update()` e bloqueada se existir linha em `user_blocks`.
17. **`project_likes`** (PK `(project_id, user_id)`): curtidas em projetos visíveis; trigger `sync_sandbox_project_likes_count()` mantém `sandbox_projects.likes_count` e `notify_on_project_like()` gera notificação.
18. **`project_comments`** (PK `id UUID`): comentários (`1..500` chars) em projetos visíveis; dispara `notify_on_project_comment()`.
19. **`user_blocks`** (PK `(blocker_id, blocked_id)`): bloqueio bilateral imediato. Triggers `on_user_block_inserted()` e `on_user_block_revoke_project_collab()` removem amizades existentes e revogam colaborações ativas entre os dois usuários.
20. **`moderation_reports`** (PK `id UUID`): denúncias estruturadas (`target_type`: `user|project|message`, `reason`, `details`, `status`). `INSERT` pelo denunciante autenticado; leitura restrita a moderação/staff.

### 2.4 Mensagens Ricas, Chamadas, Notificações & Push (7 tabelas)
21. **`chat_conversations`** (PK `id UUID`): `kind` (`direct` com `direct_pair_key` único ou `group` com `title`), `last_message_at`, `last_message_preview`.
22. **`chat_conversation_members`** (PK `(conversation_id, user_id)`): `role` (`owner|member`), `left_at`, `last_read_at`. **Segurança Crítica:** `UPDATE` direto na tabela é revogado + bloqueado por `guard_chat_member_direct_update()` a menos que `codit.chat_rpc = '1'`; trigger `enforce_chat_member_limits()` impõe máximo de **10 membros ativos**.
23. **`chat_messages`** (PK `id UUID`): `message_type` (`text|system|code|image|file|audio|project_share`), `content`, `metadata_json`, `reply_to_message_id`, `edited_at`, `deleted_at`.
    - `INSERT` exige `can_send_chat_message(conversation_id)` (membro ativo + em DMs exige `are_users_friends` e ausência de `user_blocks`).
    - Soft-delete (`deleted_at IS NOT NULL`) aciona `on_chat_message_soft_deleted()`, que sobrescreve fisicamente `content := '[Mensagem removida]'` e limpa `metadata_json := '{}'::jsonb` no banco para impedir vazamento via RLS/Realtime.
24. **`chat_message_reactions`** (PK `(message_id, user_id, emoji)`): 6 emojis permitidos (`👍`, `❤️`, `🔥`, `🚀`, `👏`, `👀`) restritos a membros ativos.
25. **`call_sessions`** (PK `id UUID`): coordena chamadas em toque/ativas (`conversation_id`, `caller_id`, `status`, `has_video`, `answered_by`, `expires_at` +60s).
26. **`notifications`** (PK `id UUID`, `entity_key` deduplicado): centro de alertas in-app (`recipient_id`, `actor_id`, `category`, `is_read`), podado automaticamente nos **60 registros mais recentes** por destinatário.
27. **`push_devices`** (PK `id UUID`): tokens FCM (`platform = 'android'`) e inscrições Web Push (`platform = 'web'`, `p256dh`, `auth_secret`), podado nos **10 dispositivos mais recentes** por usuário.

### 2.5 Observabilidade & Rate Limits Persistentes (4 tabelas)
28. **`client_error_logs`** (PK `id UUID`): telemetria sanitizada zero-PII de usuários autenticados (`source`: `window_error|unhandled_rejection|problem_details|pyodide_worker`, `INSERT` only para `authenticated`).
29. **`error_events`** (PK `id UUID`): eventos estruturados de observabilidade e diagnósticos WebRTC (`webrtc:*`), aceitando `INSERT` controlado sem `SELECT` público/autenticado.
30. **`ai_tutor_rate_limits`** (PK `user_id UUID`): janela deslizante/contador da Edge Function `lesson-ai-tutor` (acesso exclusivo `service_role` via RPC).
31. **`code_runner_rate_limits`** (PK `user_id UUID`): janela/cooldown da Edge Function `code-runner` (acesso exclusivo `service_role` via RPC).

---

## 3. Flags Transacionais Internas (GUC `set_config(..., true)`)

Ao escrever ou auditar RPCs `SECURITY DEFINER` em PL/pgSQL, respeite os 3 guardas transacionais locais (`is_local = true`, sempre limpos em blocos `BEGIN ... EXCEPTION WHEN OTHERS`):

| GUC Setting | Trigger que Inspeciona | Finalidade |
| :--- | :--- | :--- |
| `codit.profile_rpc = '1'` | `prevent_profile_role_escalation` (`public.profiles`) | Autoriza RPCs internas (`record_lesson_attempt`, `complete_daily_challenge`, `record_privacy_consent`, `update_profile_customization`, `refresh_user_discord_badges_cache`) a atualizar XP, streak, badges, consentimento e mídia sem abrir brecha no `UPDATE` direto do cliente. |
| `codit.founder_role_rpc = '1'` | `prevent_profile_role_escalation` (`public.profiles`) | Autoriza exclusivamente `set_user_admin_role()` (após validar `public.is_founder()`) a alternar `role` entre `'student'` e `'admin'`. |
| `codit.chat_rpc = '1'` | `guard_chat_member_direct_update` (`public.chat_conversation_members`) | Autoriza apenas RPCs oficiais de conversa (`mark_conversation_read`, `add_group_conversation_members`, `remove_or_leave_group_member`, `on_chat_message_inserted`) a modificar membros e `last_read_at`. |

---

## Migração `20261205000002_add_anthropic_byok`
- Aceita `anthropic` em `ai_provider_credentials` e em `upsert_ai_credential`.

## Migração `20261205000001_add_ai_gateway`
- Tabelas: `ai_provider_assessments`, `ai_model_catalog`, `ai_provider_credentials` (segredo no Vault), `ai_user_quotas`, `ai_usage_events`, `ai_action_audit`.
- Regras no banco: modelo habilitado exige avaliação aprovada; `provider_free` exige `training_use` `no` ou `opt_out`; revogar avaliação desabilita modelos.
- Cotas padrão: 10/min, 40/dia, 600/mês; teto diário global subsidiado de US$ 5.

---

## 4. Navegação
[[INDEX]] · [[Backend]] · [[Auth-Seguranca]] · [[Arquitetura]] · [[Fluxos-Criticos]] · [[STATE]]

- `20261206000001_grant_call_push_access.sql`: `GRANT`s de `service_role` para a `send-push` (`are_users_friends`, `call_sessions`, `user_blocks`, `chat_messages`).

## Ledger de migrações (`20261207000001`)

Desde 2026-12-07 o histórico do Supabase CLI (`supabase migration list`) também está em dia: as 59 versões foram marcadas com `supabase migration repair`, e o script marca o CLI junto com o ledger. Ainda assim, aplique migrações pelo script. O ledger privado `codit_internal.applied_migrations` (fora do PostgREST, sem grants) é gerenciado por `scripts/apply-migrations.mjs` com `supabase link`: `status` lista pendentes, `baseline --through <versao>` marca as já aplicadas manualmente sem executar, e `apply --yes` executa cada pendente em transação.

## Fila de moderação (`20261207000002`)

`moderation_reports` ganhou `resolved_by`, `resolved_at` e `resolution_note` (<= 500). Staff (`is_staff()`) usa as RPCs `SECURITY DEFINER` `admin_list_moderation_reports(p_status, p_limit)` e `admin_resolve_moderation_report(p_report_id, p_status, p_note)` (status `reviewing`/`resolved`/`dismissed`); UI em `/admin` aba `Denúncias` (`admin-reports-tab.tsx`). O denunciante segue vendo só as próprias denúncias (RLS inalterada).

## Autoria de lições (`20261207000003`)

Staff cria e edita lições pelas RPCs `SECURITY DEFINER` `admin_list_tracks`, `admin_list_lessons(p_track_id)` e `admin_upsert_lesson(...)` (valida slug, limites, linguagem `javascript`/`python`; só publica com ao menos 1 teste/asserção). `lessons`/`tracks` continuam sem política de escrita; alunos só leem publicadas. UI em `/admin` aba `Lições` (`admin-lessons-tab.tsx`, `admin-lesson-schemas.ts`).

## Mensagem fixada (`20261207000004`)

`chat_conversations` ganhou `pinned_message_id`, `pinned_preview` (<= 160), `pinned_by`, `pinned_at`. Membros ativos usam a RPC `set_chat_pinned_message(p_conversation_id, p_message_id)` (`NULL` desafixa); não há UPDATE direto. O trigger `trg_chat_messages_clear_pin` limpa o pin quando a mensagem é apagada. UI: botão `Fixar`/`Desafixar` e faixa `Fixada` em `message-thread-panel.tsx`.

## Turmas (`20261207000005`)

Tabelas `classrooms`, `classroom_members`, `classroom_assignments` (RLS: dono ou membro só lê; **sem escrita direta**). RPCs `SECURITY DEFINER`: `create_classroom` (máx. 5 por dono), `join_classroom(p_code)` (máx. 100 alunos), `leave_classroom`, `remove_classroom_member`, `delete_classroom`, `assign_track_to_classroom`, `unassign_track_from_classroom`, `list_my_classrooms` e `get_classroom_progress` (só o dono; devolve @usuário, nome e contagem de lições concluídas, nunca e-mail). Helpers `is_classroom_owner/member`. Rota `/turmas` (`classrooms-workspace.tsx`, `src/modules/classroom/`), acessível pelo botão `Turmas` em `/trilhas`.

## Lições TypeScript (`20261207000006`, `20261207000007`)

`admin_upsert_lesson` aceita `language = 'typescript'`; o cliente transpila com Sucrase e valida como JavaScript. Trilha semeada `typescript-essencial` (3 lições).

## Lições SQL (`20261207000008`, `20261207000009`)

`admin_upsert_lesson` aceita `language = 'sql'`. Em lições SQL, `test_cases[].expression` é o SQL de preparação e `expected` são as linhas da última consulta (`src/modules/learning/sql-lesson-runner.ts`, sql.js). Trilha semeada `sql-na-pratica` (3 lições). Banco de cada execução é novo; use tabelas com nomes próprios (`*_lab`).

## Segurança e lições HTML (`20261207000010`, `20261207000011`)

`refresh_user_discord_badges_cache` sem `EXECUTE` para clientes. `join_classroom` grava falhas em `codit_internal.classroom_join_failures` e bloqueia após 10 códigos inválidos por hora (código inválido retorna `NULL`). `is_staff()` exige `aal2` quando o usuário tem fator MFA verificado. `admin_upsert_lesson` aceita `language = 'html'`; nas lições HTML a `expression` roda sobre `document` (trilha `html-css-pratica`, 3 lições).

## Menções em grupos (`20261207000012`)

Trigger `trg_chat_message_mention_notify` em `chat_messages`: `@usuario` de membro ativo de grupo gera notificação `message` (pref. `messages`, `entity_key = mention:<id>`), no máximo 5 por mensagem.

## Painel de saúde (`20261207000013`)

RPC `admin_health_summary(p_hours)` (só `is_staff()`): agregados de `client_error_logs`, `call_sessions`, `push_devices`, `notifications` e `learning_lesson_attempts`, sem dados pessoais.

## Funil de alunos novos (`20261219000001`)

RPC `admin_product_funnel(p_days)` (só `is_staff()`, janela 1–365 dias): coorte de `profiles` criados no período e contagens de quem tentou/passou numa lição (`exercise_submissions`), voltou após 1 e 7 dias e fez prova (`track_exam_attempts`). `eligible_d1`/`eligible_d7` são a base dos retornos. Nenhum evento novo é coletado. Cliente: `src/modules/admin/admin-funnel.ts`, seção em `admin-health-tab.tsx`.

## Exclusão de conta sem trigger de storage (`20261219000002`)

Reaplica `20261204000005`: remove `trg_cleanup_profile_media_for_deleted_user` de `auth.users`. O Supabase recusa `DELETE` direto em `storage.objects` (`storage.protect_delete`), então o trigger abortava toda exclusão de usuário. A mídia órfã fica com a Edge Function `storage-cleanup`. Não recriar limpeza de storage em trigger.

## Notificações de turma (`20261207000014`)

Extensão `pg_cron` ativada. Categoria `classroom` (preferência `classrooms`) em `notifications`. Trigger `trg_classroom_assignment_notify` avisa os alunos quando o professor atribui uma trilha. Job `codit-classroom-due-reminders` (`0 12 * * *`, 9h em São Paulo) chama `notify_classroom_due_reminders()`: lembrete no dia anterior e no dia do prazo para quem ainda não concluiu a trilha.

## Reconciliação de funções (`20261207000015`)

O corpo de 4 funções no remoto divergia do repositório: `normalize_profile_username`, `generate_unique_username` e `guard_friendship_update` estavam na versão anterior a `20261123000003`, e `get_learning_analytics_summary` devolvia o formato de `get_learning_retention_analytics`, o que quebrava o card de progresso em `/trilhas`. A migração repete as definições atuais. Para detectar nova divergência, compare `md5` do `prosrc` remoto com a última definição local.

## Limite de telemetria e retenção (`20261207000016`)

O gatilho `throttle_error_event_insert` (BEFORE INSERT em `error_events` e `client_error_logs`) descarta em silêncio mais de 30 linhas/min por usuário. As janelas ficam em `error_event_rate_limits` (sem acesso de cliente). O job `codit-purge-operational-data` (`30 6 * * *`) chama `purge_expired_operational_data()`, que apaga após **90 dias**: `error_events`, `client_error_logs`, `notifications`, `call_sessions` encerradas e `ai_usage_events`.

## Vagas simultâneas do ai-gateway (`20261207000017`)

A tabela `ai_gateway_inflight` guarda as reservas, com `expires_at` como prazo. `acquire_ai_gateway_slot(p_user_id, p_max_concurrent, p_ttl_seconds)` devolve o UUID da vaga, ou `NULL` se a conta já tem o máximo. `release_ai_gateway_slot(p_slot_id)` libera a vaga. As duas são só para `service_role`. O limite vale entre instâncias da Edge Function.

## Busca trigram (`20261207000018`)

`pg_trgm` (schema `extensions`) com índices GIN em `public_profiles.username/full_name`, `sandbox_projects.title/description` e `chat_messages.content` (os dois últimos parciais, só linhas com `deleted_at IS NULL`). Eles atendem os `ILIKE '%termo%'` da comunidade e de `search_conversation_messages`.

## GIF e fontes de perfil (`20261207000019`)

- Bucket `profile-media`, políticas, CHECKs de `*_path` e `update_profile_customization` aceitam `.gif`.
- `profile_font` ganha `nunito`, `montserrat`, `playfair_display`, `source_code_pro`, `comfortaa`, `orbitron`, `dancing_script`, `pacifico`, `press_start_2p`.

## Status/presença e títulos (`20261208000001`, `20261208000002`)
- `profiles.{presence_pref,status_expires_at,active_title_id}`; `public_profiles.active_title_id`; texto do status até 60 caracteres.
- `profile_presence` (público já sanitizado: invisível = `offline` sem texto/atividade; RLS autenticado, oculto entre bloqueados; Realtime). Escrita só via `set_profile_presence` / `touch_profile_presence`.
- `titles` (catálogo + seed de 10) e `user_titles` (SELECT só do dono). Concessão por triggers + `evaluate_user_titles`; `equip_title` e `get_my_title_progress`. Notificação categoria `achievement`.
- Trigger `hide_last_seen_when_invisible` zera `last_seen_at`; `export_my_account_data` inclui `titles`.

## Atividade/jogo atual (`20261209000001`)
- `profile_presence.{activity_name,activity_seen_at}` (até 64 caracteres, sem caracteres de controle). Trigger `hide_activity_when_offline` zera ambos em `offline`/invisível.
- Escrita só via `set_profile_activity(p_name?)`; com nome, também registra presença (app minimizado durante o jogo).

## Correção `set_user_admin_role` (`20261209000002`)
- Produção tem `profiles.full_name` como `TEXT` (migrações declaram `VARCHAR(120)`). Funções `RETURNS TABLE` precisam de cast explícito nas colunas de `profiles`.

## Diferenciais de aprendizagem (`20261210000001`)
- **Conceitos:** `lessons.concepts TEXT[]` (máx. 6, índice GIN, backfill por palavra-chave) e RPC `get_concept_mastery()` (conclusão, falhas em `exercise_submissions`, revisões SM-2 e próxima lição por conceito).
- **Exercícios da turma:** `tracks.classroom_id` (trilha privada `turma-<hex>` por turma, RLS `tracks_select_classroom`, `can_access_track`); fica fora do desafio diário e de certificados. RPCs `upsert_classroom_lesson`, `archive_classroom_lesson`, `list_classroom_lessons` (só o dono; inclui a solução).
- **Replay (LGPD):** `classroom_members.replay_consent` + tabela `lesson_attempt_timelines` (eventos JSONB ≤256 KB, 20 por lição, retenção 90 dias). Professor só vê com consentimento e em lição de trilha atribuída (`can_view_attempt_timelines`). RPCs `save_lesson_attempt_timeline` (30/10 min), `set_classroom_replay_consent`, `list_attempt_timelines`, `get_attempt_timeline`.
- **Aula ao vivo:** `classroom_live_sessions` (1 ativa por turma) e `classroom_live_status` (PK sessão+aluno; RLS: o próprio aluno ou o dono). RPCs `start_/end_classroom_live_session`, `get_my_active_live_sessions`, `report_classroom_live_status`, `send_classroom_live_note`.
- **Duelos:** `code_duels` (pending 24 h, active 30 min; categoria de notificação `duel`). Vitória só com `exercise_submissions` aprovada após `started_at`. RPCs `create_/respond_/cancel_code_duel`, `report_code_duel_progress`, `list_my_code_duels`.
- **Certificados:** `track_certificates` (código `CDT-XXXX-XXXX-XXXX`, único por usuário+trilha, só trilhas públicas concluídas). `issue_track_certificate`, `verify_track_certificate` (anon), `list_user_certificates` (respeita bloqueios).
- **Manutenção:** `purge_expired_learning_data()` via pg_cron `codit-purge-learning-data` (06:45 UTC); exportação LGPD inclui as novas tabelas.

## Conteúdo: trilha de Algoritmos (`20261211000001`)
- Seed idempotente (`ON CONFLICT (slug) DO NOTHING`): trilha `algoritmos-e-logica` (8 lições) e +17 lições em JS, Python, SQL e TS. Soluções verificadas contra os casos de teste antes de gerar o SQL.

## Qualidade de vida, moderação e comunidade (`20261211000002`)
- **`saved_messages`** (PK usuário+mensagem): só o dono lê/escreve; inserir exige ser membro ativo e a mensagem pertencer à conversa.
- **`staff_audit_log`** (append-only): só `is_founder()` lê. Escrita só por `write_staff_audit()` (SECURITY DEFINER, sem GRANT a clientes) via trigger `audit_staff_change()` em `user_badges`, `badges`, `moderation_reports`, `lessons`, `tracks`, `app_announcements`, `lesson_discussions` (delete) e `audit_profile_role_change()` em `profiles.role`.
- **`moderation_timeouts`** + RPC `staff_set_user_timeout(p_user_id, p_minutes, p_reason)`: staff silencia aluno por até 28 dias (`p_minutes <= 0` remove); não vale para staff nem para si. Trigger `enforce_moderation_timeout()` barra INSERT em `chat_messages`, `project_comments` e `lesson_discussions` com erro 42501 em pt-BR.
- **`app_announcements`**: avisos com tom, plataformas (`web`/`desktop`/`android`), janela `starts_at`/`ends_at` e link (`/` ou `https://`). Leitura pública só do que está no ar; escrita só staff.
- **`streak_freezes`**: trigger `apply_streak_freeze()` (BEFORE UPDATE de `current_streak`/`last_activity_date`) mantém a sequência quando falta exatamente 1 dia e há congelamento; ganha +1 a cada 7 dias seguidos (máx. 2). Sem linha = 1 disponível.
- **`lesson_discussions`** (FK `user_id` → `profiles`, flag `is_spoiler`) e **`lesson_discussion_votes`** (não vota no próprio). Leitura respeita `are_users_blocked`; apagar: autor ou staff.
- Validado em PGlite com stubs do Supabase e aplicado em produção em 2026-12-08 via `scripts/apply-migrations.mjs` (`20261210000001` só registrada com `baseline`: já estava no banco).

## Correções da auditoria (`20261212000001`, `20261212000002`)
- **`20261212000001`**: a policy de leitura de `app_announcements` chamava `is_staff()`, que `anon` não pode executar; todo visitante deslogado recebia `42501`. Agora são duas policies: `anon` vê só avisos no ar; `authenticated` vê os no ar ou todos, se for staff.
- **`20261212000002`**: +4 lições de HTML/CSS (links e imagens, formulário acessível, tabela, flexbox) e +3 de TypeScript avançado (uniões discriminadas, `Pick`/`Partial`, `Resultado<T>`). Soluções conferidas no Chromium e com sucrase; os códigos iniciais não passam. Idempotente.
- Ambas validadas em PGlite e aplicadas em produção em 2026-12-08.

## Limpeza de mídia de perfil (`20261212000003`)
- `list_orphan_profile_media(p_min_age_hours, p_limit)` (SECURITY DEFINER, só `service_role`): arquivos de `profile-media` sem referência em `profiles` (avatar, banner, fundo, nameplate) e com 24 h ou mais.
- `invoke_profile_media_cleanup()` (sem GRANT a clientes): lê URL e segredo do Vault e chama a Edge Function `storage-cleanup` com `pg_net`. Sem os segredos, não faz nada.
- pg_cron `codit-profile-media-cleanup` às 07:15 UTC. Aplicada em produção em 2026-12-08 e testada ponta a ponta (`200 {"removed":0}`).

## Auditoria v0.1.47 (`20261213000001`–`20261213000003`)
- `guard_exercise_submission_integrity()` (trigger `BEFORE INSERT` em `exercise_submissions`): quando `passed` e a lição tem casos de teste, recusa código igual ao `starter_code` (ignora espaços) e recusa a 9ª conclusão com XP em 10 min (`P0001`).
- `chk_profiles_octopy_status_gif` / `chk_public_profiles_octopy_status_gif`: só `*.giphy.com`, `media.tenor.com` e `c.tenor.com`; valores antigos fora da lista viram `NULL`.
- Tabela `voice_call_push_rate_limits` (RLS sem políticas) + `consume_voice_call_push_slot(p_user_id, p_conversation_id, p_cooldown_seconds = 10, p_max_conversations_per_hour = 20)`, só `service_role`.

## Integração GitHub & perfil profissional (`20261214000001`)
- `profile_portfolios` (PK `user_id`): `open_to_work`, `social_links` (x, youtube, instagram, devto, medium, behance; https ≤ 200), `featured_repos` (≤ 6). Leitura pública (autenticado respeita `are_users_blocked`); o dono grava, mas o trigger `guard_profile_portfolio_write` só deixa o service role mudar `featured_repos`.
- `github_connections` (token cifrado) e `github_oauth_states` (state SHA-256, 10 min, `purge_expired_github_oauth_states()`): RLS sem políticas, só service role.
- `sandbox_project_github_links` (PK `project_id`): repo, branch, `root_path`, `base_commit_sha`, `tracked_paths` (≤ 20). O dono lê; só a Edge Function `github-bridge` grava.
- `export_my_account_data()` encadeia `export_my_account_data_before_github()` e acrescenta `profile_portfolio`, `github_connection` (sem token) e `sandbox_project_github_links`.
- `20261214000002`: `GRANT` explícito ao `service_role` nas 4 tabelas acima (este projeto não concede privilégios padrão a tabelas novas; sem isso a `github-bridge` recebia `42501`).

## Nomes das trilhas Python (`20261215000001`)
- `fundamentos-python` vira "Python: primeiros passos" e `python-fundamentos` vira "Python na prática", com descrições que dizem para quem é cada uma (CONT-01).

## Tutorial, desbloqueio por nível e mini prova (`20261217000001`)
- **Tabelas:** `track_exam_questions` (5 questões por trilha; RLS sem política e `REVOKE` de `anon`/`authenticated`: o gabarito só é lido pelas RPCs; o seed escreve com a service role) e `track_exam_attempts` (nota, respostas; aluno lê só as próprias).
- **Regra (`_track_unlock_states(p_user_id)`):** tutorial (`tracks.category = 'tutorial'`) sempre aberto; iniciantes abrem com o tutorial concluído; intermediária/avançada pedem uma trilha concluída **da mesma linguagem** no nível anterior (sem esse nível: a avançada pede iniciante; sem nenhum: tutorial). "Concluída" = todas as lições + prova aprovada (4/5). Ficam abertas: trilha com progresso anterior, trilha de turma ou atribuída, staff.
- **Trava no servidor:** trigger `trg_guard_exercise_submission_track_unlock` (BEFORE INSERT em `exercise_submissions`) recusa com `42501`, exceto duelo pendente/ativo na lição. `_pick_daily_challenge_lesson_id` só sorteia trilhas abertas. `export_my_account_data` passa a incluir `track_exam_attempts` (wrapper `export_my_account_data_before_track_exams`).
- Validada em PGlite (Postgres WASM) com stubs: regras, trigger, cooldown, gabarito escondido e grants.

## Auditoria de segurança (`20261218000001`)
- **GitHub:** `github_oauth_states` ganha `finish_token_hash` (único parcial), `pending_token_ciphertext/iv`, `pending_scopes`, `pending_github_user_id/login` e `authorized_at`; a conexão só vira `github_connections` em `connect_finish` com o JWT do dono do fluxo. Purga após 20 min.
- **Progresso:** trigger `trg_exercise_submissions_completion_rate` (`guard_lesson_completion_rate`) recusa a 21ª lição **nova** concluída em 10 min. `issue_track_certificate` exige mini prova aprovada quando a trilha tem questões publicadas. A correção das lições continua no cliente (`p_passed`); prova e limite são o freio no servidor.
- **Mini prova:** `submit_track_exam` serializa por aluno/trilha (`pg_advisory_xact_lock`), espera progressiva `_track_exam_retry_after` (1, 2, 4… até 60 min após reprovações seguidas em 24 h, usada também por `get_track_exam`) e, em reprovação, `review` traz só `position`/`chosen` (sem `correct`).
- **Links:** `chk_notifications_link_href_same_origin` e `chk_app_announcements_link_same_origin` recusam `//`, `/\` e qualquer `\`.
- **Avatar:** `chk_profiles_avatar_url_trusted` fixa o host do projeto Supabase (antes qualquer `*.supabase.co`).
- **Storage:** `profile_media_select_public` → `profile_media_select_own` (listagem só da própria pasta; URLs públicas seguem valendo).

## Conteúdo fora das migrações e tipos checados (auditoria v0.1.47)
- **DB-02:** lições novas ficam em `content/tracks/<slug>.json` (formato em `content/schema.mjs`). `npm run content:check` valida (CI); `content:seed` faz upsert por slug com a service role; `content:export` traz as trilhas já publicadas para arquivos. O service role só tem `SELECT, INSERT, UPDATE` em `tracks` e `lessons` (`20261216000001`), então o seed nunca apaga nada. Migrações ficam só para schema.
- **DB-01:** `npm run db:types:check` gera os tipos com o Supabase CLI (`scripts/db-types/database.generated.ts`, fora do git) e falha se `database.types.ts` declarar tabela, coluna ou RPC inexistente ou omitir coluna de tabela declarada. Roda no job `rls-integration` do CI.

## Compartilhamento, feed de amigos e retrospectiva (`20261224000001`-`003`, não aplicadas)
- `profile_sharing_prefs` (feed opt-in `false`, visibilidade do mapa `friends`), RPC `set_profile_sharing_prefs`, `get_study_heatmap(p_user_id, p_days, p_tz_offset_minutes)` respeitando visibilidade e bloqueio.
- `activity_events` (kind `certificate|track_completed|exam_passed|streak_milestone|badge`, payload sem PII, só para quem optou, via triggers) e `activity_applause`; RPCs `get_friend_activity_feed(p_limit, p_before, p_before_id)` e `set_activity_applause`; categoria de notificação `applause`; retenção de 180 dias em `purge_expired_operational_data`; `export_my_account_data` inclui os novos dados.
- `get_my_year_in_review(p_year, p_tz_offset_minutes)`: só o próprio usuário, nada gravado.
## Gamificação W7 (`20261226000001`–`005`)

- `streak_pairs` (par ordenado, `pending|active`) + RPCs `invite/accept/leave_streak_pair`, `list_my_streak_pairs`; trigger em `profiles.last_activity_date` avança a dupla (mesmo dia UTC da sequência individual) e notifica o parceiro (categoria nova `streak`, preferência `streaks`).
- `league_groups`/`league_members` + `get_my_league()`: grupos de até 20 por liga e semana (segunda 00:00 UTC), ranking por soma de `exercise_submissions.xp_earned`, promoção/rebaixamento preguiçoso (top/últimos `min(5, n/4)`; sem XP não sobe). Regra espelhada em `src/modules/gamification/league.ts`.
- `badges.auto_rule` `{kind, threshold}` com CHECK; `award_auto_badges(uuid)` (service_role/triggers em lição, desafio, duelo, prova, sequência); staff: `admin_set_badge_rule`, `admin_preview_badge_rule`, `admin_apply_badge_rule`.
- `study_reminder_prefs` + `set_study_reminder_prefs`; `send_study_reminders()` (cron `codit-study-reminders`, `*/15`) usa `enqueue_user_notification`, que já dispara o `send-push` pelo webhook do Vault.
- `admin_lesson_dropoff(p_days)`: funil por lição (tentaram, passaram, mediana, pararam aqui), só `is_staff()`.
## Quiz ao vivo e resumo semanal (`20261227000001`, `20261227000002`)

Tabelas `live_quizzes`, `live_quiz_players`, `live_quiz_answers` (RLS; escrita só por RPC `SECURITY DEFINER`). Perguntas vêm de `track_exam*` e o gabarito só sai em `reveal_live_quiz`; pontos = 1000 × fator de rapidez em 20 s, calculados no servidor. RPCs: `create_live_quiz`, `join_live_quiz`, `start_live_quiz`, `next_live_quiz_question`, `reveal_live_quiz`, `end_live_quiz`, `answer_live_quiz`, `get_live_quiz_state`, `get_live_quiz_scoreboard`, `list_live_quiz_tracks`. Canal Realtime privado `codit:quiz:<id>` (policies em `realtime.messages`). `get_classroom_weekly_summary(p_classroom_id)` (dono ou staff): ativos, lições concluídas, parados 7+ dias, lições com mais erros e destaques, contra os 7 dias anteriores.

## Revisão de 2026-12-26 (`20261229000001`–`20261229000004`)
Exclusão de conta com conversas, dia de estudo em Brasília (liga semanal e cota de IA seguem em UTC), regras de mensagem no servidor e desafio do dia. Detalhes no cabeçalho de cada migração.

## Codit Connect (`20261230000001`, aplicada em produção em 2026-12-27)
`companion_sessions` e `companion_claim_failures`: RLS ligada, sem policy e sem grant (acesso só por RPC). RPCs `create/claim/get/approve/end_companion_session` derivam a conta de `auth.uid()`; segredos só em hash, uso único. Canal privado `codit:companion:<id>` liberado por `can_use_companion_topic`. Decisão e limites em [[ADR-codit-connect]].

## Leituras sem conta (`20261230000002`, aplicada em produção em 2026-12-27)
Tira de `anon` a leitura de `public_profiles`, `profile_portfolios`, `user_badges`, `get_profile_friend_count` e `get_study_heatmap`: a tela já exigia conta, mas a API listava todos os perfis com a chave pública do site. Seguem abertos trilhas e lições publicadas, `get_public_project`, `verify_track_certificate` e avisos. Só mexe em privilégios; o cabeçalho traz o desfazer.

## Nivelamento (`20261230000003`, aplicada em produção em 2026-12-27)
`get_track_placement` e `submit_track_placement` usam as questões da mini prova antes das lições (80%, espera crescente após erro). A tentativa fica em `track_placement_attempts` (cada pessoa só lê a sua, ninguém grava direto) e só muda `_track_unlock_states`: abre o próximo nível e dispensa o tutorial. Não conclui a trilha nem dá XP, emblema, certificado ou atividade, e nunca devolve gabarito. Vale para trilha pública iniciante ou já liberada, um nível de cada vez.

## Sala de colaboração (`20261230000004`, aplicada em produção em 2026-12-27)

O Realtime confere a permissão só na entrada do canal: medido no banco local, quem era removido continuava lendo e escrevendo. `sandbox_project_collab_rooms` (sem acesso direto) guarda a sala atual, e gatilhos em `sandbox_project_collaborators` e `friendships` a trocam quando alguém perde o acesso. A política `codit_realtime_collab_current_room` é restritiva: endereço antigo não entra mais. **Ao aplicar:** o aplicativo novo funciona com ou sem ela (`fetchCollabTopic` cai no endereço fixo); versões antigas instaladas deixam de colaborar ao vivo apenas nos projetos que já removeram alguém, até atualizar.

## Dicas escritas das lições (`20261230000005`, aplicada em produção em 2026-12-27)
- As lições já tinham três dicas no banco e nenhuma tela mostrava. `get_lesson_hints(p_lesson_id, p_open_level)` lista os títulos e entrega só o texto do que a pessoa abriu: a 1ª quando quiser, a 2ª depois de 1 tentativa e a 3ª depois de 3. Fora da vez, responde `LESSON_HINT_LOCKED`. Sem conta, só a 1ª das trilhas abertas.
- `user_lesson_progress.hints_opened` guarda o que o servidor entregou, e `record_lesson_attempt` usa esse número junto com o que o cliente informa: a 3ª dica vale metade do XP e o emblema de resolver sem dica não sai para quem abriu uma. O cliente não consegue mais esconder que usou dica.
- Aditiva. Para desfazer: `DROP` da função, reaplicar `record_lesson_attempt` de `20261229000002` e, por último, `DROP` da coluna. Sem a migração, a seção de dicas não aparece.
