# Design System, Composição & Personalização — Codit (`TCC-Codit`)

| Campo | Valor |
| :--- | :--- |
| **Projeto** | Codit (`TCC-Codit` — `v0.1.41`) |
| **Conceito Estético** | **Warm Technical Craft — Estúdio & Comunidade** |
| **Implementação Técnica** | `src/app/globals.css` · `src/modules/theme/*` · `src/modules/profiles/*` · `src/hooks/use-dialog-a11y.ts` |
| **Notas Relacionadas** | [[INDEX]] · [[DESIGN]] · [[Frontend]] · [[Arquitetura]] · [[Banco-Dados]] |

---

## 1. Regra das 3 Zonas de Peso Visual

Toda tela do Codit equilibra precisão de IDE com leveza de rede de estudos distribuindo os elementos em três zonas de densidade:

1. **Zona 1 — Shell e Navegação (`AppShell`, `CommandPalette`, `AppearanceNavbarControl`):**
   - Superfície discreta separada por hairline de `1px` (`--border-subtle`).
   - Acesso imediato por clique ou atalho (`Ctrl+K` paleta global, `?` / `Ctrl+/` mapa de atalhos) a rotas, busca `@username`, projetos recentes, notificações e aparência.
2. **Zona 2 — Fluxos Sociais, Conta e Leitura (`/comunidade`, `/mensagens`, `/conta`, `/admin`, `FriendshipsDrawer`):**
   - **Cabeçalhos de página abertos:** título e subtítulo direto no canvas, nunca trancados dentro de um card decorativo redundante.
   - **Hierarquia humana primeiro:** avatar (`UserAvatar`), nome, `@username`, `OctopyProfileStatus` e `BadgeList` precedem contadores técnicos.
   - **Formulários longos fatiados em abas curtas:** em `/conta`, separação clara entre identidade, estilo visual/mídia, vitrine de projetos, notificações e privacidade LGPD (com `AccountSignOutSection` explícita no fim).
3. **Zona 3 — Superfícies de Engenharia (`HeroWorkbench`, `/trilhas/licao`, `/projetos`, `ProjectStudioModal`, `SandboxPreview`):**
   - Área de código escura dedicada (`--bg-code`), fonte monoespaçada configurável (`--codit-editor-font-size`) e feedback explícito de fase (bootstrap WASM vs. execução `5s`).
   - Metadados secundários (descrição, tags, links de repositório/deploy) ficam recolhíveis em `ProjectStudioMetadataBar` para maximizar linhas visíveis de código.

---

## 2. Regras Anti-Clichê & Microcopy (`pt-BR` / `en`)

1. **Zero `eyebrows` ALL-CAPS decorativos** acima de títulos de página.
2. **Zero setas (`→`) em rótulos de botões ou links:** usar verbos diretos em *sentence case* (`"Abrir estúdio"`, `"Executar código"`, `"Salvar alterações"`).
3. **Zero pilhas de cartões repetitivos:** preferir listas contínuas com `divide-y` / `border-b` e painéis integrados.
4. **Números apenas em sequências reais:** indicadores `01`, `02`, `03` só em etapas ordenadas (wizard do instalador, onboarding, roadmap).
5. **Copy acionável e honesta:** estados de erro e indisponibilidade (como `service_not_configured` no `code-runner` ou `missing_vapid` no Web Push) explicam exatamente o estado do recurso sem jargão interno nem promessas falsas. Textos de UI compartilhados passam por `src/modules/i18n/dictionaries/{pt-br,en}.ts`.
6. **Movimento com propósito:** tokens em `globals.css` (`--ease-out`, `--ease-spring` via `linear()`, `--dur-press 90ms`, `--dur-fast 160ms`, `--dur-base 220ms`, `--dur-slow 320ms`). Clique encolhe botões (`scale .97`); overlays entram por keyframes globais (painel, drawer, bottom sheet); utilitários `.codit-enter`, `.codit-stagger` (`--i`), `.codit-pop`, `.codit-shake`, `.codit-check-draw`; troca de rota e pílula de navegação usam `<ViewTransition>` do React 19. Tudo zera com `prefers-reduced-motion` ou `html[data-reduce-motion="true"]`.
7. **Som e vibração:** sons sintetizados por Web Audio (`src/lib/feedback/ui-feedback.ts`, sem arquivos, sem mudança de CSP) e vibração só em ponteiro grosso. Categorias (mensagens, chamadas, aprendizado, interface) e volume em `Configurações > Acessibilidade e sons` (`codit:feedback-prefs:v1`). Interface começa desligada. Celebrações (`celebrate()`) só em conquista real.

---

## 3. Padrões Obrigatórios de Acessibilidade (A11y)

- **Pilha Global de Diálogos (`src/hooks/use-dialog-a11y.ts`):** todo modal, drawer ou popover interativo (`CommandPalette`, `ProjectStudioModal`, `QuickPracticeModal`, `ProfileMediaCropModal`, `ReportBlockModal`, menus `+` e `⋮` do chat) deve registrar-se em `useDialogA11y` para focus trap cíclico, restauração de foco e fechamento por `Escape` apenas no topo da pilha.
- **Navegação por Teclado em Tabs/Workbenches:** componentes tabulares como `HeroWorkbench` implementam `role="tablist"`, `aria-selected`, `ArrowLeft`/`ArrowRight`/`Home`/`End` e `role="tabpanel"`.
- **Estados Vazios e Carregamento:** utilizar `EmptyStateCard` (`src/components/ui/empty-state-card.tsx`) com CTA claro e `SkeletonList` (`src/components/ui/skeleton.tsx`) sem layout shift.

---

## 4. Sistema de Temas e Papéis de Parede do App (`src/modules/theme/`)

Renderizado 100% via atributos HTML (`data-color-mode`, `data-ui-theme`, `data-wallpaper`, `data-wallpaper-intensity`) + CSS/SVG procedural inline em `body::before` (~52 bytes em `public.profiles`, zero requisições de imagem e compatível com CSP estrita):

- **Modos de cor (`color_mode`):** `system` (padrão), `dark`, `light`.
- **6 Temas globais (`app_theme` em `appearance-catalog.ts`):**
  `original` (Original Codit) · `ocean_circuit` (Oceano Circuito) · `amber_terminal` (Âmbar Engenharia) · `forest_syntax` (Floresta Sintaxe) · `nordic_frost` (Gelo Nórdico) · `mono_graphite` (Grafite Editorial).
- **8 Papéis de parede procedurais (`wallpaper_preset`):**
  `original` · `blueprint_grid` · `circuit_traces` · `topographic_flow` · `constellation_nodes` · `isometric_matrix` · `aurora_mesh` · `minimal_paper`.
- **3 Intensidades (`wallpaper_intensity`):** `subtle`, `balanced` (padrão), `vivid`.
- **Fundos do chat (`src/modules/messaging/chat-wallpaper.ts`, só no aparelho):** estilos `doodle` (Código), `dots`, `grid`, `graph` (Milimetrado), `blueprint` (Planta), `circuit`, `topo` (Relevo), `constellation` — todos com máscara/linhas tingidas por tokens; 8 cores sólidas misturadas ao `--bg-canvas` (`--chat-solid-*`); sem glows radiais.
- **Liquid glass (`html[data-glass="on"]`, só no celular):** o atributo só é aplicado se o menor lado da tela for < 600px e houver toque (`isPhoneDevice` em `glass-settings.ts`; mesma regra inline no script de boot de `glass-boot.ts`). Tablet e computador não recebem vidro e o toggle não aparece lá. No celular, o toggle em Aparência continua (`codit:glass-prefs:v1`). Barra inferior com borda de luz, sombra e resposta ao toque (`:active` encolhe, sem movimento com `data-reduce-motion`). Camada CSS no fim de `globals.css`: superfícies `bg-surface/elevated` viram vidro (`color-mix` + `backdrop-filter` + brilho no topo), botões primários em vidro colorido, scrims desfocam, `--bg-code` fica sólido. Desliga em alto contraste, `prefers-reduced-transparency` e sem `backdrop-filter`.

---

## 5. Sistema de Personalização Visual de Perfil (`src/modules/profiles/`)

Gravado exclusivamente via RPC `update_profile_customization` (mídia) e `update_profile_status` (status):

- **Mídia com Crop e Remoção de EXIF (`profile-media-processor.ts` + bucket `profile-media`):**
  - `avatar` (crop `1:1`, máx. `2 MB`), `banner` (crop `3:1`, máx. `3 MB`), `background` (máx. `3 MB` + `background_opacity` `0..1` + scrim automático `computeProfileContentScrimOpacity`), `nameplate` (crop `3:1`, máx. `2 MB`).
- **6 Presets de Nameplate (`nameplate_preset` em `UserNameplateCard`):**
  `nebula_glow` · `cyber_grid` · `aurora_wave` · `sunset_synth` · `emerald_circuit` · `royal_gold` (além de `none` ou `image` customizada, sempre com gradiente horizontal protetor sob o texto/badges).
- **10 Fontes de Perfil Self-Hosted (`profile_font` em `profile-fonts.ts` / `public/fonts/*.woff2`):**
  - Sans: `default` (Geist), `inter`, `outfit`, `space_grotesk`
  - Serif: `lora`, `merriweather`
  - Mono: `jetbrains_mono`, `fira_code`
  - Manuscritas: `caveat`, `patrick_hand`
- **Status do Octopy (`OctopyProfileStatus`):** combinação opcional de `status_emoji`, `status_text` curto e `status_gif_url` HTTPS validado.

---

## 6. Navegação
[[INDEX]] · [[DESIGN]] · [[Frontend]] · [[Arquitetura]] · [[Banco-Dados]] · [[STATE]]

## Tokens de status

Use `var(--status-success)`, `var(--status-error)` e `var(--status-warning)` (com modificador de opacidade, ex.: `bg-[var(--status-error)]/10`). Valores escuros no modo claro garantem contraste AA. Classes Tailwind `red|green|amber-*` são bloqueadas por `tests/unit/design-tokens.test.ts`; exceção: `code-message-block.tsx` (paleta de sintaxe em fundo sempre escuro).
