# Codit — Estado Real do Projeto (`STATE`)

## 1. Status de Build, Release & Qualidade (`v0.1.62`)

- **Versão sincronizada em todas as plataformas:** `0.1.62` (`package.json`, `/api/v1/health`, `src-tauri/tauri.conf.json`, `installer/`, `src/lib/release-downloads.ts`, `android/app/build.gradle` `versionName "0.1.62"` / `versionCode 63`).
- **v0.1.62 (2026-12-27):** vidro líquido só no celular, tema natalino removido, mais 25 commits do `master` (chamadas, estúdio, i18n em inglês, trilhas sem conta).
- **v0.1.61 em produção (conferido por leitura em 2026-12-27):** as migrações até `20261229000004` estão aplicadas, e `send-push` e `storage-cleanup` foram atualizadas em 2026-12-26.
- **Codit Next (branch `claude/modest-shannon-y6vyg5`):** andamento por item em [[CODIT_NEXT_EXECUTION]]; recomendação, riscos e passos para publicar em [[CODIT_NEXT_REPORT]]. Cinco migrações (`20261230000001` a `…05`) foram aplicadas em produção em 2026-12-27, com autorização, e o site novo foi publicado no mesmo dia (`a20da46` na `master`).
- **Artefatos de distribuição (`astrals2/Codit` GitHub Releases):**
  - Web/PWA estática (`out/`) hospedada na Vercel (`https://codit-omega.vercel.app`) com `sw.js` `v3`.
  - Desktop Windows: `Codit_0.1.60_x64-setup.exe` + `.sig` (instalador portátil Octopy com payload compactado e suporte a `CODIT UPDATE`) + manifesto OTA `latest.json`.
  - Android: `Codit-mobile.apk` (`versionCode 58`).
- **Suíte de Verificação & CI (`.github/workflows/ci.yml`):**
  - **Suítes unitárias Vitest** (`tests/unit/*.test.ts`; contagem em `npm run docs:stats`) + cobertura `@vitest/coverage-v8` sobre `src/lib` e `src/modules`.
  - **1 suíte de integração PostgreSQL/RLS** (`tests/rls/rls-policies.integration.test.ts` rodando contra `supabase start` aplicando todas as migrações).
  - **Especificações E2E Playwright** (`tests/e2e/*.spec.ts`, com axe-core em todas e `a11y-public-pages` cobrindo as páginas públicas em computador e celular) servindo o export estático `out/` via `scripts/serve-static-out.mjs` com cabeçalhos/CSP idênticos ao `vercel.json`.
  - **Checks nativos automatizados:** `android-check` (`npm run android:sync` + `./gradlew assembleDebug`) e `tauri-check` (`cargo check` em `src-tauri/`) + testes Rust/Vitest de `installer/`.

---

## 2. Inventário Consolidado do que Está Pronto na `master`

### 2.1 Autenticação, Governança Staff & Conformidade LGPD
- **Auth Multiplataforma PKCE:** E-mail/senha + confirmação `token_hash` (`verifyOtp`) e Google OAuth PKCE na Web (`/auth/callback`), Desktop Tauri (`127.0.0.1:43823` → `codit://oauth-callback`) e Android (`/auth/native-callback` → `intent://` / App Links `autoVerify`), bloqueando `#access_token` implícito.
- **Hierarquia `founder` / `admin` & Emblemas (`20261204000006`, `20261204000007`):**
  - Papel `founder` único e imutável travado exclusivamente para o e-mail do fundador (`CHECK` + índice parcial `uq_profiles_single_founder` + triggers + `is_founder()`).
  - Rota `/admin` (`AdminWorkspace`) restrita a staff (`is_staff()`): CRUD de emblemas (`badges` + bucket `badge-media` + atribuição em `user_badges` sincronizada no cache `discord_badges`) e promoção/rebaixamento de `admin` exclusiva do `founder` (`set_user_admin_role`, `admin_list_users`).
- **Consentimento & Direitos LGPD (`20261204000001`, `/privacidade`, `/conta`):**
  - Tabela imutável `public.privacy_consents` + RPC `record_privacy_consent` acionada no cadastro por e-mail e no `PrivacyConsentGate` (modal único para contas OAuth ou atualização de política, sem bloquear `/privacidade` nem exclusão de conta).
  - Portabilidade completa em JSON (`export_my_account_data`) e exclusão irreversível confirmada por `@username` (`delete_my_account` + limpeza prévia via Storage API em `profile-media` e `chat-attachments` + revogação de push e `NativeSessionStore`).

- **GitHub (`20261214000001`, `github-bridge`):** login com GitHub (`signInWithOAuthProvider`), conexão de repositórios em `/conta#portfolio`, importação para o Estúdio (`GitHubImportModal`) e `Enviar ao GitHub` com commit pela Git Data API (`GitHubPushDialog`).
- **Perfil profissional:** `profile_portfolios` (aberto a oportunidades, 6 redes extras, até 6 repositórios em destaque) exibido em `/comunidade/perfil`.
- **Auditoria de segurança (`20261218000001`):** 16 achados corrigidos — conexão GitHub em 2 etapas (`connect_finish`), ponte Android `CoditNative` protegida por token e restrita ao documento do app, resposta rápida do push com o JWT do usuário (RLS/moderação), `call_sessions` amarradas à conversa, certificado exige mini prova, prova sem gabarito em reprovação + espera progressiva, limite de conclusões em sequência, teto de instruções no `ai-gateway`, `gerar_exercicio` só para dono de turma/staff, uma chave por provedor no tutor, sanitizadores de link contra `/\`, host Supabase fixo (avatar, Android, Tauri), loopback do desktop resistente a callback forjado, Mark-of-the-Web nos downloads e listagem do `profile-media` só da própria pasta.

### 2.2 Personalização de Perfil, Aparência, Shell & i18n
- **Perfil Rico & Mídia (`20261204000002`, `20261204000003`, `20261204000006`):**
  - Bucket `profile-media` com cropper acessível (`ProfileMediaCropModal`, 1:1 avatar e 3:1 banner/nameplate) e remoção client-side de metadados EXIF (`profile-media-processor.ts`).
  - **Banner isolado** no topo do `ProfileHeroCard`/`PublicProfileView` e **background contido** no corpo inferior com scrim adaptativo (`computeProfileContentScrimOpacity`) para contraste WCAG AA.
  - **10 fontes de perfil** self-hosted em `public/fonts/*.woff2` (`profile-fonts.ts`), **Status do Octopy** (texto, emoji e GIF HTTPS via `update_profile_status`) e **Nameplates estilo Discord** (`UserNameplateCard`: 6 presets ou imagem própria aplicados em `/conta`, `/mensagens` e `/comunidade`).
  - Botão de encerramento de sessão (`AccountSignOutSection`) com confirmação inline em `/conta` (desktop e mobile) e suporte completo a avatares `googleusercontent.com` com fallback sem PII (`UserAvatar`).
- **Temas, Navegação & Internacionalização (`20261203000009`):**
  - 6 temas (`data-ui-theme`), 8 papéis de parede procedurais CSS/SVG (`data-wallpaper`) e 3 intensidades (~52 bytes/usuário em `profiles`).
  - Shell responsivo único (`AppShell`: Sidebar fixa desktop `>= lg`, Top Bar + Bottom Tab Bar mobile `< lg` com safe-area), Paleta de Comandos `Ctrl+K` + atalhos `?`/`Ctrl+/` (`CommandPalette`) e fronteiras `error.tsx` / `global-error.tsx`.
  - Módulo `src/modules/i18n/` (`pt-BR` e `en`, persistido em `localStorage` + `profiles.preferred_locale`, sincronizando `html[lang]`) cobrindo navegação, paleta, aparência, auth e interface de trilhas/lições.
  - **Tema natalino removido (2026-12-27):** módulos `seasonal-*`, neve, pisca-pisca, banco/acúmulo de neve, gorro do Octopy, ícones em `public/icons/seasonal/` e `scripts/generate-seasonal-icons.mjs` saíram. Alias `LauncherChristmas` e os `ic_launcher_christmas*` ficam no manifesto só para não sumir o app do launcher de quem já tinha o alias ativo; `LauncherIconSwitcher` força o ícone padrão. Remover de vez numa versão futura. Sem migração SQL.

- **Configurações em categorias (`/conta`):** barra lateral estilo apps de chat (`SettingsShell`) com 8 seções. Novas preferências por dispositivo em `src/modules/settings/`: voz (microfone/saída, ganho do mic e volume das chamadas 0-200%, eco/ruído/AGC, entrar mudo, teste de nível; aplicadas em `webrtc-media.ts` e `RemoteAudioPlayer`), acessibilidade (tamanho do texto, alto contraste, reduzir animações, links sublinhados, foco reforçado via `data-*` em `<html>`) e privacidade (opt-out de telemetria de erros, ocultar prévia de mensagens em alertas locais, limpar dados locais preservando fila offline/push). Sem migração SQL.

### 2.3 Núcleo Educacional (`/trilhas`, `/trilhas/licao`)
- **`/trilhas` em 4 abas (`?aba=`):** Caminho (`LearningPath`: seletor de trilhas + caminho em zigue-zague estilo Duolingo), Praticar (desafio diário, revisões, lições travadas), Competir (duelos + ranking semanal; `?duelo=` abre aqui) e Progresso (XP, sequência, badges, domínio, analytics).
- **Currículo & Execução (`20261203000003`):** começou com 16 lições práticas (hoje 61 visíveis em `/trilhas`; novas lições entram por `content/tracks`, veja [[Banco-Dados]]) (JavaScript e Python, níveis `beginner`/`intermediate`), enunciados em Markdown sanitizado (`lesson-markdown.ts`), precisão numérica IEEE 754 e correção isolada em `iframe` (`4s` JS) ou Pyodide WASM `v0.27.4` (`45s` bootstrap / `5s` exec Python).
- **Tutor IA Socrático Octopy:** `LessonAiAssistant` integrado à Edge Function `lesson-ai-tutor` (`Gemini`/`OpenAI`, failover multi-chave, máx. 3 interações/lição, rate limit persistente `6 req/min` + fallback degradado `2 req/min`).
- **Revisão Espaçada SM-2, Desafio Diário & Analytics (`20261203000007`):**
  - Agendamento automático SM-2 em `lesson_reviews` (`record_lesson_attempt` + `schedule_lesson_review`), fila *"Revisar hoje"* e `QuickPracticeModal`.
  - Desafio diário determinístico por data UTC (`get_daily_challenge` / `complete_daily_challenge` em `daily_challenge_completions`, bônus de XP 1x/dia e badges `daily_challenger`, `daily_streak_7`, `memory_keeper`).
  - `LearningAnalyticsDrawer` com funil de aprovação, `failed_case_ids` recorrentes e taxa de retenção por lição (`get_learning_retention_analytics`), além de `FirstStepsCard` com atalho direto à próxima lição e lembretes locais opcionais.
- **Diferenciais (`20261210000001`, `v0.1.44`):** passo a passo da execução lido pelo Octopy, replay de tentativas com consentimento LGPD, corrida contra o próprio recorde, mapa de conceitos com próxima lição adaptativa, duelos entre amigos, aula ao vivo com pedido de ajuda, exercícios de turma gerados por IA e conferidos no sandbox, e certificados verificáveis em `/certificado`. Migração aplicada no projeto remoto em 2026-12-07 (`supabase db push`) e Edge Functions `lesson-ai-tutor`/`send-push` publicadas.

### 2.4 Estúdio Multi-Arquivo IDE, 4 Runners & Colaboração Yjs (`/projetos`)
- **IDE Completa & Mobile-Ready (`20261127000001`, `20261204000008`):**
  - Catálogo de **15 linguagens** (`language-catalog.ts`), editor **CodeMirror 6** (`SandboxCodeEditor`) com preferências por usuário (`fontSize` via `--codit-editor-font-size`, `tabSize` com `Prec.high`, quebra de linha, números de linha), formatação **Prettier** (`Shift+Alt+F` respeitando `tabSize`) e execução `Ctrl+Enter`.
  - Árvore multi-arquivo (`ProjectFileExplorer`, sem `<form>` aninhado) suportando até **20 arquivos**, **3 níveis de pastas**, **200k chars/arquivo**, **1M chars totais**, **19 extensões** e `entry_file`, validados no cliente (`sandbox-files-config.ts`) e por trigger no PostgreSQL (`validate_sandbox_project_files`).
  - Modo **IDE Tela Cheia** estilo VS Code (`requestFullscreen` + fallback CSS, 4 painéis redimensionáveis salvos em `ide-layout-prefs.ts`, abas reordenáveis, `QuickOpenModal` `Ctrl+P` e Octopy lateral) e suporte a teclado virtual mobile (`interactiveWidget: "resizes-content"`, `useVisualViewport`, `MobileCodeToolbar`).
  - Auto-save `1.5s` com lock otimista (`version`), histórico de snapshots (`sandbox_project_versions`) com diff linha a linha (`sandbox-diff.ts`), importação segura de imagem/arquivos e exportação/importação `.zip` com pastas (`fflate`).
- **4 Motores de Execução:**
  - `client_iframe`: HTML/CSS/JS + TypeScript e React JSX transpilados client-side via `sucrase` (`typescript-runner.ts`), resolvendo `<link>` e `<script src>` relativos entre arquivos do projeto e handshake `ping`/`ready` sem race condition.
  - `client_pyodide`: Python `v0.27.4` multi-arquivo (`import utils` entre módulos do projeto) em Worker dentro de `iframe` opaco (`45s` bootstrap / `5s` exec).
  - `client_sql_wasm`: SQLite em `sql.js` WASM Worker (`20s` bootstrap / `5s` exec) com schema de demonstração pré-populado.
  - `remote_judge0` / `remote_piston`: proxy autenticado `code-runner` para `nodejs`, `java`, `csharp`, `cpp`, `go`, `rust` e `php`, com estado explícito `service_not_configured` quando não há secrets de provedor remoto.
- **Colaboração em Tempo Real (`20261203000006`):** CRDT Yjs + `y-codemirror.next` (`SupabaseYjsProvider`) sobre canal privado `codit:collab:<projectId>` (até 4 colaboradores simultâneos, cursores/presença em `CollabPresenceBar`, convites/revogação via RPCs e corte automático por `user_blocks`).

- **Roadmap de qualidade (`v0.1.45`, migrações `20261211000001`/`20261211000002` aplicadas em 2026-12-08):** trilha Algoritmos + 25 lições; discussão por lição com spoiler (`LessonDiscussionPanel`); congelamento de sequência; card "Onde você travou" em `/trilhas` (`src/modules/roadmap/practice.ts`).
- **2026-12-11 (W8, Turmas, migrações `20261227000001`/`20261227000002` ainda não aplicadas no remoto):** quiz ao vivo (`/quiz?codigo=` jogador, `?host=<id>` apresentador; `src/modules/live-quiz`, `src/components/live-quiz`, canal privado `codit:quiz:<id>` só avisa mudança de estado, gabarito e pontuação no servidor) e resumo semanal da turma (`get_classroom_weekly_summary`, `ClassroomWeeklySummaryCard`, botão Copiar resumo). SQL não executado localmente (sem PGlite).
- **Auditoria pós-`v0.1.45` (2026-12-08, `docs/Auditoria-Bugs.md`):** B1–B10 corrigidos. Policy de avisos separada por papel (`20261212000001`, sem `is_staff()` para `anon`); buscas em segundo plano sem toast; dicas de SQL escondidas no build de produção (`toUserFacingDatabaseDetail`); barras fixas com `view-transition-name` próprio; admin com abas roláveis, alvos por @usuário e i18n; folha de ações da mensagem no toque (`MessageActionSheet`); +7 lições de HTML/CSS e TS avançado (`20261212000002`, 61 lições). Ambas aplicadas em produção.
- **Hoje, meta diária, presença de estudo e Advento (2026-12-11, W2):** painel "Hoje" no início logado (`src/components/today/`), meta 1/3/5 lições (`daily-goal.ts`, `getDailyGoalSnapshot()` para o widget Android), presença de estudo opt-in (`study-presence.ts`, migração `20261221000001`, não aplicada no remoto) e rota `/advento` (`advent.ts`, 24 lições existentes).
- **Mídia de perfil mais leve (2026-12-08):** limite de 3 MB em todos os espaços; GIF é reduzido ao tamanho do espaço (avatar 512 px, banner 1200×400, fundo 1600×900, nameplate 900×240) e regravado no aparelho (`src/modules/profiles/gif-transcoder.ts`, `ImageDecoder` + `gifenc`, até 120 quadros, mesma duração); sem `ImageDecoder`, o GIF precisa já caber no espaço. Arquivos sem dono são apagados todo dia pela Edge Function `storage-cleanup` (`20261212000003`). Badges com cache de 1 ano.

### 2.5 Comunidade, Mensagens Ricas, Voz, WebRTC & Push
- **Comunidade (`/comunidade`, `20261203000002`):** paginação por cursor, ordenação `recent` / `most_liked` (`likes_count`), busca `@username`, ranking semanal de XP entre amigos aceitos sem expor PII (`get_friends_weekly_xp_ranking`), curtidas/comentários, bloqueio bilateral (`user_blocks`) e denúncias (`moderation_reports`).
- **Mensagens Ricas (`/mensagens`, `20261203000001`, `20261203000008`):**
  - Tipos `text`, `system`, `code`, `image`, `file`, `audio` (notas de voz até 2 min em `VoiceNoteRecorder` + player `1x`/`1.5x`/`2x` com waveform em `ChatAudioAttachment`) e `project_share`.
  - Respostas (`reply_to_message_id`), edição de mensagens próprias (`edit_chat_message`), recibos de leitura (`last_read_at`), 6 reações, busca na conversa, grupos (`<= 10` membros) e layout `.codit-messages-viewport` com compositor compacto (`+`) e cabeçalho enxuto (`Voz`, `Vídeo`, menu `⋮`).
- **Chamadas WebRTC Resilientes & Diagnóstico (`v0.1.27`, Épico 6 Etapa 1):**
  - Malha polite-peer de áudio, câmera e tela (Web `getDisplayMedia` + Android `ScreenCaptureService`), fila de sinais pré-presence, confirmação de envio, watchdog de renegociação/ICE restart, timeout `60s` (`call_sessions`), `CallForegroundService` no Android, credenciais TURN temporárias via `turn-credentials` e telemetria `getStats()` zero-PII (`call-telemetry.ts`, auditável em [[call-diagnostics-report]]).
- **Fundos de conversa v2 (branch `feat/chat-wallpapers-v2`, 2026-12-09):** recurso liberado (flag `chatWallpapers` removida); padrão global + por conversa, claro/escuro, estilos de ofício, cores sólidas, desenhos por cima, imagem no IndexedDB por usuário, pílulas de legibilidade e entradas em Aparência e `Ctrl+K`. Plano e auditoria estética: `docs/Plano-Estetica-Wallpapers.md`.
- **Auditoria estética — Fase 2 (mesma branch):** aliases legados do `@theme` removidos (1371 usos migrados para `var(--*)`, guarda em `tests/unit/design-tokens.test.ts`); home mostra "Continuar" antes do hero para quem tem conta (`HomeHeroActions`); conflito de versão no Estúdio abre `ProjectConflictDialog` (baixar .zip antes de recarregar); Comunidade, Estúdio e login traduzidos (`community.*`, `studio.*`, `auth.*`).
- **Auditoria estética — Fase 3:** `components/ui/button.tsx` (botão único), `social/group-avatar.tsx` (mosaico de grupo), piso tipográfico 11/12px, área de toque 44px no toque, neve abaixo do conteúdo, menu "Projeto" no Estúdio, contraste em `--bg-code`.
- **QoL do chat (`v0.1.45`):** rascunho por conversa (`use-conversation-draft.ts`), colar/arrastar arquivos, ``` vira mensagem de código, formatação inline (`inline-format.ts`), mensagens salvas sincronizadas (`SavedMessagesDrawer`) e apagar com "Desfazer" (`emitUndoableToast`).
- **Admin e retenção (`v0.1.45`):** abas Moderação (silenciar temporário + auditoria só do founder) e Avisos (`AnnouncementBanner` global por plataforma); `WhatsNewDialog` uma vez por atualização; sons/vibração/movimento (`src/lib/feedback/`, `docs/design-system.md`).
- **Notificações & Push Multiplataforma (`20261203000005`):**
  - Centro in-app (`notifications`), Android FCM HTTP v1 `data-only` com `RemoteInput` offline (`NativeSessionStore`) e Web Push VAPID RFC 8291 (`aes128gcm` em `send-push/web-push.ts` + `sw.js`), expondo `webPushConfigStatus` (`configured`/`missing_vapid`/`unsupported`) e opção `hidePushPreview`.

---

### 2.6 Plataforma de IA e Workspace (commitada na `master` em `7f84869`; ativação em produção pendente)
- **Janelas (desktop `>= lg`):** consoles, previews e assistente internos (máx. 6), persistidos; console/preview destacáveis em `/projetos/janela?canal=<uuid>` (BroadcastChannel; só visualizadores).
- **Octopy:** o painel lateral do estúdio é o assistente. Migrações `001` e `002` (Anthropic) aplicadas por SQL e `ai-gateway` republicada em 05/12/2026. Histórico de migrações remoto alinhado em 2026-12-10: use `npx supabase db push --remote`. Seletor de modelo próprio; IDs com formato de chave são recusados.
- **AI Gateway:** Edge Function `ai-gateway`, migração `20261205000001_add_ai_gateway`, assistente com ferramentas de leitura e patch com aprovação, BYOK em `/conta`, aba `IA` em `/admin`.
- **Desktop:** terminal (xterm + PTY, máx. 4), agentes Codex e Claude via `sidecar/` (Node do usuário), MCP somente leitura (`sidecar/src/mcp.mjs`).
- **Verificado:** 72 arquivos Vitest, `tsc`, `next build`, `cargo test` (inclui PTY real), handshake real com `codex app-server` 0.171.0 sem enviar tarefa, smoke no Edge com backend e Tauri simulados, migração em PGlite.
- **Não verificado:** Edge Function (sem Deno), testes RLS e E2E (sem Docker), app Tauri empacotado, tarefa real em provedor ou agente, Claude Agent SDK real, Linux/macOS.

**Pendências para ativar:** aplicar a migração; publicar `ai-gateway`; definir `AI_GATEWAY_KEY_<PROVIDER>` (e `AI_GATEWAY_CLOUDFLARE_ACCOUNT_ID`); aprovar avaliações na aba IA ([[Plataforma-IA-Avaliacoes]]) e habilitar modelos em `ai_model_catalog`.

---

### 2.7 Auditoria `v0.1.47` (branch `fix/audit-v0.1.47`, `docs/AUDITORIA-v0.1.47.md`)
- **UX:** landing com desafio interativo; lição no celular em abas (enunciado / código e testes) com resumo de resultados; gates de visitante com prévia nas abas Praticar, Competir e Progresso; Turmas no menu; caminho numerado; login sem seletor de idioma; 404 com destinos; verificação de certificado com exemplo; vazios que orientam; animações sem quique; mono só para código.
- **Privacidade:** `/privacidade` reescrita (controlador e encarregado por `NEXT_PUBLIC_LEGAL_*`, bases legais, art. 14, operadores, retenção, direitos) e nova `/termos`; versão `2026-12` pede novo aceite. Relatórios de erro só com opt-in registrado (data + versão).
- **Segurança/plataforma:** CSP de fonte única (`csp.config.mjs` + `npm run csp:sync`, checada no `prebuild`); CSP estrita opcional com `NEXT_PUBLIC_SANDBOX_ORIGIN`; GitHub pede `public_repo` e só pede `repo` com opt-in; recursos fora do foco atrás de flags (`src/lib/feature-flags.ts`), inglês incluso.
- **Qualidade:** axe-core no Playwright; `db:types:check` e `content:check` no CI; `max-lines` como aviso; nenhum `exhaustive-deps` desligado; JS inicial menor (lição 617 para 432 KB gzip).

### 2.8 Widget Android de estudo (2026-12-10, frente W9)
- **2026-12-10:** `StudyWidgetProvider` (2×1 e 2×2) mostra sequência, meta do dia e próxima lição; toque abre a lição (`ACTION_OPEN_FROM_WIDGET`, rota lida das prefs privadas). Front: `src/lib/native-widget.ts` + `useWidgetSync()` no `AppChrome` → `CoditNative.updateWidget`/`clearWidget`; logout e `clearAuthSession` limpam. Meta diária ainda 0/0 (ligar `daily-goal.ts` no ponto marcado em `src/hooks/use-widget-sync.ts`).

### 2.9 Revisão criativa (2026-12-11, branch `feat/revisao-criativa`, sem push)
- **Frentes integradas:** W1 lição/trilhas (vitória, humor do Octopy, revisão de 60 s), W2 início/meta diária/presença/advento (`/advento`), W3 chat (blocos de código, "Pedir ajuda"), W4 voz e Estudar junto, W5 perfil/feed/cartões de imagem/`/retrospectiva`, W6 estúdio (`/p`), W7 gamificação/push/admin, W8 turmas e quiz ao vivo (`/quiz`), W9 widget Android. Detalhes nas linhas datadas de cada frente abaixo e nas notas de `docs/`.
- **Ligações:** vitória da lição compartilha cartão PNG (`share-card`, com fallback de link); widget lê `getDailyGoalSnapshot`; link "Revisão de 60 s" do painel Hoje abre a revisão relâmpago (`?revisao=1`); `send-push` conhece `applause` (preferência `achievements`) e `streak`.
- **Migrações novas:** `20261221000001` … `20261227000002` (frentes) + `20261228000001` (CHECK de `notifications.category` com todos os tipos) + `20261228000002` (exportação LGPD das tabelas novas). Rodaram em PGlite (95/96 do repositório; a única falha é `pg_trgm`, extensão ausente no stub); corrigido `20261226000003` (CHECK com subquery e gatilho com `NEW.winner_id`).
- **Pendências de produção:** aplicar as migrações; redeploy de `send-push` (e da Edge Function do tutor, se mudou); `content:seed` da trilha `caca-ao-bug`; agendar pg_cron (lembrete de estudo, limpeza); atualizar o texto de `/privacidade` com os dados novos.
- **Revisão final (2026-12-11):** quiz ao vivo ganhou banco próprio `live_quiz_question_bank` (seed dos cartões do relâmpago; escolha por linguagem, nunca lê `track_exam_questions`) e placar só com perguntas reveladas; ligas ignoram bloqueios e têm opt-out (`profile_sharing_prefs.league_enabled`, assinatura nova de `set_profile_sharing_prefs`); mapa de calor nasce `private`; aplauso usa a preferência `achievements`; gatilho de emblemas, lembrete de estudo e convite de dupla ficaram à prova de erro/spam; `?ajuda=` não grava timeline, não reporta à turma/estudo e restaura o rascunho. Migrações editadas no lugar (ainda não aplicadas em lugar nenhum).
- **Novo projeto (2026-12-11):** `new-project-language-picker.tsx` pergunta a linguagem antes de abrir o IDE; `starterCode` de `language-catalog.ts` agora é um Hello, World! por linguagem.

## 3. Pendências Operacionais Externas & Próximos Passos

> **Nota para a IA:** Os itens abaixo dependem de configuração de infraestrutura externa ou coleta de telemetria em produção — **o código-fonte correspondente já está implementado e testado na `master`**.

1. **[Execução remota compilada — ativa]:** `SANDBOX_API_URL` configurado (Judge0, provedor padrão). Smoke em produção em 2026-12-10: `nodejs` → `Accepted`.
2. **[Web Push VAPID — configurado]:** secrets `VAPID_*` no Supabase e `NEXT_PUBLIC_VAPID_PUBLIC_KEY` na Vercel.
3. **[Cloudflare TURN — configurado]:** `CLOUDFLARE_TURN_KEY_ID` e `CLOUDFLARE_TURN_KEY_API_TOKEN` presentes.
4. **[Decisão Baseada em Dados — WebRTC Etapa 2 (SFU LiveKit)]:** Após acumular `>= 20` sessões totais / `>= 10` sessões de grupo em `public.error_events` (`webrtc:call_summary`), rodar as queries de [[call-diagnostics-report]] para decidir entre manter mesh (`keep_mesh`) ou iniciar a Etapa 2 (`evaluate_sfu` para grupos).
5. **[GitHub — validação manual]:** Infra aplicada em produção (OAuth App único com 2 redirect URIs, provider GitHub ativo, 3 secrets, `20261214000001`–`20261214000002`, `github-bridge` publicada). Falta testar com conta real: login, conexão, importação e push.
6. **[Auditoria v0.1.47 — CSP estrita ligada na web em 2026-12-10; Android/desktop entram na próxima versão]:** `NEXT_PUBLIC_LEGAL_*` já na Vercel; `20261215000001`–`20261219000002` aplicadas e histórico remoto alinhado (`supabase migration list --remote`). Falta publicar `sandbox-host/`, validar lições num preview com `NEXT_PUBLIC_SANDBOX_ORIGIN` + `CODIT_STRICT_CSP=1` e só então ligar em produção e nos apps nativos; revisão jurídica de `/privacidade` e `/termos`.
7. **[Higiene Local Git]:** Arquivar/remover worktrees locais antigos já mergeados na `master` quando conveniente.

---

## 4. Navegação
[[INDEX]] · [[Arquitetura]] · [[Backend]] · [[Banco-Dados]] · [[Frontend]] · [[Auth-Seguranca]] · [[Capacitor-Android]] · [[Fluxos-Criticos]] · [[DESIGN]] · [[design-system]] · [[call-diagnostics-report]]

- 2026-12-05: chamadas com controles redondos e painel compacto, toque de chamada no Android e desktop, cor de destaque em hex. Migração `20261206000001` aplicada.
- 2026-12-07 (branch `fix/audit-2026-12-07`): auditoria aplicada.
  - Android: CSP `media-src` passa a aceitar `*.supabase.co` (notas de voz).
  - Chat e notificações: ressincronização ao reconectar, sem recargas duplicadas. O painel fecha quando a pessoa é removida do grupo. Há fila offline de texto.
  - Banco: migrações `015`–`018` aplicadas, e os dois ledgers (CLI e `codit_internal`) estão com 59/59. Detalhes:
    - correção do resumo de aprendizado em produção;
    - limite de telemetria e retenção de 90 dias;
    - vagas do `ai-gateway` no banco;
    - índices trigram.
  - Edge: CORS compartilhado, limite de 64 KiB no `send-push` e `delivery.ts`. As 5 funções foram republicadas.
  - Feed: sem `files`, com busca no servidor. Clonar um projeto agora copia todos os arquivos. O gerenciador WebRTC é carregado sob demanda. O `sw.js` é versionado pela versão do app.
  - Não feito:
    - CSP do Tauri sem `'unsafe-inline'`: os runners usam `iframe srcdoc`, que herda o CSP.
    - Divisão dos componentes React gigantes.
    - Migração ampla do i18n.
- 2026-12-07: chat e estúdio divididos em hooks; corrigidos o campo de mensagem cortado pela faixa offline e a bolha pendente fora da tela no celular. Verificação visual com Supabase simulado.
- 2026-12-07: telemetria da chamada extraída para `voice-call-telemetry.ts`; voz, câmera, tela e encerramento conferidos entre dois navegadores com Realtime simulado.
- 2026-12-07: release `v0.1.38` (`versionCode 39`). `fix/audit-2026-12-07` integrada à `master`.
- 2026-12-07: release `v0.1.39` (`versionCode 40`). Desktop: links externos (inclusive "Baixar instalador") não abriam porque a capability não concedia `opener:allow-open-url`.
- 2026-12-07: release `v0.1.40` (`versionCode 41`). Chamada não cai mais ao alternar microfone/fone (presence limitado + broadcast `call:state`); toque recebido mais alto; painel de chamada arrastável; avatar abre o perfil público e a engrenagem abre as configurações; GIF em avatar, banner, fundo e nameplate; 19 fontes; nameplate só por upload. Migração `20261207000019` aplicada em produção.
- 2026-12-07: release `v0.1.41` (`versionCode 42`). Perfil redesenhado (`/conta` e público), status/presença estilo Discord, 10 títulos por conquistas; foto enviada/GIF em chamada, notificações e listas (`resolveAvatarSrc`); rodapé da barra lateral (280px) com nameplate, microfone, áudio e ajustes (sair em Configurações > Segurança). Migrações `20261207000019`, `20261208000001/2` aplicadas em produção e `send-push` republicada.
- 2026-12-07: jogo atual no perfil (`modules/profiles/activity.ts`). Tauri detecta por lista fixa de processos (`src-tauri/src/activity.rs`, opt-in no modal de status); Web/Android usam nome manual. Atividade vence em 5 min sem reenvio. Migração `20261209000001` aplicada no remoto. Release `v0.1.42` (`versionCode 43`).
- 2026-12-07: nameplate ocupa todo o painel do usuário; banner do perfil menor no desktop (`18/5`, presets `h-48`); links clicáveis nas mensagens; bandeja de downloads in-app (anexos, exportação JSON, projetos). Release `v0.1.43` (`versionCode 44`).
- 2026-12-07: promoção/revogação de admin corrigida (`20261209000002`, erro `42804` em `set_user_admin_role`), aplicada em produção.
- 2026-12-08: release `v0.1.45` (`versionCode 46`). Movimento, sons e vibração; trilha Algoritmos + 25 lições; QoL do chat (rascunhos, arrastar/colar, mensagens salvas, desfazer); moderação com silenciar e auditoria; avisos globais; discussão por lição; congelamento de sequência. Migrações `20261211000001`/`20261211000002` aplicadas.
- 2026-12-08: release `v0.1.46` (`versionCode 47`). Correções da auditoria B1–B10 (erro na primeira abertura, barra piscando, admin e chat no celular, i18n parcial) e +7 lições de HTML/CSS e TypeScript avançado.
- 2026-12-08: release `v0.1.47` (`versionCode 48`). Mídia de perfil até 3 MB; GIF reduzido e regravado no aparelho; limpeza diária de arquivos sem dono (`storage-cleanup`); badges com cache de 1 ano.
- 2026-12-08 (branch `fix/audit-v0.1.47`): auditoria v0.1.47.
  - Antifraude das lições (`20261213000001`): trigger em `exercise_submissions` recusa conclusão com o código inicial e limita 8 conclusões com XP a cada 10 min. A correção segue no cliente; prova real exige rodar os testes no servidor (`code-runner`).
  - Fundador decidido só por `profiles.role`; o e-mail saiu do bundle e da documentação (continua nas migrações antigas e no histórico do Git).
  - CSP nos 4 arquivos com valores literais (`next.config.ts`, `vercel.json`, `tauri.conf.json`, `MainActivity.java`): `*.supabase.co` virou `yirtthdqdttxufoxvvml.supabase.co`; `img-src` aceita Giphy e Tenor.
  - GIF do status só do Giphy ou Tenor (`20261213000002`, `status-gif.ts`); URLs fora da lista são apagadas.
  - Toques de chamada com limite no banco (`20261213000003`, `consume_voice_call_push_slot`).
  - Home com trilhas reais, inglês marcado como beta, `robots.txt` e `sitemap.xml`, health com `scope: "static"`, cores e `uppercase` trocados por tokens.
  - Aplicado em produção em 2026-12-08: as 3 migrações via `scripts/apply-migrations.mjs` (73/73), `send-push` v33 (`--no-verify-jwt`). Trigger e RPC testados numa transação desfeita. O trigger ignora lições sem testes (2 lições Python têm código inicial igual à solução).
  - Auth em produção: `minimum_password_length = 8` (igual ao cliente) e `secure_password_change = true`. `enable_confirmations` já era `true` em produção; o `false` do `config.toml` vale só para o ambiente local.
  - Pyodide hospedado no próprio domínio em todo build estático (web, desktop e Android, `scripts/copy-pyodide.mjs` no `prebuild`, em `public/pyodide/`; `CODIT_SELF_HOST_PYODIDE=0` volta ao CDN). Desde a v0.1.56 o app baixa o runtime uma vez (Cache Storage + memória), repassa os bytes ao iframe opaco e pré-aquece o interpretador nas telas de Python (ver [[Arquitetura]]). Tradução completa e divisão dos componentes grandes ficaram para depois, por decisão do usuário.
- 2026-12-09: release `v0.1.48` (`versionCode 49`). Auditoria v0.1.47 completa (PR #29): UX da lição no celular, privacidade/termos 2026-12, opt-in de telemetria, axe-core, CSP de fonte única, JS inicial menor e conteúdo em `content/`.
- 2026-12-09: release `v0.1.49` (`versionCode 50`). Tema natalino: neve discreta global, gorro no Octopy e favicon com gorro, com toggle em Aparência (padrão automático 1º dez–6 jan).
- 2026-12-09: release `v0.1.51` (`versionCode 52`). Lições interativas.
- 2026-12-09: release `v0.1.53` (`versionCode 54`). Trilhas no celular em coluna alinhada (`.codit-path*`); troca de trilha pelo título (`TrackPickerSheet`). Lição enxuta: objetivo, cena e código visíveis; regras, testes, laboratório, Octopy e histórico recolhidos; abas do celular removidas. Chat: envio otimista mantém o foco no campo (teclado não fecha) e reusa a checagem de envio por 5 min.
  - Cenas animadas, modos `blocks` (arrastar blocos) e `order` (ordenar linhas), e laboratório com controles.
  - `content/tracks` foi reescrito, com os slugs mantidos: 10 trilhas e 93 lições.
  - Trilhas novas: `logica-do-dia-a-dia`, `desafios-do-cotidiano` e `ciencia-e-natureza`.
  - `npm run content:verify` roda as soluções e os testes.
  - Conteúdo publicado em produção com `npm run content:seed` depois do release: 10 trilhas, 93 lições interativas. O seed precisou da migração `20261216000001` (grants do service role em `tracks` e `lessons`), aplicada via `scripts/apply-migrations.mjs` (77/77). Detalhes em [[Frontend]] e `content/README.md`.
- 2026-12-09: conteúdo intermediário e avançado (branch `feat/content-intermediate-advanced`, ainda sem seed): 10 trilhas novas e 122 lições, total de 20 trilhas e 215 lições.
  - Intermediárias: `javascript-alem-do-basico`, `python-alem-do-basico`, `sql-relatorios-de-verdade`, `html-css-acessivel`, `typescript-alem-do-basico`.
  - Avançadas: `algoritmos-avancados`, `python-avancado`, `sql-avancado`, `javascript-avancado`, `interfaces-interativas`.
  - Validação: `content:check`, `content:verify` (215/215) e `tests/unit/lesson-interaction.test.ts` (228). Soluções erradas plausíveis conferidas contra os testes. HTML conferido também no iframe escondido do app.
  - Publicar com `npm run content:seed` depois do merge. Limites dos runners documentados em `content/GUIA-DE-AUTORIA.md`.
- 2026-12-09: conteúdo iniciante e intermediário (mesma branch, ainda sem seed): 13 trilhas novas e 130 lições, total de 33 trilhas e 345 lições.
- 2026-12-10: tutorial obrigatório `primeiros-passos-programacao` (16 lições com explicação animada `codit-explainer` + atividade), desbloqueio por nível dentro da mesma linguagem e mini prova de 5 questões em todas as 34 trilhas (`/trilhas/prova`). Migração `20261217000001` **ainda não aplicada**; depois dela, `npm run content:seed` (ver [[Banco-Dados]]).
  - Python: `python-textos`, `python-listas-e-dicionarios`, `python-dados-do-dia-a-dia`. JS/TS: `javascript-primeiros-programas`, `javascript-arrays-na-pratica`, `javascript-textos-e-numeros`, `typescript-primeiros-tipos`.
  - SQL: `sql-primeiras-consultas`, `sql-mao-na-massa` (INSERT/UPDATE/DELETE, CREATE TABLE, VIEW, CASCADE), `sql-juntando-tabelas`. Web: `html-primeira-pagina`, `css-layout-na-pratica`, `dom-primeiros-scripts`.
  - Validação: `content:check`, `content:verify` (345/345), `tests/unit/lesson-interaction.test.ts` (358) e soluções erradas plausíveis conferidas contra os testes de cada lição.
- 2026-12-09: release `v0.1.50` (`versionCode 51`). Tema natalino ampliado: neve acumulada (`.codit-snowcap`) no compositor, banco de neve (`.codit-snowbank`) na tab bar mobile, pisca-pisca (`SeasonalGarland`) sob a barra superior e o cabeçalho da sidebar. Ícone nativo dinâmico: Android troca entre os aliases `LauncherDefault`/`LauncherChristmas` em `onStop` (`LauncherIconSwitcher`, ponte `setLauncherIcon`); Tauri troca o ícone da janela (`core:window:allow-set-icon`, feature `image-png`).
- 2026-12-10: release `v0.1.54` (`versionCode 55`). Tutorial de lógica com explicação animada, trilhas liberadas por nível e linguagem, mini prova por trilha e o polimento estético da fase 3. Migração `20261217000001` aplicada em produção.
- 2026-12-10: `nameplates` e `englishLocale` ligadas por padrão (`DEFAULT_ENABLED_FLAGS` em `src/lib/feature-flags.ts`); estavam escondidas desde `87d2c45`. Trilhas e lições pedem conta (`TracksOverview`/`LessonWorkbench` mostram convite); a home leva o visitante a `/auth?mode=signup&next=` com a primeira lição do tutorial (`TUTORIAL_FIRST_LESSON_HREF`). `/auth` respeita `next` interno no login/cadastro por e-mail. Trilhas usam `LanguageIcon` no lugar da sigla (`PY`, `JS`).
- 2026-12-10: tema sem pisca ao recarregar: `APPEARANCE_BOOT_SCRIPT` (`src/modules/theme/appearance-boot.ts`) inline no `<head>` reaplica o snapshot `codit:appearance:boot` antes do primeiro paint (CSP já permite `'unsafe-inline'` nas 5 plataformas). Salvamento de aparência que falha marca `codit:appearance:pending:<userId>`: no próximo carregamento vale o local e o app reenvia, em vez do banco desatualizado trocar o tema.
- 2026-12-10: neve natalina só nos vãos: com `data-seasonal="christmas"`, títulos, parágrafos e listas pintam `--codit-snow-shield` (fundo do bloco onde estão, resolvido por classes `bg-[var(--*)]`) e cobrem os flocos. Movimento reduzido (sistema ou Acessibilidade) esconde `.codit-snowfall` em vez de deixar os flocos parados, que pareciam o app congelado.
- 2026-12-10: home traduzida (`HomeContent` em `src/components/home/home-content.tsx`, chaves `home.*`); o desafio rápido troca também o código (`grades`/`names` em inglês). Barra inferior do celular: nome limitado à largura da coluna (reticências com fonte grande do sistema) e opção por dispositivo em Aparência, "Nomes na barra inferior" (`codit:nav-labels:v1`, `src/modules/settings/nav-labels-settings.ts`); desligada, ficam só ícones com o nome para leitor de tela.
- 2026-12-10: Turmas entrou em `SHELL_NAV_ITEMS` (6 abas na barra inferior; `SIDEBAR_EXTRA_NAV_ITEMS` removido). Na barra, nomes curtos "Social" e "Chat" (`nav.communityShort`, `nav.messagesShort`); no resto do app, os nomes completos. Conversa aberta no celular (< 768px) marca `html[data-chat-thread-open]` (`MessagesWorkspace`): a barra inferior some e `--codit-mobile-bottombar-height` vira 0 até voltar para a lista ou sair de Mensagens.
- 2026-12-10: release `v0.1.56` (`versionCode 57`): flags de nameplates/inglês ligadas, trilhas só com conta, home traduzida, tema sem pisca, neve só nos vãos, Turmas na barra inferior e barra escondida na conversa.
- 2026-12-10: funil de alunos novos na aba Saúde do `/admin` (`admin_product_funnel`, migração `20261219000001` **ainda não aplicada**): cadastros → tentou → passou → voltou D1/D7 → prova, derivado das tabelas existentes. Plano de produto em `ROADMAP.md`.
- 2026-12-10: produção conferida: histórico de migrações alinhado (81/81), `20261219000001` (funil) aplicada e conteúdo igual a `content/tracks` (34 trilhas, 361 lições, 170 questões). Corrigido drift: o trigger `trg_cleanup_profile_media_for_deleted_user` seguia vivo e fazia toda exclusão de conta falhar (`storage.protect_delete`); `20261219000002` o remove de novo e `delete_my_account` foi testado em produção.
- 2026-12-10: CSP estrita na web: `sandbox-host/` publicado em `https://codit-sandbox.vercel.app` (padrão commitado em `DEFAULT_SANDBOX_ORIGIN`, `off` desliga) e `CODIT_STRICT_CSP=1` na Vercel. Validado em build local estrito: lição Python do tutorial (2/2), JS, React e SQL no estúdio, todos pelo host externo. Também corrige o preview React em branco que havia no modo `srcdoc`. Tauri segue sem hashes de script.
- 2026-12-11: Lição & Trilhas+ (W1): tela de vitória na 1ª aprovação (`lesson-victory-card.tsx`), humor do Octopy por estado (`octopy-mood.ts`), "Abrir no Estúdio" (`lesson-to-studio.ts`), aba Praticar com Diário de erros (`buildErrorJournal`, `practice-plus.tsx`) e Revisão relâmpago de 60 s (`flash-review.tsx`, `/trilhas?aba=praticar&revisao=1`, SM-2 leve em `localStorage`), trilha `caca-ao-bug` (8 lições; **ainda sem `content:seed`**). Sem migração. i18n `lessonPlus.*`.
- 2026-12-11: chat (frente W3): blocos de código rodam no chat, "Octopy, me dá uma dica" após erro, "Pedir ajuda" na lição (mensagem `code` com `metadata_json.kind = "lesson_help"`, cartão no chat e `?ajuda=<messageId>` abre o código do amigo sem salvar tentativa) e comandos `/codigo` `/ajuda` `/duelo` `/projeto` no compositor. Sem migração. Chaves `chatPlus.*`.
- 2026-12-11: voz (`callPlus`): Estudar junto 1:1 (`study_sessions`, RPCs `create/accept/end/get_study_session`, canal privado `codit:study:<id>` só com estado, migração `20261223000001` **ainda não aplicada**), Programar junto (convite de colaboração + `project_share` com `collab_invite`) e Pomodoro compartilhado 25/5 ou 50/10 no broadcast `call:pomodoro` do canal da chamada.
- 2026-12-11: W5 (compartilhar e retrospectiva), sem push: cartões PNG (`src/lib/share`), mapa de calor, feed de amigos com aplausos (opt-in), `/retrospectiva` e imagem do código no Estúdio. Migrações `20261224000001`-`003` **ainda não aplicadas** nem executadas em PGlite (indisponível). Pendência LGPD: citar o feed opt-in e o mapa de calor em `/privacidade` (texto não alterado).
- 2026-12-11: W6 Estúdio: `/p?id=` público (migração `20261225000001`, não aplicada), barra do celular com desfazer/refazer/rodar e troca de arquivo por gesto (`tab-swipe-gesture.ts`), projetos guiados (`guided-projects.ts`, 3 modelos; painel `guided-checklist-panel.tsx`; progresso em localStorage por usuário; entrada por `/projetos?guiado=<id>`, fim de trilha e lista de projetos).
- 2026-12-11: W7 gamificação (migrações `20261226000001`–`005`, ainda não aplicadas no remoto): sequência em dupla (`streak_pairs`), ligas semanais (`get_my_league`), emblemas automáticos (`badges.auto_rule`), lembrete push do servidor (`send_study_reminders`, cron 15 min) e funil por lição (`admin_lesson_dropoff`). Aplicar migrações antes de publicar o front; o `send-push` precisa ser reimplantado (categoria `streak`).

- 2026-12-26: revisão geral de chamadas, Estúdio, lições, mensagens e tema claro. Onde está cada parte: [[Arquitetura]] e [[Frontend]], seções de 2026-12-26. Pendente: tradução completa para inglês e reenvio de tentativas de lição fora da tela da lição.
