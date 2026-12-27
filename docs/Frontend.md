# Frontend, Rotas, Estado & Armadilhas de UI — Codit (`TCC-Codit`)

## 1. Mapa Completo das Rotas e Fronteiras (`src/app/`)

| Rota / Arquivo | Componente Raiz | `<Suspense>`? | Acesso / Guarda | Responsabilidade Técnica |
| :--- | :--- | :---: | :--- | :--- |
| `/` (`page.tsx`) | `HeroChallenge` (quiz "o que imprime?" com feedback do Octopy) + Como funciona, professores e Depois das lições | Não | Público (adapta CTAs se logado) | Preview interativo com navegação por teclado (`ArrowLeft`/`Right`/`Home`/`End`), atalho de retomada de lição e vitrine real dos módulos. |
| `/trilhas` (`trilhas/page.tsx`) | `TracksOverview` | Não | Público p/ leitura; progresso se logado | Catálogo de trilhas e lições (`?aba=` e `?trilha=<slug>`; abas Praticar/Competir/Progresso mostram prévia com convite de login para visitantes) JS/Python com filtro `beginner`/`intermediate`, `FirstStepsCard`, fila SM-2 *"Revisar hoje"*, Desafio Diário (`QuickPracticeModal`) e `LearningAnalyticsDrawer`; aba Praticar também tem Diário de erros e Revisão relâmpago (`?revisao=1` abre direto); a lição mostra `LessonVictoryCard` na 1ª aprovação. |
| `/trilhas/licao` (`trilhas/licao/page.tsx`) | `LessonWorkbench` (`?slug=`) | **Sim** (`useSearchParams`) | Público p/ testar; grava XP se logado | Enunciado Markdown sanitizado (`LessonMarkdownBlocks`), editor CodeMirror 6, `LessonAiAssistant` (Octopy, máx. 3/lição) e correção via `assert-runner` (JS) ou `pyodide-runner` (Python). |
| `/trilhas/prova` (`trilhas/prova/page.tsx`) | `TrackExam` (`?trilha=<slug>`) | **Sim** (`useSearchParams`) | Autenticado | Mini prova de 5 questões do fim da trilha, uma por vez (`ExamQuestionMap`/`ExamQuestionCard`), resultado com revisão, cooldown e trilhas liberadas (`TrackExamResult`). |
| `/projetos` (`projetos/page.tsx`) | `ProjectsWorkspace` + `ProjectStudioModal` (`?projeto=`) | **Sim** | Autenticado (redireciona CTA login) | Listagem de projetos próprios/colaborativos e abertura da IDE Multi-Arquivo (15 linguagens, tela cheia, 20 arquivos / 3 níveis, diff de versões, `.zip`, Yjs collab e 4 runners). |
| `/comunidade` (`comunidade/page.tsx`) | `CommunityHub` | Não | Público / Autenticado | Feed contínuo paginado por cursor (`recent` / `most_liked`), diretório/busca `@username`, `UserNameplateCard`, ranking semanal de amigos e `ProjectViewerModal` (clonar/curtir/comentar). |
| `/comunidade/perfil` (`comunidade/perfil/page.tsx`) | `PublicProfileView` (`?u=` ou `?id=`) | **Sim** (`useSearchParams`) | Público / Autenticado | Perfil público com banner isolado, fundo com scrim, fonte customizada, `OctopyProfileStatus`, `BadgeList`, vitrine de projetos e `ReportBlockModal`. |
| `/mensagens` (`mensagens/page.tsx`) | `MessagesWorkspace` (`?conversa=` / `?dm=`) | **Sim** (`useSearchParams`) | Autenticado | Viewport `.codit-messages-viewport`, sidebar com `UserNameplateCard`, chat rico (`text`, `code`, `image`, `file`, `audio`, `project_share`), respostas/edições/recibos/reações, busca e `CallStagePanel` WebRTC. |
| `/conta` (`conta/page.tsx`) | `AccountWorkspace` | Não | Autenticado | `#profile` = editor de perfil (tela própria); demais hashes = configurações em categorias (`SettingsShell`, seção ativa no hash `/conta#voice`, catálogo em `src/modules/settings/settings-catalog.ts`): Meu perfil (`ProfileHeroCard`, `ProfileCustomizerPanel` com abas Identidade/Estilo/Habilidades), Senha e sessão (`SecurityPanel`, `AccountSignOutSection`), Dados e privacidade (`PrivacyControlsPanel`, `PrivacyDataPanel`), Notificações, Voz e vídeo (`VoiceVideoSettingsPanel`), Aparência e editor, Acessibilidade e Octopy IA. |
| `/admin` (`admin/page.tsx`) | `AdminWorkspace` | Não | **Staff only** (`isStaffRole`: `founder` \| `admin`) | `AdminBadgesTab` (CRUD de emblemas, upload em `badge-media` e atribuição a usuários) + `AdminRolesTab` (promoção/remoção de `admin`, visível apenas para `isFounderRole`). |
| `/privacidade` (`privacidade/page.tsx`) | Página estática LGPD (`LegalSection`) | Não | Público (nunca bloqueada por `PrivacyConsentGate`) | Política versionada (`LEGAL_DOCS_VERSION` em `src/lib/legal.ts`, igual a `CURRENT_PRIVACY_VERSION`): controlador/encarregado por `NEXT_PUBLIC_LEGAL_*`, bases legais, art. 14, operadores, retenção e direitos. |
| `/termos` (`termos/page.tsx`) | Página estática | Não | Público (liberada no `PrivacyConsentGate`) | Termos de Uso: conta, conduta, conteúdo, IA, certificados. Linkada no cadastro e na paleta. |
| `/auth/recuperar-senha`, `/auth/nova-senha` | Recuperação de senha | Não | Público | Pede o link por e-mail e define a senha nova; link inválido oferece pedir outro. |
| `/projetos/ferramentas` | Janela de ferramentas locais (desktop) | Não | Autenticado, só Tauri e flag `localTools` | Janela isolada: `AppChrome` não monta notificações, chamadas, chat nem presença. |
| `/certificado` (`certificado/page.tsx`) | `CertificateVerifier` (`?codigo=`) | **Sim** (`useSearchParams`) | Público (liberada no `PrivacyConsentGate`) | Verificação de certificado (`verify_track_certificate`), cartão imprimível (`print:`) e busca por código. |
| `/auth` (`auth/page.tsx`) | `AuthScreen` | **Sim** | Visitantes (redireciona se logado) | Login, cadastro (com aceite obrigatório LGPD → `record_privacy_consent`), seletor de idioma, Google OAuth PKCE e reenvio de confirmação com cooldown `60s`. |
| `/auth/callback` (`auth/callback/page.tsx`) | Callback Web/Tauri | **Sim** | Transitório | Troca `code` PKCE (`exchangeCodeForSession`) ou `token_hash` (`verifyOtp`), rejeitando fragmentos implícitos `#access_token`. |
| `/auth/native-callback` (`auth/native-callback/page.tsx`) | Ponte Android | **Sim** | Transitório (AuthProvider inativo) | Redireciona `code`/`token_hash` via `intent://` (`package=com.codit.app`) ou `com.codit.app://auth/callback` sem consumir o código na WebView/Chrome Custom Tab. |
| `/offline` (`offline/page.tsx`) & `not-found.tsx` | Fallbacks de rota | Não | Público | Tela offline servida por `public/sw.js` (`codit-shell-v3`) e página 404 com retorno seguro. |
| `error.tsx` & `global-error.tsx` | Error Boundaries React | Não | Global / Rota | Capturam falhas de renderização em runtime, notificam observabilidade e oferecem recuperação sem tela branca. |

---

## 2. Arquitetura Modular de Componentes & Hooks Críticos

### 2.1 Estúdio Multi-Arquivo & IDE Tela Cheia (`src/components/account/project-studio/*` + `src/components/sandbox/*`)
- **`project-studio-modal.tsx`:** Orquestrador do Estúdio (auto-save `1.5s` com controle de versão otimista `version`, alternância modal ↔ tela cheia `requestFullscreen` + fallback CSS, atalhos `Ctrl+Enter` executar, `Shift+Alt+F` Prettier, `Ctrl+P` `QuickOpenModal`).
- **Submódulos em `project-studio/`:**
  - `project-file-explorer.tsx`: árvore de pastas/arquivos (até 20 arquivos e 3 níveis) com criação, renomeação inline, exclusão e marcação de `entry_file` (`★`) — **implementado com handlers explícitos de teclado/botão, sem `<form>` HTML** para jamais causar submit acidental ou reload de página.
  - `ide-layout-prefs.ts`: persiste em `localStorage` larguras/alturas redimensionáveis das 4 regiões da IDE (Explorador, Editor, Preview/Console e Painel Octopy lateral) e ordem das abas abertas.
  - `mobile-code-toolbar.tsx` + `src/hooks/use-visual-viewport.ts`: barra rápida de símbolos (`Tab`, `{}`, `()`, `[]`, `=>`, `;`, `"`, `'`) acoplada acima do teclado virtual mobile, compactando cabeçalho/rodapé e ocultando o Octopy enquanto o teclado está aberto.
  - `project-studio-versions-drawer.tsx`: lista `sandbox_project_versions` e exibe diff colorido linha a linha (`sandbox-diff.ts`) antes de restaurar uma versão.
- **Editor & Preview (`src/components/sandbox/`):**
  - `sandbox-code-editor.tsx`: CodeMirror 6 com `--codit-editor-font-size` dinâmico (`12/13/14/16px`, sem tamanho fixo hardcoded), `tabSize` (`2/4`) aplicado com `Prec.high`, extensões de linguagem e binding colaborativo `yCollab` (`y-codemirror.next`) quando há sessão ativa em `use-project-collaboration.ts` (a instância muda só quando o `Y.Doc` muda, levando foco e cursor; texto vindo de outra pessoa não rola a tela).
  - `sandbox-preview.tsx`: despacha o código/mapa de arquivos para o runner correspondente (`client_iframe`, `client_pyodide`, `client_sql_wasm` ou `remote-runner`), exibe barra de bootstrap WASM separada do watchdog de execução (`5s`), console unificado e estados de erro acionáveis (*Tentar novamente* vs aviso informativo `service_not_configured`).

### 2.2 Mensagens & Chamadas (`src/components/messaging/*` + `src/modules/messaging/voice-call/*`)
- **Workspace dividido (`messaging/workspace/`):**
  - `conversation-list-sidebar.tsx` (renderiza `UserNameplateCard` quando configurado, contadores não lidos e botão nova DM/grupo), `message-thread-panel.tsx` (cabeçalho enxuto com `Voz`, `Vídeo` e menu `⋮` `min-h-11` `z-20`), `message-composer.tsx` (botão único `+` abrindo menu acessível acima da barra para Código, Imagem, Arquivo, Nota de Voz e Compartilhar Projeto), `conversation-search-bar.tsx`, `new-direct-modal.tsx` e `use-conversation-realtime.ts`.
- **Painel do usuário (`layout/sidebar-user-panel.tsx`, desktop):** nameplate, avatar com presença, status, microfone/fone com escolha de dispositivo e engrenagem. Em chamada os botões agem na hora; fora dela gravam `joinMuted`/`joinDeafened` em `codit:voice-prefs:v1`.
- **Foto de outros usuários:** sempre `resolveAvatarSrc()` ou `avatarPath` no `UserAvatar`. Upload/GIF fica em `avatar_path` e deixa `avatar_url` nulo.
- **Viewport de Chat (`.codit-messages-viewport` em `src/app/globals.css`):** calcula a altura exata descontando barra mobile/safe-area/teclado virtual, sem `min-h` rígido que gere scroll duplo ou vão vazio inferior.
- **Ações da mensagem:** mouse → barra de ícones ao passar o mouse ao lado da bolha; toque → segurar a bolha 450 ms abre `MessageActionSheet` (reações rápidas + ações com ícones). Sem botão `...`; voz só no microfone do composer.
- **Plano de fundo do chat (sem flag):** `chat-wallpaper-dialog.tsx`, aberto pelo menu `⋮` da conversa (escopo "só esta conversa" ou "todas"), por Aparência › "Plano de fundo das conversas" e pelo `Ctrl+K` (fundo padrão, via `openChatWallpaperSettings()` → `ChatWallpaperHost` em `app-chrome.tsx`). 8 estilos (`.codit-chat-wallpaper[data-chat-wallpaper]`), 8 cores sólidas (`data-chat-solid`), imagem própria (JPEG ≤2048 px no IndexedDB `codit-chat-wallpapers`, suavização sugerida pela luminância), desenhos por cima de cor/imagem, variante opcional para o modo escuro e "remover todos". Sobre o fundo, `.codit-chat-thread[data-wallpaper="on"]` transforma data, horário, "Visto", remetente e fila em pílulas opacas (`.codit-chat-float`).
- **Conflito no Estúdio:** quando o auto-save recebe `SandboxProjectConflictError`, `project-studio/project-conflict-dialog.tsx` explica o conflito e oferece "Baixar minhas alterações (.zip)" antes de "Carregar a versão mais nova" (que substitui o editor).
- **Home:** `HomeContent` mostra a página de visitante ou, com conta, o `HomeDashboard` (carregado à parte). Quem tem sessão guardada no aparelho vê um esqueleto, não a página de visitante.
  - `HomeStudio` é um `textarea` sobre o realce de `src/modules/demo/tint-code.ts` (sem CodeMirror no JS inicial) e a prévia é o `SandboxFrame` do produto. "Continuar na tela cheia" grava o rascunho e abre `/demo?exemplo=web`.
  - `GoalPicker` pergunta o objetivo uma vez; a resposta fica no aparelho (`codit:onboarding-goal:v1:<user>`) e não altera XP nem travas.
  - Downloads: `PUBLIC_RELEASE` em `src/lib/release-downloads.ts`. Ao publicar versão nova, atualize versão, links e tamanhos.
- **Metadados:** `metadataBase`, canonical relativo e cartão `public/og/codit.png` ficam em `src/app/layout.tsx`. Página que depende da busca da URL (`/p`, `/trilhas/licao`) zera o canonical; página privada usa `robots: { index: false }`. O sitemap é conferido por `tests/unit/public-pages.test.ts`.
- **Voz & Mídia:** `voice-note-recorder.tsx` (`MediaRecorder` cross-browser `audio/webm` ou `audio/mp4`, máx. `120s`, preview antes de enviar) e `chat-audio-attachment.tsx` (player com `1x`/`1.5x`/`2x` e barras de onda).

### 2.3 Acessibilidade, Feedback & Internacionalização
- **`useDialogA11y` (`src/hooks/use-dialog-a11y.ts`):** pilha global `activeDialogStack` obrigatória para **todos** os modais, drawers e menus popover customizados. Garante focus trap (`Tab`/`Shift+Tab`), restauração de foco ao gatilho original ao fechar e fechamento por `Escape` restrito ao topo da pilha.
- **Toasts (`src/lib/app-toast.ts`):** `emitAppToast()` e `emitProblemToast()` exibidos em `NotificationToastViewport` (`aria-live="polite"`).
- **i18n (`src/modules/i18n/`):** dicionários estritamente tipados (`pt-br.ts` define o tipo mestre `TranslationDictionary` implementado por `en.ts`), zero dependências pesadas incompatíveis com `output: "export"`. Qualquer chave nova adicionada em `pt-br.ts` **exige** tradução correspondente em `en.ts` sob pena de falha imediata no `npm run typecheck`.

---

## 3. Chaves `localStorage` & Caches Client-Side

| Chave / Prefixo | Módulo Responsável | Uso |
| :--- | :--- | :--- |
| `codit-supabase-auth` | `src/lib/supabase/client.ts` | Sessão PKCE (`access_token`, `refresh_token`) gerenciada pelo `@supabase/supabase-js`. |
| `codit:appearance:*` | `src/modules/theme/appearance-service.ts` | Cache instantâneo (anti-FOUC) de tema, modo de cor, papel de parede, intensidade e preferências do editor (`fontSize`, `tabSize`, `lineWrapping`, `lineNumbers`) escopadas por `userId`. `codit:appearance:boot` guarda o snapshot que `APPEARANCE_BOOT_SCRIPT` (`appearance-boot.ts`, inline no `<head>` do layout) reaplica antes do primeiro paint; `codit:appearance:pending:<userId>` marca salvamento que não chegou ao banco (o local vence e reenvia). |
| `codit:locale` | `src/modules/i18n/i18n-service.ts` | Preferência de idioma (`system`, `pt-BR`, `en`) sincronizada com `profiles.preferred_locale`. |
| `codit:ide-layout:*` | `src/components/account/project-studio/ide-layout-prefs.ts` | Dimensões dos painéis da IDE em tela cheia e estado de painéis recolhidos. |
| `codit:chat-wallpaper:v2:{userId}` | `src/modules/messaging/chat-wallpaper.ts` | Fundo padrão + fundos por conversa (claro/escuro, estilo, cor ou id de imagem), só neste aparelho e por usuário. A `v1` (sem usuário, imagem em data URL) é migrada no primeiro acesso e apagada. Imagens ficam no IndexedDB `codit-chat-wallpapers` (`chat-wallpaper-images.ts`), com chave `{userId}:{uuid}` e limpeza das não usadas. |
| `codit:learning-path:track` | `src/components/learning/learning-path.tsx` | Última trilha escolhida no caminho de `/trilhas`. |
| `codit:recent-projects:*` | `src/components/layout/command-palette.tsx` | Atalhos rápidos de projetos abertos recentemente na paleta `Ctrl+K`. |
| Caches Service Worker (`v3-<versão>`) | `public/sw.js` | Registrado como `/sw.js?v=<NEXT_PUBLIC_APP_VERSION>`: os nomes viram `codit-static-v3-<versão>`, `codit-next-static-v3-<versão>` (stale-while-revalidate para `/_next/static/`) e `codit-shell-v3-<versão>` (`/offline`); cada release apaga os caches anteriores. **Nunca** faz cache de chamadas `*.supabase.co` ou rotas autenticadas. |

---

## 4. Regras Anti-Regressão (Armadilhas Conhecidas)

1. **`useSearchParams()` em Static Export:** Qualquer componente que chame `useSearchParams()` **precisa** estar envolvido em `<Suspense fallback={...}>` na página correspondente, ou `npm run build` (`output: "export"`) falhará na geração estática.
2. **Proibição de `<form>` Aninhado:** Componentes reutilizáveis renderizados dentro de modais ou painéis de edição (como `ProjectFileExplorer` ou seletores inline) **nunca** devem usar `<form>` HTML; use `<div>` com `onKeyDown` (`Enter`/`Escape` + `e.preventDefault()`) e `<button type="button">`.
3. **Zero Cores Hardcoded:** Use exclusivamente variáveis CSS semânticas de [[DESIGN]] (`bg-[var(--bg-surface)]`, `text-[var(--text-primary)]`, `border-[var(--border-subtle)]`) para não quebrar os 6 temas e o modo claro/escuro.
4. **Limpeza de Estado de Execução:** Ao trocar de arquivo, linguagem ou clicar novamente em *Executar* no `SandboxPreview`, sempre limpe erros/saídas anteriores antes de iniciar o novo ciclo do runner.
5. **Canais Realtime Sempre Privados:** Toda chamada `supabase.channel(topic, { config: { private: true } })` deve incluir `private: true`; canais públicos são rejeitados pela RLS de `realtime.messages`.

---

### Chamadas e cor de destaque
- Controles de chamada em `messaging/call-controls.tsx`, usados no painel, na barra flutuante e no aviso de chamada recebida.
- Cor própria (`accentHex`): `modules/theme/accent.ts` + `layout/accent-picker.tsx`; salva localmente e em `user_metadata.codit_accent`.

### Assistente, terminal e agentes
- Barra do editor: `Executar` e o menu `+` (`studio-add-menu.tsx`) com Octopy, Formatar, Saída, novas janelas e, no desktop, Terminal e Agente.
- `src/components/ai/*`: janela do assistente, painel BYOK em `/conta`; `admin-ai-tab.tsx` no admin.
- `terminal-view.tsx` (carregado sob demanda) e `agent-view.tsx` só no Tauri; cliente em `modules/workspace/desktop-bridge.ts`.
- Elementos com `data-captures-keys` recebem `Escape`/`Tab` (`useDialogA11y` e atalhos do estúdio ignoram). `F6` sai do terminal.
- Texto sobre `--bg-code` usa `.codit-code-surface`.
- `localStorage`: `codit:ai-excluded:<projeto>`, `codit:agent-resume:<escopo>:<agente>:<pasta>`.

---

## Auditoria v0.1.47 (frontend)
- **JS inicial (PERF-01):** `CommandPalette` e `FriendshipsDrawer` só montam abertos (`next/dynamic`); Ctrl+K e `?` ficam no `AppShell` via `command-palette-shortcuts.ts`. `AppChrome` carrega sob demanda novidades, atualização, downloads e, só para quem está logado, consentimento, MFA e overlay de chamada. Dicionário inglês chega por `loadDictionary`. Rastreio da lição (`execution-trace`, parser do CodeMirror) carrega ao pedir; `trace-support.ts` responde se há suporte.
- **Flags (PROD-01):** `src/lib/feature-flags.ts` + `useFeatureFlag`; ligadas por `NEXT_PUBLIC_CODIT_FEATURES` ou `localStorage["codit.features"]` (lista separada por vírgula): `gamePresence`, `nameplates`, `localTools`, `englishLocale`. `nameplates` e `englishLocale` já vêm ligadas (`DEFAULT_ENABLED_FLAGS`).
- **Navegação:** Turmas no menu principal e na lateral; `EmptyStateCard` usa `h2` por padrão (`headingLevel`).
- **Telemetria:** `privacyControlsStore` guarda `errorTelemetry` + `errorTelemetryDecidedAt` + `errorTelemetryPolicyVersion`; sem decisão, nada é enviado.

## 5. Navegação
[[INDEX]] · [[DESIGN]] · [[design-system]] · [[Arquitetura]] · [[Backend]] · [[Auth-Seguranca]] · [[Capacitor-Android]] · [[STATE]]

---

## Workspace de janelas do Estúdio

- `src/modules/workspace/run-session-store.ts`: logs por sessão (`<useId>:main|win-N`), fora dos componentes; Python/SQL/remoto também publicam no console.
- `src/modules/workspace/window-manager.ts`: redutores puros + schema Zod v2, chave `codit:workspace:v2:<projectId|new>`.
- `src/components/workspace/{console-view,floating-window,workspace-window-layer}.tsx`: janelas não modais dentro do contêiner da tela cheia (`z-[55]`, abaixo dos modais). Preview adicional só para linguagens com live preview.

## Chaves de `localStorage` (prefixo `codit:`)

`codit:ide-layout:v1` (painéis do IDE) · `codit:voice-prefs:v1` · `codit:accessibility-prefs:v1` · `codit:nav-labels:v1` · `codit:privacy-controls:v1` (fábrica `createDevicePrefsStore`, `src/modules/settings/device-prefs-store.ts`) · `codit:locale:v1` · `codit:appearance:v1` · `codit:editor-prefs:v1` · `codit:notifications:prefs:v1` · `codit:native-notification-prompted:v2:<userId|guest>` · `codit:android-push-token` · `codit:web-push-endpoint` · `codit:ai-model` · `codit:dismissed-update-version` · `codit:native-oauth-pending-ts`. Chaves por usuário recebem sufixo `:<userId>`. Não renomear sem migração de leitura: reseta preferências.

## Busca e substituição no projeto (IDE)

`Ctrl+Shift+H` (ou botão `Buscar`) abre `ProjectSearchModal` (`src/components/account/project-studio/`), que usa `src/modules/sandbox/sandbox-search.ts` (literal ou regex, `Aa`, limite de 300 resultados). `Substituir tudo` fica desabilitado durante colaboração em tempo real (não sincroniza com o Yjs). `Ctrl+Shift+F` continua alternando tela cheia.

## Serviço de mensagens (divisão)

`src/modules/messaging/messaging-service.ts` é fachada que reexporta `messaging-service-core` (tipos, erros, helpers), `messaging-conversations-service`, `messaging-messages-service` e `messaging-attachments-service`. Importe sempre pela fachada. Menções `@` no chat: `components/messaging/workspace/mentions.ts`.

## Tentativas offline (lições)

`src/modules/learning/offline-attempt-queue.ts`: sem conexão, `lesson-workbench.tsx` guarda a tentativa em `localStorage` (`codit:offline-lesson-attempts:v1`, máx. 50, por usuário) e reenvia em ordem ao voltar a conexão (evento `online` e ao abrir a lição). O XP é calculado no servidor ao reenviar. A política de reenvio descarta a tentativa em erro permanente e para após 3 falhas transitórias. `lesson-offline-cache.ts` guarda cada lição aberta (e pré-carrega a próxima) em `codit:offline-lessons:v1` (máx. 60); sem rede, o workbench abre a cópia local.

## Linguagens de lição

`lesson-language-meta.ts` (rótulos, sem runners) e `lesson-language-runner.ts` (`runLessonForLanguage`, runners carregados sob demanda): JavaScript, TypeScript (Sucrase), Python (Pyodide), SQL (sql.js) e HTML (iframe sandbox com o HTML do aluno no `body`). O admin edita casos de teste, dicas e asserções em `admin-lesson-rows-editor.tsx` e testa a solução antes de salvar.

## Lições interativas

- **Configuração:** fica num bloco ` ```codit-interaction ` dentro do `content_md`. Não exige migração e continua editável no admin.
- **Parser e helpers:** ficam em `src/modules/learning/lesson-interaction.ts` (`parseLessonInteraction`, `resolveInteractiveCode`, `toSceneProbe`). Formato em `content/README.md`.
- **Editores:** `LessonBlocksEditor` (chips → lacunas) e `LessonOrderEditor` (Parsons), em `src/components/learning/interactive/`.
  - Arrastar usa pointer events, com toque como alternativa.
  - Teclado e anúncios usam `aria-live`.
  - Os dois editores geram o código normal enviado aos runners.
- **Cena:** `LessonSceneStage` (`src/components/learning/scenes/`) tem 16 cenas SVG.
  - Estados: `.on`, `.win`, `.fail`, `.busy` e `--level`.
  - Paleta em `--scene-*` (`globals.css`). O palco é sempre escuro.
  - Há um bloco `prefers-reduced-motion`.
- **Laboratório:** roda `runLessonForLanguage` com um caso `lab`. Depois do primeiro teste manual, repete sozinho a cada mudança (320 ms).
- **Onde aparece:** `LessonWorkbench` e `QuickPracticeModal` (sem laboratório).
- **Correção:** os testes continuam decidindo a aprovação.
- **Layout da lição:** objetivo, cena e código aparecem direto. Ficam recolhidos: "Regras e detalhes" (`<details>`; assinatura só no modo código), "Casos de teste" (linha com placar), laboratório (botão na linha de status da cena), Octopy e histórico/corrida. Falhas aparecem abaixo do código; o console só com saída. No celular não há abas.
- **Barra inferior (celular):** 6 abas de `SHELL_NAV_ITEMS` com nomes curtos; some com conversa aberta (`html[data-chat-thread-open]`); opção "só ícones" em Aparência (`codit:nav-labels:v1`).
- **Trilhas:** o título da trilha abre `TrackPickerSheet` (`useDialogA11y`); o caminho usa `.codit-path*` (coluna no celular, zigue-zague a partir de 640px).
- **Desbloqueio:** `src/modules/learning/track-unlock.ts` (mapa da RPC `get_track_unlock_states`; visitante usa `buildGuestUnlockMap`, só o tutorial aberto; sem RPC tudo abre e o servidor barra). `LearningPath` põe o tutorial primeiro, mostra cadeado nos nós, `TrackLockNotice` com as trilhas que liberam e `TrackPathEndCard` (mini prova → certificado). `LessonWorkbench` mostra tela de trilha bloqueada (`useTrackUnlock`).
- **Explicação animada:** bloco ` ```codit-explainer ` (`src/modules/learning/lesson-explainer.ts`). A lição abre na etapa "Explicação" (`LessonExplainerStage` + `lesson-explainer-scenario.tsx`: código com linha ativa, memória por chamada, saída, fala do Octopy, pergunta de previsão que trava o avanço, resumo) e depois "Atividade". Animações `.codit-explainer-*` com `prefers-reduced-motion`.

## Turmas, chat e admin

`/turmas` usa i18n (`classroom.*`), `components/ui/confirm-dialog.tsx` (no lugar de `window.confirm`), exportação CSV (`buildProgressCsv`, `;` + BOM, fórmulas neutralizadas) e situação de prazo (`describeDueDate`). Chat: encaminhar mensagem de texto/código (`workspace/forward-message-modal.tsx`). Admin: aba Saúde (`admin-health-tab.tsx`, RPC `admin_health_summary`). `npm run analyze` abre o analisador de bundle do Turbopack.

## Chat em tempo real e fila offline

- `use-conversation-realtime.ts`: broadcast e `postgres_changes` disparam uma única ressincronização (200 ms), no modo `merge` de `loadSelectedMessages`, que preserva páginas antigas carregadas. A ressincronização também roda ao reentrar no canal, no evento `online` e quando a aba volta a ficar visível. O recibo de leitura só é gravado com a aba visível. Se a conversa some da lista (por exemplo, o usuário foi removido do grupo), o painel fecha e o canal privado é encerrado. Notificações (`use-notification-channels.ts`) recarregam nos mesmos eventos.
- `src/modules/messaging/chat-outbox.ts`: texto enviado sem rede (ou com falha de rede) vai para `localStorage` (`codit:chat-outbox:<userId>`, máx. 50). O item aparece como bolha pendente com "Cancelar" e é enviado em ordem ao reconectar. Mensagem recusada pelo servidor sai da fila com aviso. Anexos, áudio e código não entram na fila.
- Envio de texto otimista (`inFlightMessages`, em série por `sendChainRef`): o campo não é desabilitado e o botão Enviar não rouba o foco (`onMouseDown`/`onTouchEnd` com `preventDefault` + `requestSubmit`), então o teclado do celular continua aberto.
- `VoiceCallSessionManager` é carregado sob demanda (`import()`), com pré-carga ociosa quando há sessão, fora do bundle do layout raiz.
- Comunidade: o filtro de texto do feed busca no servidor (`listCommunityProjects({ textQuery })`: título, descrição e autor), com debounce de 350 ms. O feed seleciona colunas explícitas (`SANDBOX_PROJECT_CARD_COLUMNS`, sem `files`), e os cartões usam `content-visibility: auto`.

## Hooks extraídos (2026-12-07)

- `messaging/workspace/use-chat-outbox.ts`, `use-chat-attachments.ts` e `use-message-actions.ts`: fila offline, envios com anexo e ações sobre mensagens, antes em `messages-workspace.tsx`.
- `account/project-studio/use-studio-file-transfer.ts`: importação de arquivos e exportação ZIP do estúdio.
- `offline-banner.tsx` publica `--codit-offline-banner-height`; telas de altura fixa (`.codit-messages-viewport`) devem descontá-la.
- `modules/messaging/voice-call/voice-call-telemetry.ts` (`CallTelemetry`): diagnóstico WebRTC e telemetria de falhas, antes em `voice-call-manager.ts`.

- **Downloads (`modules/downloads/download-manager.ts` + `components/downloads/download-tray.tsx`):** todo arquivo baixado ou exportado passa pela bandeja com progresso. Anexos são buscados antes de salvar (`<a download>` de outra origem só abria o arquivo). Desktop grava em Downloads via `save_download`/`reveal_download` (`src-tauri/src/downloads.rs`); Android usa a ponte `saveFile`; Web, o navegador.
- **Links em mensagens:** `LinkedText` (`components/messaging/linked-text.tsx`) torna http(s)/`www.` clicáveis; outros esquemas ficam como texto.

## Diferenciais de aprendizagem
- **Lição (`LessonWorkbench`):** botão "Ver passo a passo" por caso (JS/TS/Python) abre `TraceStepper`; o resumo vai ao Octopy como `rastreio`. `useAttemptTimeline` grava edições/execuções/colagens e salva ao aprovar ou sair. `GhostRaceCard` corre contra a melhor tentativa e abre `AttemptReplayDialog`. `?duelo=<id>` mostra `DuelBanner` (canal `codit:duel:*`). `useClassroomLiveReporter` + `LiveSessionBanner` durante aula ao vivo.
- **Trilhas:** `ConceptMasteryPanel` (próximo passo adaptativo), `CodeDuelPanel` (dentro de `<Suspense>` por ler `?duelo=`) e `TrackCertificateAction` em trilhas concluídas. Perfil público mostra `ProfileCertificates`.
- **Turmas:** dono vê `ClassroomLessonsPanel` (editor com IA e conferência no sandbox), `ClassroomLiveBoard` e replay por aluno com consentimento; aluno liga/desliga o consentimento. Chaves i18n `classroom.live.*`, `classroom.lessons.*`, `classroom.replay.*`.

## Hoje e Advento (2026-12-11)
- `src/components/today/`: `TodayPanel` (anel da meta, semana, revisão de 60 s, amigos estudando, card do Advento) montado em `HomeLearningProgressSlot`; mini anel no `sidebar-user-panel.tsx`. Meta em `codit:daily-goal:v1`; presença de estudo opt-in em Configurações › Dados e privacidade.
- Rota `/advento`: `AdventCalendar` com `ADVENT_SEASON` (config genérica de temporada em `src/modules/learning/advent.ts`); dia N abre à meia-noite local; concluído = lição aprovada no mês.
- **Chat plus (2026-12-11):** `lesson-help-request.tsx` (botão na lição que falhou) → `ForwardMessageModal` genérico → `sendCodeConversationMessage({ lessonHelp })`; `parseLessonHelpMetadata`/`buildLessonHelpHref` em `messaging-schemas.ts`; `LessonWorkbench` lê `?ajuda=` via `getLessonHelpMessage` (RLS decide o acesso) e não grava tentativas enquanto mostra o código alheio. Comandos de barra: `slash-commands.ts` (puro) + `workspace/slash-command-panels.tsx` (`/ajuda` lista `user_lesson_progress` não concluído; `/duelo` só em conversa direta, usa `create_code_duel`).
## Compartilhar, mapa de calor, feed de amigos e retrospectiva (2026-12-11)
- **Cartões:** `src/lib/share/share-card.ts` (`renderShareCard`, `createShareCardFile`, `shareOrDownload`) desenha PNG 1080x1350 ou 1080x1080 a partir de um `ShareCardModel` (layout puro em `share-card-layout.ts`, cores lidas dos tokens do tema). `shareOrDownload` usa `navigator.share({files})` e cai na bandeja de downloads (Android/Tauri/web). UI: `ShareCardDialog`/`ShareCardButton` em `src/components/share/`; modelos em `src/modules/sharing/share-models.ts`. Usado em certificado, cartão de dev e marcos de sequência (7/30/100) no perfil, retrospectiva e imagem do código (menu "Projeto" do Estúdio, tokenizador em `code-tokenizer.ts`).
- **Mapa de calor:** `StudyHeatmap` (26 semanas, 5 níveis `color-mix` do acento) no perfil público e em `/conta`; grade em `src/modules/sharing/heatmap-grid.ts`; RPC `get_study_heatmap`.
- **Feed de amigos:** aba "Amigos" em `/comunidade` (`?aba=amigos`), `FriendActivityFeed`; opt-in desligado por padrão em Dados e privacidade (`SharingPrivacySettings`). Notificação `applause` usa a preferência de conquistas.
- **Retrospectiva:** `/retrospectiva` (`WrappedExperience`), visível de 1/dez a 31/jan (`isWrappedSeason`); slides em `year-slides.ts`; entrada em `/conta` e Ctrl+K.
- **Estúdio (W6):** `MobileCodeToolbar` ganhou Rodar/Desfazer/Refazer e botões de arquivo anterior/próximo; o editor aceita deslizar horizontal (só toque, `touch-action: pan-y`, limiar em `detectTabSwipe`). Projetos guiados: modelos em `src/modules/sandbox/guided-projects.ts` verificados pelo `runLessonForLanguage`; `GuidedChecklistPanel` aparece no Estúdio quando `guided-progress` vincula o projeto a um modelo (chave `codit:guided-progress:v1:<userId>`). `TrackPathEndCard` oferece o "Projeto final" da linguagem da trilha.

## Mapa das mudanças de 2026-12-26
- Chamadas (`modules/messaging/voice-call/`): `call-room-observer.ts` (ligação em andamento), `microphone-session.ts`, `use-call-continuity.ts` (segundo plano).
- Codit Connect (`modules/messaging/companion/`): `companion-host.ts` (computador), `companion-guest.ts` (celular), `companion-service.ts` (RPCs). Rota `/conectar`; painel na lista de aparelhos da chamada.
- Mensagens (`components/messaging/workspace/`): `use-open-conversation`, `use-thread-messages`, `use-chat-scroll`, `use-message-jump`; a fila é enviada por `chat-outbox-sync.tsx`.
- `dark:` segue `data-color-mode` e vale dentro de `.codit-code-surface`. Texto do Octopy usa `--octopy-accent-text`. O contraste do tema claro é medido por `tests/e2e/light-theme.spec.ts`.

## Demonstração sem conta (2026-12-27)
- **Rota `/demo`:** `DemoStudio` escolhe o exemplo (`src/modules/demo/demo-examples.ts`) e `DemoWorkbench` edita e roda. Página usa `SandboxFrame`; JavaScript, Python e SQL usam `runChatSnippet` (local). Nunca chama `code-runner` nem grava no banco.
- **Rascunho:** `guest-draft.ts`, um por exemplo em `codit:demo-draft:v1:<exemplo>`, validade de 30 dias. "Criar conta e salvar" marca `importRequested`; `GuestDraftImportCard` (em `/demo` e `/projetos`) pergunta antes de criar o projeto privado.
- **Volta depois do login:** `post-auth-path.ts` valida o `next` (`toSafeInternalPath`) e o guarda por 1 hora em `codit:auth:next:v1` para OAuth e confirmação por e-mail.

## Visitante sem conta (2026-12-27)
- **Trilhas:** decisão nova do dono troca a de 2026-12-10 ("trilhas só com conta"). O catálogo é público e `buildGuestUnlockMap` abre só o tutorial (ou as iniciantes, sem tutorial publicado). Duelo, ajuda e estudo em dupla continuam pedindo conta.
- **Código do visitante:** `guest-lesson-code.ts` guarda a última lição rodada por 1 hora em `codit:guest-lesson:v1` e devolve uma única vez depois do login, se a conta não tiver código naquela lição.
- **Turmas:** `ClassroomsVisitorPage` mostra `ClassroomDemoBoard` com alunos inventados e aviso na tela. O placar de cada aluno é conferido em `tests/unit/demo-classroom.test.ts`.
- **`SignInGate`:** traduzido, volta para a página atual (com a busca da URL) depois do login.

## Tradução (2026-12-27)
Texto novo de tela vai para `pt-br.ts` e `en.ts`; no componente use `useI18n().t`, fora do React use `translateForScreen`. Parâmetros com chaves duplas (`{{nome}}`). Tabelas de módulo guardam a chave (`TranslationKey`) e traduzem no uso. `tests/unit/i18n-hardcoded-text.test.ts` limita os textos fixos: o número só pode cair. Falta traduzir admin, retorno do login e as mensagens de erro dos serviços em `src/modules`.

## Peso inicial (2026-12-27)
`mapFilePathToEditorLanguage` mora em `components/sandbox/editor-language.ts`: importar de `sandbox-code-editor.tsx` fora de um `dynamic()` leva o CodeMirror (150 KB) para o carregamento inicial. `QuickPracticeModal` também só baixa ao abrir.
- **Toque antes da hora:** no celular lento de laboratório a tela aparece em 1,1 s e só responde aos 4,5 s (já era assim antes). `src/modules/theme/early-tap.ts`, no `<head>`, guarda o último toque em botão, mostra o botão mais claro (`data-tap-queued`) e o repete uma vez quando o React assume. Teste: `tests/e2e/early-tap.spec.ts`.

## Nivelamento
`/trilhas/prova?trilha=<slug>&nivelamento=1` reaproveita `track-exam.tsx`. Entradas: painel de quem já programa (`onboarding/placement-picker.tsx`) e aviso de trilha bloqueada (`pickPlacementTrack` em `track-unlock.ts` escolhe a prova que abre a trilha). Teste: `tests/e2e/placement.spec.ts`, só com teclado.

## Câmera nas chamadas
A câmera escolhida fica em `voicePrefsStore.cameraDeviceId` (por aparelho). `acquireCameraVideoStream(…, deviceId)` usa `exact` e volta para a padrão quando ela não está mais ligada; virar para a traseira ignora a escolha. `components/settings/camera-settings.tsx` mostra a prévia local, aberta só pelo botão e desligada ao sair ou esconder a aba. Trocar durante a chamada vale na hora. Teste: `tests/e2e/camera-settings.spec.ts`.

## Rolagem do editor (2026-12-27)
- `SandboxCodeEditor` só rola por dentro se o contêiner for flex em coluna com altura definida; sem altura ele cresce e quem rola é a página, como na lição. Antes faltava a altura no elemento do meio: na IDE, um arquivo maior que a tela era cortado e nem roda nem dedo rolavam. Teste: `tests/e2e/editor-scroll.spec.ts`, no computador e no celular.

## Barras do celular (2026-12-27)
- Topo e barra inferior usam vidro com 92% de preenchimento em `globals.css`. Com 40%, os nomes tinham contraste de 1,6 para 1 sobre o editor escuro e 1 para 1 no tema escuro sobre prévia clara. O axe não mede vidro: `tests/e2e/mobile-bars.spec.ts` compara o texto com os pixels.

## Servidor lento, mudo ou com erro (2026-12-27)
- `src/lib/supabase/fetch-with-deadline.ts`: leituras do banco e da conta desistem em 15 s e gravações em 30 s, contando só até a resposta começar. Arquivos e Edge Functions ficam de fora. Sem isso, um banco que aceita a conexão e não responde deixava seis telas em carregamento sem fim.
- Falha de carregamento nunca vira estado vazio: `/turmas`, a lição, o progresso da home e a lista de mensagens dizem que não carregou e oferecem "Tentar novamente". Zero de XP só aparece quando o perfil carregou.
- Lição com cópia no aparelho abre a cópia depois de 4 s de silêncio do servidor.
- `auth-provider.tsx` e `stored-session.ts`: token vencido com rede ruim não desconecta. A sessão guardada vale na tela depois de 4 s, o cliente renova sozinho e só a recusa do servidor encerra a conta. Perfil que não carregou é buscado de novo quando a rede ou a aba volta.
- Testes: `tests/e2e/database-down.spec.ts`, `tests/unit/fetch-with-deadline.test.ts`.

## Dicas da lição e turma ao vivo (2026-12-27)
- `lesson-hints.tsx` mostra as dicas escritas (`get_lesson_hints`), sem depender da IA. Regras em [[Banco-Dados]].
- `/turmas`: a lista de alunos do professor se atualiza sozinha (6 s enquanto vazia, 25 s depois, só com a aba visível). Antes, quem entrava só aparecia ao recarregar.

## Histórico de versões por trecho (2026-12-27)
- Na comparação, cada trecho alterado tem "Usar só este trecho da vN" (`findHunkStarts`/`applyDiffHunk` em `sandbox-diff.ts`). A troca passa por `commitFiles`, então vale também na edição em dupla, e o auto-save grava. Arquivo sem nenhuma linha em comum só volta pela restauração inteira.
- Projeto web sem `index.html` executa o arquivo principal (`compileProjectFilesToSource`); antes o JavaScript aparecia como texto na prévia. Testes: `version-part.spec.ts`, `sandbox-files.test.ts`.
