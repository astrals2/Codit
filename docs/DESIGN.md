# DESIGN.md — Especificação Visual e Tokens Semânticos (`v0.1.41`)

## 1. Direção Estética ("Craft Studio", nunca "AI SaaS")
O Codit é um estúdio de código multi-arquivo com comunidade, mensagens ricas e tutoria socrática (**Octopy**), rodando em Web/PWA, Desktop Windows e Android.
O visual transmite uma **ferramenta de engenharia autoral** (referências: Linear, Raycast, Zed, GitHub) combinada com clareza editorial — **nunca** um template genérico de startup de IA.

### Regras Inegociáveis (Anti-AI Slop)
- **PROIBIDO:** Gradientes roxo/índigo/ciano decorativos em painéis de UI, brilho neon (`shadow-[0_0_20px_...]`), `backdrop-blur` exagerado fora de barras/scrims funcionais, fundos `#000000` puros com texto `#FFFFFF` puro, e grades repetitivas de 3–4 cards idênticos com ícones em círculos coloridos.
- **PROIBIDO:** Mais de 2 CTAs competindo no mesmo bloco visual. Toda seção tem **1 ação primária** e no máximo **1 secundária**.
- **PROIBIDO:** Cores utilitárias hardcoded (`bg-zinc-900`, `text-slate-400`, `border-gray-800`) em componentes de layout — toda superfície, texto e borda **deve** usar os tokens CSS abaixo para respeitar os 6 temas e o modo claro/escuro.
- **PROIBIDO:** Aliases legados do Tailwind (`text-muted`, `text-foreground`, `bg-surface-muted`, `bg-accent`, `border-border`...): foram removidos do `@theme` e o teste `design-tokens.test.ts` bloqueia a volta. Use `text-[var(--text-secondary)]` etc.
- **OBRIGATÓRIO:** Separação por **hairlines** (`border-b`, `border-r` de `1px` em `--border-subtle`) e contraste sólido de superfície em vez de sombras difusas (`shadow-lg`, `shadow-xl`).

---

## 2. Tokens de Cor (`src/app/globals.css` — Tailwind CSS v4)

```css
:root {
  /* Modo Escuro (Padrão do Estúdio) */
  --bg-canvas: #0D0E11;        /* Fundo principal do app (recebe wallpaper sutil se ativo) */
  --bg-surface: #13151A;       /* Painéis, sidebar, cards de leitura */
  --bg-elevated: #1A1D24;      /* Popovers, hover, menus, inputs em foco */
  --bg-code: #0A0B0E;          /* CodeMirror 6, console e blocos de código */

  --border-subtle: #23262F;    /* Divisórias padrão (hairlines 1px) */
  --border-strong: #323744;    /* Hover de borda, inputs ativos */

  --text-primary: #ECEEF2;     /* Títulos e leitura primária */
  --text-secondary: #9AA0AE;   /* Descrições e textos de apoio */
  --text-muted: #858B9A;       /* Timestamps, placeholders, metadados secundários (≥4,5:1 no canvas) */

  /* Destaque Primário (Sobrescrito dinamicamente pelos 6 temas em data-ui-theme) */
  --accent-primary: #F59E0B;
  --accent-primary-hover: #D97706;
  --accent-primary-fg: #0D0E11;
  --accent-soft: rgba(245, 158, 11, 0.12);

  /* Semântica Estrita de Estado */
  --status-success: #22C55E;   /* Teste passou, código executou, online */
  --status-error: #EF4444;     /* Falha de execução, bloqueio, ação destrutiva */
  --status-voice: #38BDF8;     /* Sala WebRTC ativa / compartilhamento de tela */
  --octopy-accent: #10B981;    /* Borda/indicador do tutor Octopy */
}

[data-theme="light"], [data-color-mode="light"] {
  --bg-canvas: #F8F8F6;        /* Papel quente suave, sem branco estourado */
  --bg-surface: #FFFFFF;
  --bg-elevated: #F1F1EE;
  --bg-code: #121419;          /* Área de código permanece escura para sintaxe */
  --border-subtle: #E4E4DF;
  --border-strong: #C9C9C1;
  --text-primary: #141518;
  --text-secondary: #525660;
  --text-muted: #5B606C;
  --accent-primary: #D97706;
  --accent-primary-hover: #B45309;
  --accent-primary-fg: #FFFFFF;
  --accent-soft: rgba(217, 119, 6, 0.10);
}
```

### Regra de Contraste para Papéis de Parede & Mídia de Perfil
- **Wallpaper do App (`body::before`):** aplicado exclusivamente sobre `--bg-canvas`; áreas de código (`--bg-code`) e leitura de lições mantêm superfície sólida/controlada. O preset `original` usa um único brilho suave no topo (8%), sem o segundo halo lateral.
- **Superfície de código:** `--bg-code` é escura nos dois modos; dentro de qualquer elemento `bg-[var(--bg-code)]` os tokens `--text-*` voltam para a escala escura (`globals.css`), e o gutter do CodeMirror usa `#858B9A`.
- **Fundo do chat (`.codit-chat-wallpaper`):** escolhido pelo usuário; todo texto fora das bolhas (data, horário, "Visto", remetente, fila, cartão de introdução) vira pílula opaca `--bg-surface` 90% + hairline, a bolha recebida ganha hairline e imagens começam com suavização ≥ 30% sugerida pela luminância.
- **Perfil Customizado (`ProfileHeroCard`, `PublicProfileView`):** o banner fica **isolado no topo** (`h-32 sm:h-40`, `overflow-hidden`, `object-cover`, `border-b`); a imagem de fundo do perfil fica **contida apenas no corpo inferior** com `blur-[2px]` e scrim calculado por `computeProfileContentScrimOpacity()` (`0.80`..`0.96`) garantindo contraste WCAG AA mesmo com opacidade `1.0`.

---

## 3. Tipografia Tripla + Fontes de Perfil Self-Hosted

Carregadas em `src/app/layout.tsx` via `next/font/google` (`display: "swap"`):

| Papel | Variável CSS / Família | Uso Obrigatório |
| :--- | :--- | :--- |
| **Display / Títulos** | `--font-plus-jakarta` (`Plus Jakarta Sans`) | `H1`/`H2`, cabeçalhos de página e nomes de trilhas (`tracking-[-0.025em]`). |
| **Interface / Leitura** | `--font-geist` (`Geist`) | Corpo de UI, enunciados Markdown, feed da comunidade, mensagens e orientações do Octopy. |
| **Código / Técnico** | `--font-jetbrains-mono` (`JetBrains Mono`) | Editor CodeMirror (`--codit-editor-font-size`), caminhos de arquivo (`src/main.py`), `@username`, contadores de versão/tempo e badges de linguagem. |
| **Personalização de Perfil** | `public/fonts/*.woff2` (`src/modules/profiles/profile-fonts.ts`) | 10 opções (`default`, `inter`, `outfit`, `space_grotesk`, `lora`, `merriweather`, `jetbrains_mono`, `fira_code`, `caveat`, `patrick_hand`) aplicadas **somente** ao card/página de perfil do usuário. |

---

## 4. Geometria, Bordas, Safe-Area & Viewport

- **Botão único:** `src/components/ui/button.tsx` (`Button`, `ButtonLink`, `buttonClasses`) com variantes `primary | secondary | ghost | danger` e alturas `sm | md | lg`; botões novos usam o componente, não classes soltas.
- **Piso tipográfico:** nada abaixo de `text-[11px]`; abaixo de `sm` em telas de toque o utilitário sobe para 12px (`globals.css`). Títulos usam `text-wrap: balance`, parágrafos `pretty`.
- **Raios Contidos:** `rounded-md` (`6px`) em botões, inputs, abas e badges; `rounded-lg` (`8px`) em painéis, containers do Sandbox e modais; `rounded-full` em avatares. Evitar `rounded-2xl`/`3xl` em containers funcionais.
- **Bordas & Sombras:** Hairlines `border border-[var(--border-subtle)]` sem empilhar bordas duplas (container com borda + filho imediato com borda). Zero sombra em cards estáticos; `shadow-sm` restrito a menus flutuantes, toasts e modais.
- **Alvos de Toque & Safe-Area:** Botões e ações mobile têm altura mínima de `44px` (`min-h-11`); controles compactos (`h-7…9`, `min-h-7…9`, `size-8/9`) recebem em `pointer: coarse` uma área de toque invisível de 44px via `::after`, usando `--codit-safe-{top,right,bottom,left}` e `interactiveWidget: "resizes-content"` para convivência limpa com recortes de tela e teclado virtual Android/iOS.

---

## 5. Arquitetura de Layout (`AppShell` & Módulos Principais)

### 5.1 Shell Responsivo Único (`src/components/layout/top-navbar.tsx`)
- **Desktop (`>= lg`):** Sidebar fixa à esquerda (`w-[280px]`, rodapé `SidebarUserPanel` com nameplate, microfone, áudio e ajustes) com logo Codit, links principais (`Início`, `Trilhas`, `Projetos`, `Comunidade`, `Mensagens`, mais `Admin` exclusivo para staff `founder`/`admin`), atalho da paleta `Ctrl+K` e rodapé com `Aparência`, `Notificações`, `Amigos` e `Perfil (@username)`. Área principal fluida sem topbar duplicada.
- **Mobile / Capacitor (`< lg`):** Top Bar compacta (`h-12`, contexto da rota + controles rápidos sem botão de logout solto) e Bottom Tab Bar fixa (`h-14` + `safe-area-inset-bottom`) com os 5 destinos centrais.

### 5.2 Diretrizes Específicas por Superfície
- **Home (`/`, `HeroWorkbench`):** Hero assimétrico em 2 colunas (proposta direta + máx. 2 CTAs à esquerda; workbench real navegável por teclado à direita) + `FirstStepsCard` com atalho direto para a próxima lição.
- **Estúdio & IDE (`/projetos`, `ProjectStudioModal`):**
  - Modo padrão e modo **IDE Tela Cheia** (4 regiões redimensionáveis: `ProjectFileExplorer` à esquerda, abas + `SandboxCodeEditor` ao centro, `SandboxPreview`/Console e dock lateral direito do Octopy, mais `QuickOpenModal` `Ctrl+P` e barra de status).
  - Em telas pequenas com teclado virtual aberto, `MobileCodeToolbar` fixa atalhos de sintaxe acima do teclado e recolhe cromos secundários.
- **Comunidade (`/comunidade`) & Nameplates (`UserNameplateCard`):**
  - Feed em lista contínua dividida por `border-b border-[var(--border-subtle)]`, destacando o bloco de código/preview clonável.
  - `UserNameplateCard` renderiza faixa horizontal compacta com gradiente lateral de legibilidade (6 presets oficiais ou arte customizada) + `BadgeList` no diretório de pessoas e na sidebar de conversas.
- **Mensagens (`/mensagens`, `.codit-messages-viewport`):**
  - Duas colunas sem folga inferior; cabeçalho da conversa enxuto (`Voz`, `Vídeo` e menu `⋮` `z-20`); barra inferior `MessageComposer` com botão único `+` (menu acessível abrindo acima da barra) + campo expansível + enviar; `CallStagePanel` ancorado com `--status-voice` quando há chamada ativa.
- **Admin (`/admin`, `AdminWorkspace`):** Abas densas e diretas (`Emblemas` e `Administradores`) com preview real do `BadgeList` antes de salvar.

---

## 6. Checklist Rápido de Auditoria Visual
1. Alguma cor está hardcoded fora de `var(--...)`? → **Converter para token semântico.**
2. Há mais de 2 CTAs competindo no mesmo bloco ou setas `→` em botões? → **Enxugar.**
3. O modal/menu novo usa `useDialogA11y` (focus trap + `Escape` em pilha)? → **Obrigatório.**
4. Funciona sem scroll horizontal e sem cobrir inputs com teclado em `360px` (Android) e `1440px` (Desktop)? → **Validar.**
5. `@username`, caminhos de arquivo, versões e tempos estão em `font-mono`? → **Padronizar.**

## 7. Navegação
[[INDEX]] · [[design-system]] · [[Frontend]] · [[Arquitetura]] · [[STATE]]
