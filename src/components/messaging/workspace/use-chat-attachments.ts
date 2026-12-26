"use client";

import {
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import { normalizeFenceLanguage } from "@/components/messaging/workspace/inline-format";
import {
  withReplyPreview,
} from "@/components/messaging/workspace/messages-formatters";
import { emitMessagesChanged } from "@/lib/social-events";
import {
  getSupabaseClient,
  type CoditSupabaseClient,
} from "@/lib/supabase/client";
import type { SandboxProjectRow } from "@/lib/supabase/database.types";
import {
  sendAudioConversationMessage,
  sendCodeConversationMessage,
  sendFileConversationMessage,
  sendImageConversationMessage,
  sendProjectShareConversationMessage,
  type ChatMessageItem,
  type ConversationSummary,
} from "@/modules/messaging/messaging-service";
import type { VoiceRecordingResult } from "@/modules/messaging/voice-recorder";
import {
  listUserSandboxProjects,
} from "@/modules/sandbox/sandbox-project-service";

const MAX_DROPPED_FILES = 5;

interface UseChatAttachmentsParams {
  userId: string | null;
  isOnline: boolean;
  selectedSummary: ConversationSummary | null;
  sendingMessage: boolean;
  setSendingMessage: Dispatch<SetStateAction<boolean>>;
  messageInput: string;
  replyTarget: ChatMessageItem | null;
  setShowEmojiTray: Dispatch<SetStateAction<boolean>>;
  setWorkspaceError: Dispatch<SetStateAction<string | null>>;
  /** Põe a mensagem na conversa em que foi enviada e libera o campo dela. */
  onMessageSent: (
    item: ChatMessageItem,
    used: { text: string; replyTarget: ChatMessageItem | null },
  ) => void;
}

interface Delivery {
  setBusy: Dispatch<SetStateAction<boolean>>;
  /** Texto do campo que vai junto (legenda ou o próprio conteúdo). */
  text?: string;
  /** Do segundo arquivo em diante: sem legenda, sem citação e sem apagar o erro anterior. */
  isFollowUp?: boolean;
  fallbackError: string;
  send: (
    client: CoditSupabaseClient,
    conversationId: string,
    options: { replyToMessageId: string | null },
  ) => Promise<ChatMessageItem>;
}

/** Envio de código, imagem, arquivo, áudio e mini-projeto na conversa aberta. */
export function useChatAttachments({
  userId,
  isOnline,
  selectedSummary,
  sendingMessage,
  setSendingMessage,
  messageInput,
  replyTarget,
  setShowEmojiTray,
  setWorkspaceError,
  onMessageSent,
}: UseChatAttachmentsParams) {
  const [codeComposerOpen, setCodeComposerOpen] = useState(false);
  const [codeLanguage, setCodeLanguage] = useState("javascript");
  const [codeFilename, setCodeFilename] = useState("");
  const [codeContent, setCodeContent] = useState("");
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [myProjects, setMyProjects] = useState<SandboxProjectRow[]>([]);
  const [loadingMyProjects, setLoadingMyProjects] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [voiceRecorderOpen, setVoiceRecorderOpen] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function deliver({
    setBusy,
    text = "",
    isFollowUp = false,
    fallbackError,
    send,
  }: Delivery): Promise<boolean> {
    const usedReply = isFollowUp ? null : replyTarget;
    const client = getSupabaseClient();
    if (!userId || !selectedSummary || !isOnline || !client) {
      return false;
    }
    setBusy(true);
    if (!isFollowUp) {
      setWorkspaceError(null);
    }
    try {
      const created = await send(client, selectedSummary.conversation.id, {
        replyToMessageId: usedReply?.message.id ?? null,
      });
      onMessageSent(withReplyPreview(created, usedReply), {
        text,
        replyTarget: usedReply,
      });
      emitMessagesChanged();
      return true;
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : fallbackError);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleSendCodeMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || sendingMessage) {
      return;
    }
    const sent = await deliver({
      setBusy: setSendingMessage,
      fallbackError: "Não foi possível enviar o bloco de código.",
      send: (client, conversationId, options) =>
        sendCodeConversationMessage(
          userId,
          conversationId,
          {
            code: codeContent,
            language: codeLanguage,
            filename: codeFilename.trim() || undefined,
          },
          client,
          options,
        ),
    });
    if (sent) {
      setCodeContent("");
      setCodeFilename("");
      setCodeComposerOpen(false);
    }
  }

  /** Texto em cerca ``` enviado pelo campo normal vira bloco de código. */
  async function sendFencedCode(code: string, language: string): Promise<boolean> {
    if (!userId || sendingMessage) {
      return false;
    }
    return deliver({
      setBusy: setSendingMessage,
      text: messageInput.trim(),
      fallbackError: "Não foi possível enviar o bloco de código.",
      send: (client, conversationId, options) =>
        sendCodeConversationMessage(
          userId,
          conversationId,
          { code, language: normalizeFenceLanguage(language) },
          client,
          options,
        ),
    });
  }

  /** Arquivos colados (Ctrl+V) ou arrastados para a conversa. Até 5 por vez. */
  async function handleDroppedFiles(files: readonly File[]) {
    for (const [index, file] of files.slice(0, MAX_DROPPED_FILES).entries()) {
      const isFollowUp = index > 0;
      if (file.type.startsWith("image/")) {
        await handleImageFileSelected(file, isFollowUp);
      } else {
        await handleAttachmentFileSelected(file, isFollowUp);
      }
    }
    if (files.length > MAX_DROPPED_FILES) {
      setWorkspaceError(
        (current) =>
          current ??
          `Só os ${MAX_DROPPED_FILES} primeiros arquivos foram enviados. Envie os outros em seguida.`,
      );
    }
  }

  async function handleImageFileSelected(file: File | null, isFollowUp = false) {
    if (!file || !userId) {
      return;
    }
    const caption = isFollowUp ? "" : messageInput.trim();
    await deliver({
      setBusy: setUploadingImage,
      text: caption,
      isFollowUp,
      fallbackError: "Não foi possível enviar a imagem.",
      send: (client, conversationId, options) =>
        sendImageConversationMessage(
          userId,
          conversationId,
          file,
          caption || undefined,
          client,
          options,
        ),
    });
    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
  }

  async function handleAttachmentFileSelected(
    file: File | null,
    isFollowUp = false,
  ) {
    if (!file || !userId) {
      return;
    }
    const caption = isFollowUp ? "" : messageInput.trim();
    await deliver({
      setBusy: setUploadingFile,
      text: caption,
      isFollowUp,
      fallbackError: "Não foi possível enviar o arquivo.",
      send: (client, conversationId, options) =>
        sendFileConversationMessage(
          userId,
          conversationId,
          file,
          caption || undefined,
          client,
          options,
        ),
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleSendVoiceRecording(recording: VoiceRecordingResult) {
    if (!userId || uploadingAudio) {
      return;
    }
    const sent = await deliver({
      setBusy: setUploadingAudio,
      fallbackError: "Não foi possível enviar a mensagem de voz.",
      send: (client, conversationId, options) =>
        sendAudioConversationMessage(
          userId,
          conversationId,
          {
            blob: recording.blob,
            mimeType: recording.mimeType,
            durationMs: recording.durationMs,
            waveform: recording.waveform,
          },
          client,
          options,
        ),
    });
    if (sent) {
      setVoiceRecorderOpen(false);
    }
  }

  async function handleOpenProjectPicker() {
    if (projectPickerOpen) {
      setProjectPickerOpen(false);
      return;
    }
    setCodeComposerOpen(false);
    setShowEmojiTray(false);
    setProjectPickerOpen(true);

    if (!userId || myProjects.length > 0) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setLoadingMyProjects(true);
    try {
      const list = await listUserSandboxProjects(userId, client);
      setMyProjects(list);
    } catch (error) {
      setWorkspaceError(
        error instanceof Error
          ? error.message
          : "Não foi possível carregar seus mini-projetos.",
      );
    } finally {
      setLoadingMyProjects(false);
    }
  }

  async function handleShareProject(project: SandboxProjectRow) {
    if (!userId || sendingMessage) {
      return;
    }
    const caption = messageInput.trim();
    const sent = await deliver({
      setBusy: setSendingMessage,
      text: caption,
      fallbackError: "Não foi possível compartilhar o projeto.",
      send: (client, conversationId, options) =>
        sendProjectShareConversationMessage(
          userId,
          conversationId,
          project,
          caption || undefined,
          client,
          options,
        ),
    });
    if (sent) {
      setProjectPickerOpen(false);
    }
  }

  return {
    codeComposerOpen,
    setCodeComposerOpen,
    codeLanguage,
    setCodeLanguage,
    codeFilename,
    setCodeFilename,
    codeContent,
    setCodeContent,
    projectPickerOpen,
    setProjectPickerOpen,
    myProjects,
    loadingMyProjects,
    uploadingImage,
    uploadingFile,
    voiceRecorderOpen,
    setVoiceRecorderOpen,
    uploadingAudio,
    imageInputRef,
    fileInputRef,
    handleSendCodeMessage,
    sendFencedCode,
    handleDroppedFiles,
    handleImageFileSelected,
    handleAttachmentFileSelected,
    handleSendVoiceRecording,
    handleOpenProjectPicker,
    handleShareProject,
  };
}
