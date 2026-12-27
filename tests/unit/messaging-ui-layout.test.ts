import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MessageComposer } from "@/components/messaging/workspace/message-composer";
import { PT_BR_DICTIONARY } from "@/modules/i18n/dictionaries/pt-br";
import { MessageThreadPanel } from "@/components/messaging/workspace/message-thread-panel";
import type { ConversationSummary } from "@/modules/messaging/messaging-service";

/** Código do componente com cada chave trocada pelo texto que a pessoa lê. */
function readWithCopy(file: string): string {
  const dictionary: Record<string, string> = PT_BR_DICTIONARY;
  return fs
    .readFileSync(path.resolve(process.cwd(), file), "utf8")
    .replace(/\bt\("([^"]+)"\)/g, (call, key: string) => (dictionary[key] ? JSON.stringify(dictionary[key]) : call));
}

function createDirectSummary(): ConversationSummary {
  return {
    conversation: {
      id: "conv-1",
      kind: "direct",
      title: null,
      direct_pair_key: "u1:u2",
      created_by: "user-1",
      last_message_at: "2026-12-03T12:00:00.000Z",
      last_message_preview: "Oi!",
      pinned_message_id: null,
      pinned_preview: null,
      pinned_by: null,
      pinned_at: null,
      created_at: "2026-12-03T12:00:00.000Z",
      updated_at: "2026-12-03T12:00:00.000Z",
    },
    members: [],
    activeMemberCount: 2,
    currentMember: {
      conversation_id: "conv-1",
      user_id: "user-1",
      role: "member",
      joined_at: "2026-12-03T12:00:00.000Z",
      left_at: null,
      last_read_at: "2026-12-03T12:00:00.000Z",
      added_by: null,
      updated_at: "2026-12-03T12:00:00.000Z",
    },
    directPeer: {
      id: "user-2",
      full_name: "Ana Beatriz Oliveira de Souza Pereira",
      username: "anabeatriz",
      avatar_url: null,
      bio: null,
      github_username: null,
      headline: null,
      location: null,
      website_url: null,
      linkedin_url: null,
      banner_preset: "nebula",
      accent_theme: "violet",
      avatar_frame: "none",
      octopy_companion: "default",
      skills: [],
      last_seen_at: "2026-12-03T12:00:00.000Z",
      created_at: "2026-12-03T12:00:00.000Z",
      updated_at: "2026-12-03T12:00:00.000Z",
    },
    displayTitle: "Ana Beatriz Oliveira de Souza Pereira",
    unreadCount: 0,
    isDirectFriendActive: true,
    canSendMessages: true,
  };
}

describe("D1: Menu único de anexos na barra de envio (MessageComposer)", () => {
  it("mantém na barra apenas o botão '+', o campo de texto e o botão de envio/gravar voz", () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageComposer, {
        selectedSummary: createDirectSummary(),
        isOnline: true,
        sendingMessage: false,
        messageInput: "",
        showEmojiTray: false,
        codeComposerOpen: false,
        codeLanguage: "javascript",
        codeFilename: "",
        codeContent: "",
        projectPickerOpen: false,
        loadingMyProjects: false,
        myProjects: [],
        voiceRecorderOpen: false,
        uploadingImage: false,
        uploadingFile: false,
        uploadingAudio: false,
        replyTarget: null,
        imageInputRef: { current: null },
        fileInputRef: { current: null },
        composerRef: { current: null },
        onMessageInputChange: vi.fn(),
        onComposerKeyDown: vi.fn(),
        onSendMessage: vi.fn(),
        onToggleEmojiTray: vi.fn(),
        onInsertEmoji: vi.fn(),
        onToggleCodeComposer: vi.fn(),
        onCloseCodeComposer: vi.fn(),
        onCodeLanguageChange: vi.fn(),
        onCodeFilenameChange: vi.fn(),
        onCodeContentChange: vi.fn(),
        onSendCodeMessage: vi.fn(),
        onOpenProjectPicker: vi.fn(),
        onCloseProjectPicker: vi.fn(),
        onShareProject: vi.fn(),
        onToggleVoiceRecorder: vi.fn(),
        onCancelVoiceRecorder: vi.fn(),
        onSendVoiceRecording: vi.fn(async () => undefined),
        onCancelReply: vi.fn(),
        onImageFileSelected: vi.fn(),
        onAttachmentFileSelected: vi.fn(),
      }),
    );

    const formMatch = html.match(/<form[\s\S]*?<\/form>/);
    expect(formMatch).not.toBeNull();
    const formHtml = formMatch![0];

    // Apenas 2 botões dentro do form: '+' e enviar/gravar voz
    const buttonCount = (formHtml.match(/<button\b/g) ?? []).length;
    expect(buttonCount).toBe(2);
    expect(formHtml).toContain('aria-label="Abrir menu de anexos"');
    expect(formHtml).toContain('aria-haspopup="menu"');
    expect(formHtml).toContain('aria-controls="codit-composer-attachments-menu"');
    expect(formHtml).toContain('id="codit-message-composer"');
    expect(formHtml).toContain('aria-label="Gravar mensagem de voz"');

    // Nenhum botão solto antigo diretamente na barra
    expect(formHtml).not.toContain('aria-label="Inserir emoji"');
    expect(formHtml).not.toContain('aria-label="Enviar bloco de código"');
    expect(formHtml).not.toContain('aria-label="Anexar imagem"');
    expect(formHtml).not.toContain('aria-label="Anexar arquivo"');
    expect(formHtml).not.toContain('aria-label="Compartilhar mini-projeto"');
  });

  it("usa useDialogA11y, posicionamento acima da barra (bottom-full) e agrupa todas as opções no menu", () => {
    const source = readWithCopy("src/components/messaging/workspace/message-composer.tsx");

    expect(source).toContain("useDialogA11y({");
    expect(source).toContain('addEventListener("pointerdown"');
    expect(source).toContain("bottom-full left-0 z-30");
    expect(source).toContain('role="menu"');
    expect(source).toContain("Emojis rápidos");
    expect(source).toContain("Bloco de código");
    expect(source).toContain("Imagem");
    expect(source).toContain("Arquivo");
    expect(source).toContain("Compartilhar projeto");
    // Voz fica só no botão de microfone do composer, sem item duplicado no menu.
    expect(source).not.toContain("Mensagem de voz");
    expect(source).toContain('"Gravar mensagem de voz"');
  });
});

describe("D2: Altura real de /mensagens sem vão inferior (mobile, tablet, desktop e teclado)", () => {
  it("define altura exata das barras mobile e viewport de mensagens em globals.css", () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/globals.css"),
      "utf8",
    );

    expect(css).toContain(
      "--codit-mobile-topbar-height: calc(3rem + 1px + var(--codit-safe-top));",
    );
    expect(css).toContain(
      "--codit-mobile-bottombar-height: calc(3.5rem + 1px + var(--codit-safe-bottom));",
    );
    expect(css).toContain(
      "padding-bottom: var(--codit-mobile-bottombar-height);",
    );
    expect(css).not.toContain("calc(3.75rem + var(--codit-safe-bottom))");
    expect(css).toContain(".codit-messages-viewport");
    expect(css).toContain(
      "100dvh - var(--codit-safe-bottom) - var(--codit-offline-banner-height, 0px)",
    );
  });

  it("usa codit-messages-viewport com flex-1 min-h-0 sem altura rígida duplicada em MessagesWorkspace", () => {
    const source = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/components/messaging/messages-workspace.tsx",
      ),
      "utf8",
    );

    expect(source).toContain("codit-messages-viewport");
    expect(source).not.toContain("min-h-[460px]");
    expect(source).not.toContain("md:h-[calc(100dvh-5.5rem)]");
    expect(source).not.toContain("3.5rem-4.25rem");
    expect(source).not.toContain("sm:py-3");
  });
});

describe("D3: Cabeçalho da conversa limpo com menu de três pontos e alvos >= 44px", () => {
  it("exibe apenas ações principais (Voz, Vídeo) e menu de três pontos com alvos min-h-11", () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageThreadPanel, {
        userId: "user-1",
        selectedSummary: createDirectSummary(),
        isOnline: true,
        messages: [],
        lastOwnMessageId: null,
        threadStatus: "ready",
        hasMoreMessages: false,
        loadingOlderMessages: false,
        typingLabel: null,
        searchOpen: false,
        searchQuery: "",
        searchingMessages: false,
        searchResults: [],
        isConversationMuted: false,
        hasNotifications: true,
        activeCallInSelected: null,
        callError: null,
        isJoiningCall: false,
        isOutgoingRinging: false,
        ringingDeadlineMs: null,
        editingMessageId: null,
        editingDraft: "",
        savingEdit: false,
        highlightedMessageId: null,
        openReactionPickerId: null,
        loadingSharedProjectId: null,
        messagesContainerRef: { current: null },
        onBackToList: vi.fn(),
        onToggleSearch: vi.fn(),
        onSearchQueryChange: vi.fn(),
        onSubmitSearch: vi.fn(),
        onToggleConversationMute: vi.fn(),
        onJoinVoiceCall: vi.fn(),
        onLeaveVoiceCall: vi.fn(async () => undefined),
        onToggleMute: vi.fn(),
        onToggleDeafen: vi.fn(),
        onToggleCamera: vi.fn(async () => undefined),
        onSwitchCamera: vi.fn(async () => undefined),
        onToggleScreenShare: vi.fn(async () => undefined),
        onRetryMicrophone: vi.fn(async () => undefined),
        onDismissCallError: vi.fn(),
        onOpenMembersModal: vi.fn(),
        onOpenReport: vi.fn(),
        onLoadOlderMessages: vi.fn(),
        onScrollToMessage: vi.fn(),
        onOpenSharedProject: vi.fn(),
        onEditingDraftChange: vi.fn(),
        onCancelEdit: vi.fn(),
        onSaveEdit: vi.fn(),
        onStartEdit: vi.fn(),
        onReplyToMessage: vi.fn(),
        onToggleReactionPicker: vi.fn(),
        onToggleReaction: vi.fn(),
        onDeleteMessage: vi.fn(),
        onPinMessage: vi.fn(),
        onForwardMessage: vi.fn(),
      }),
    );

    const headerMatch = html.match(/<header[\s\S]*?<\/header>/);
    expect(headerMatch).not.toBeNull();
    const headerHtml = headerMatch![0];

    expect(headerHtml).toContain("z-20");
    expect(headerHtml).toContain("truncate");
    expect(headerHtml).toContain('aria-label="Iniciar chamada de voz"');
    expect(headerHtml).toContain('aria-label="Iniciar chamada de vídeo"');
    expect(headerHtml).toContain('aria-label="Mais opções da conversa"');
    expect(headerHtml).toContain('aria-haspopup="menu"');

    // Ações secundárias não ficam soltas no cabeçalho
    expect(headerHtml).not.toContain('aria-label="Buscar mensagens nesta conversa"');
    expect(headerHtml).not.toContain('aria-label="Denunciar ou bloquear usuário"');
    expect(headerHtml).not.toContain(">Perfil<");
    expect(headerHtml).not.toContain(">Moderar<");

    // Todos os botões no cabeçalho possuem área mínima de 44px (min-h-11)
    const buttons = headerHtml.match(/<button[^>]*>/g) ?? [];
    expect(buttons.length).toBe(4); // voltar + voz + vídeo + menu três pontos
    for (const btn of buttons) {
      expect(btn).toContain("min-h-11");
    }
  });

  it("agrupa Buscar, Silenciar, Perfil/Membros e Moderar no menu acessível com useDialogA11y", () => {
    const source = readWithCopy("src/components/messaging/workspace/message-thread-panel.tsx");

    expect(source).toContain("useDialogA11y({");
    expect(source).toContain('id="codit-thread-header-menu"');
    expect(source).toContain("Buscar na conversa");
    expect(source).toContain("Silenciar notificações");
    expect(source).toContain("Ver perfil");
    expect(source).toContain("Moderar");
  });
});
