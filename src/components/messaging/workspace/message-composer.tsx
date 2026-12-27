"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { VoiceNoteRecorder } from "@/components/messaging/voice-note-recorder";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  applyMention,
  findMentionQuery,
  type MentionQuery,
} from "@/components/messaging/workspace/mentions";
import { SlashCommandPanel } from "@/components/messaging/workspace/slash-command-panels";
import { QUICK_EMOJIS } from "@/components/messaging/workspace/messages-formatters";
import { SANDBOX_LANGUAGE_LABELS } from "@/components/social/social-labels";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import type { SandboxProjectRow } from "@/lib/supabase/database.types";
import {
  MAX_CODE_MESSAGE_LENGTH,
  MAX_MESSAGE_LENGTH,
} from "@/modules/messaging/messaging-schemas";
import {
  filterSlashCommands,
  findSlashQuery,
  type SlashCommandDef,
  type SlashCommandId,
  type SlashQuery,
} from "@/modules/messaging/slash-commands";
import type {
  ChatMessageItem,
  ConversationSummary,
} from "@/modules/messaging/messaging-service";
import type { VoiceRecordingResult } from "@/modules/messaging/voice-recorder";

interface MessageComposerProps {
  selectedSummary: ConversationSummary;
  isOnline: boolean;
  sendingMessage: boolean;
  messageInput: string;
  showEmojiTray: boolean;
  codeComposerOpen: boolean;
  codeLanguage: string;
  codeFilename: string;
  codeContent: string;
  projectPickerOpen: boolean;
  loadingMyProjects: boolean;
  myProjects: SandboxProjectRow[];
  voiceRecorderOpen: boolean;
  uploadingImage: boolean;
  uploadingFile: boolean;
  uploadingAudio: boolean;
  replyTarget: ChatMessageItem | null;
  imageInputRef: RefObject<HTMLInputElement | null>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onMessageInputChange: (value: string) => void;
  onComposerKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onComposerPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  onSendMessage: (event: FormEvent<HTMLFormElement>) => void;
  onToggleEmojiTray: () => void;
  onInsertEmoji: (emoji: string) => void;
  onToggleCodeComposer: () => void;
  onCloseCodeComposer: () => void;
  onCodeLanguageChange: (value: string) => void;
  onCodeFilenameChange: (value: string) => void;
  onCodeContentChange: (value: string) => void;
  onSendCodeMessage: (event: FormEvent<HTMLFormElement>) => void;
  onOpenProjectPicker: () => void;
  onCloseProjectPicker: () => void;
  onShareProject: (project: SandboxProjectRow) => void;
  onToggleVoiceRecorder: () => void;
  onCancelVoiceRecorder: () => void;
  onSendVoiceRecording: (recording: VoiceRecordingResult) => Promise<void>;
  onCancelReply: () => void;
  onImageFileSelected: (file: File | null) => void;
  onAttachmentFileSelected: (file: File | null) => void;
  /** Um comando de barra enviou mensagem por conta própria: recarregar a conversa. */
  onSlashMessageSent?: () => void;
}

export function MessageComposer({
  selectedSummary,
  isOnline,
  sendingMessage,
  messageInput,
  showEmojiTray,
  codeComposerOpen,
  codeLanguage,
  codeFilename,
  codeContent,
  projectPickerOpen,
  loadingMyProjects,
  myProjects,
  voiceRecorderOpen,
  uploadingImage,
  uploadingFile,
  uploadingAudio,
  replyTarget,
  imageInputRef,
  fileInputRef,
  composerRef,
  onMessageInputChange,
  onComposerKeyDown,
  onComposerPaste,
  onSendMessage,
  onToggleEmojiTray,
  onInsertEmoji,
  onToggleCodeComposer,
  onCloseCodeComposer,
  onCodeLanguageChange,
  onCodeFilenameChange,
  onCodeContentChange,
  onSendCodeMessage,
  onOpenProjectPicker,
  onCloseProjectPicker,
  onShareProject,
  onToggleVoiceRecorder,
  onCancelVoiceRecorder,
  onSendVoiceRecording,
  onCancelReply,
  onImageFileSelected,
  onAttachmentFileSelected,
  onSlashMessageSent,
}: MessageComposerProps) {
  const { t } = useI18n();
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [slash, setSlash] = useState<SlashQuery | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashPanel, setSlashPanel] = useState<"help" | "duel" | null>(null);
  const isDirectConversation = selectedSummary.conversation.kind === "direct";
  const slashDefs: SlashCommandDef[] = [
    { id: "code", name: t("chatPlus.slash.code.name"), dmOnly: false },
    { id: "help", name: t("chatPlus.slash.help.name"), dmOnly: false },
    { id: "duel", name: t("chatPlus.slash.duel.name"), dmOnly: true },
    { id: "project", name: t("chatPlus.slash.project.name"), dmOnly: false },
  ];
  const slashCandidates = slash
    ? filterSlashCommands(slashDefs, slash.query, isDirectConversation)
    : [];
  const slashOpen = slashCandidates.length > 0;
  const activeSlashIndex = Math.min(slashIndex, Math.max(slashCandidates.length - 1, 0));

  function pickSlash(id: SlashCommandId) {
    onMessageInputChange("");
    setSlash(null);
    if (id === "code") {
      if (!codeComposerOpen) onToggleCodeComposer();
    } else if (id === "project") {
      onOpenProjectPicker();
    } else {
      setSlashPanel(id === "help" ? "help" : "duel");
    }
  }

  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentionCandidates = mention
    ? selectedSummary.members
        .filter(
          (item) =>
            item.member.left_at === null &&
            item.profile.id !== selectedSummary.currentMember.user_id &&
            item.profile.username
              .toLowerCase()
              .startsWith(mention.query.toLowerCase()),
        )
        .slice(0, 5)
    : [];
  const mentionOpen = mentionCandidates.length > 0;
  const activeMentionIndex = Math.min(
    mentionIndex,
    Math.max(mentionCandidates.length - 1, 0),
  );

  function updateMentionFromTextarea(target: HTMLTextAreaElement) {
    setMention(findMentionQuery(target.value, target.selectionStart ?? 0));
  }

  function pickMention(username: string) {
    const textarea = composerRef.current;
    if (!mention || !textarea) return;
    const caret = textarea.selectionStart ?? messageInput.length;
    const result = applyMention(messageInput, mention, caret, username);
    onMessageInputChange(result.text);
    setMention(null);
    window.requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(result.caret, result.caret);
    });
  }
  const attachmentTriggerRef = useRef<HTMLButtonElement | null>(null);
  const attachmentMenuRef = useRef<HTMLDivElement | null>(null);
  const isUploadingAttachment =
    uploadingImage || uploadingFile || uploadingAudio;

  useDialogA11y({
    open: attachmentMenuOpen,
    containerRef: attachmentMenuRef,
    onClose: () => setAttachmentMenuOpen(false),
  });

  useEffect(() => {
    if (!attachmentMenuOpen) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      if (
        attachmentMenuRef.current?.contains(target) ||
        attachmentTriggerRef.current?.contains(target)
      ) {
        return;
      }
      setAttachmentMenuOpen(false);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [attachmentMenuOpen]);

  function handleAttachmentMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const container = attachmentMenuRef.current;
    if (!container) {
      return;
    }
    const items = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not([disabled])',
      ),
    );
    if (items.length === 0) {
      return;
    }
    const currentIndex = items.findIndex(
      (item) => item === document.activeElement,
    );

    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  return (
    <footer className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 sm:px-4 sm:py-2.5">
      {!selectedSummary.canSendMessages ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-4 py-2.5 text-xs text-[var(--text-primary)]">
          <p>
            {t("messageComposer.only")} <strong>{t("messageComposer.acceptedFriends")}</strong> {t("messageComposer.canSendMessagesOrStartVoice")}
          </p>
          {selectedSummary.directPeer ? (
            <Link
              href={`/comunidade/perfil?u=${encodeURIComponent(selectedSummary.directPeer.username)}`}
              className="inline-flex min-h-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-semibold text-[var(--accent-primary-hover)] hover:border-[var(--accent-primary)]"
            >
              {t("messageComposer.openTheProfileOf")}{selectedSummary.directPeer.username}
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          {showEmojiTray ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/75 px-2.5 py-1.5">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onInsertEmoji(emoji)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-base transition-transform hover:scale-110 hover:bg-[var(--bg-surface)]"
                >
                  {emoji}
                </button>
              ))}
            </div>
          ) : null}

          {codeComposerOpen ? (
            <form
              onSubmit={onSendCodeMessage}
              className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/75 p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={t("messageComposer.codeLanguage")}
                  value={codeLanguage}
                  onChange={(event) => onCodeLanguageChange(event.target.value)}
                  className="min-h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  <option value="javascript">JavaScript</option>
                  <option value="typescript">TypeScript</option>
                  <option value="python">Python</option>
                  <option value="html">HTML</option>
                  <option value="css">CSS</option>
                  <option value="sql">SQL</option>
                  <option value="java">Java</option>
                  <option value="cpp">C++</option>
                  <option value="go">Go</option>
                  <option value="rust">Rust</option>
                </select>
                <input
                  type="text"
                  value={codeFilename}
                  onChange={(event) => onCodeFilenameChange(event.target.value)}
                  maxLength={80}
                  placeholder={t("messageComposer.fileOptionalEGAppTs")}
                  className="min-h-8 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={onCloseCodeComposer}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {t("common.close")}
                </button>
              </div>
              <textarea
                rows={4}
                maxLength={MAX_CODE_MESSAGE_LENGTH}
                value={codeContent}
                onChange={(event) => onCodeContentChange(event.target.value)}
                placeholder={t("messageComposer.pasteOrWriteYourCodeSnippet")}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {codeContent.length}/{MAX_CODE_MESSAGE_LENGTH}
                </span>
                <button
                  type="submit"
                  disabled={!isOnline || sendingMessage || !codeContent.trim()}
                  className="inline-flex min-h-8 items-center justify-center rounded-full bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-primary-fg)] disabled:opacity-60"
                >
                  {sendingMessage ? t("chat.outbox.sending") : t("messageComposer.sendCode")}
                </button>
              </div>
            </form>
          ) : null}

          {projectPickerOpen ? (
            <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/75 p-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {t("messageComposer.shareASandboxMiniProject")}
                </p>
                <button
                  type="button"
                  onClick={onCloseProjectPicker}
                  className="text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {t("common.close")}
                </button>
              </div>
              {loadingMyProjects ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("callPlus.code.loading")}
                </p>
              ) : myProjects.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("messageComposer.youHaveNoSavedMiniProjects")}
                </p>
              ) : (
                <ul className="max-h-44 space-y-1.5 overflow-y-auto">
                  {myProjects.map((proj) => (
                    <li key={proj.id}>
                      <button
                        type="button"
                        disabled={sendingMessage || !isOnline}
                        onClick={() => onShareProject(proj)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-left text-xs transition-colors hover:border-[var(--accent-primary)] disabled:opacity-60"
                      >
                        <span className="min-w-0 truncate font-semibold text-[var(--text-primary)]">
                          {proj.title}
                        </span>
                        <span className="shrink-0 rounded bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-primary-hover)]">
                          {SANDBOX_LANGUAGE_LABELS[proj.primary_language] ??
                            proj.primary_language}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {voiceRecorderOpen ? (
            <VoiceNoteRecorder
              disabled={!isOnline}
              sending={uploadingAudio}
              onCancel={onCancelVoiceRecorder}
              onSend={onSendVoiceRecording}
            />
          ) : null}

          {replyTarget ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--accent-primary)] bg-accent-soft px-3 py-1.5 text-xs">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-[var(--accent-primary-hover)]">
                  {t("messageComposer.replyingTo")}{" "}
                  {replyTarget.sender?.full_name ?? t("discussion.anonymous")}
                </p>
                <p className="truncate text-[var(--text-secondary)]">
                  {replyTarget.message.content}
                </p>
              </div>
              <button
                type="button"
                onClick={onCancelReply}
                aria-label={t("messageComposer.cancelReply")}
                className="shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {t("common.cancel")}
              </button>
            </div>
          ) : null}

          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(event) =>
              onImageFileSelected(event.target.files?.[0] ?? null)
            }
          />
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,.pdf,.zip,.json,.csv,text/plain,text/markdown,application/pdf,application/zip,application/json,text/csv"
            className="hidden"
            onChange={(event) =>
              onAttachmentFileSelected(event.target.files?.[0] ?? null)
            }
          />

          <div className="relative">
            {attachmentMenuOpen ? (
              <div
                ref={attachmentMenuRef}
                id="codit-composer-attachments-menu"
                role="menu"
                aria-label={t("messageComposer.attachmentOptions")}
                onKeyDown={handleAttachmentMenuKeyDown}
                className="absolute bottom-full left-0 z-30 mb-2 w-60 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAttachmentMenuOpen(false);
                    onToggleEmojiTray();
                  }}
                  className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                    showEmojiTray
                      ? "bg-accent-soft text-[var(--accent-primary-hover)]"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                  }`}
                >
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0 text-[var(--text-secondary)]"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                    <line x1="9" x2="9.01" y1="9" y2="9" />
                    <line x1="15" x2="15.01" y1="9" y2="9" />
                  </svg>
                  <span>{t("messageComposer.quickEmojis")}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAttachmentMenuOpen(false);
                    onToggleCodeComposer();
                  }}
                  className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                    codeComposerOpen
                      ? "bg-accent-soft text-[var(--accent-primary-hover)]"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                  }`}
                >
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0 text-[var(--text-secondary)]"
                  >
                    <path d="m18 16 4-4-4-4" />
                    <path d="m6 8-4 4 4 4" />
                    <path d="m14.5 4-5 16" />
                  </svg>
                  <span>{t("messageComposer.codeBlock")}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={!isOnline || uploadingImage}
                  onClick={() => {
                    imageInputRef.current?.click();
                    setAttachmentMenuOpen(false);
                  }}
                  className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  {uploadingImage ? (
                    <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)]" />
                  ) : (
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="shrink-0 text-[var(--text-secondary)]"
                    >
                      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
                      <circle cx="9" cy="9" r="2" />
                      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                    </svg>
                  )}
                  <span>
                    {uploadingImage ? t("messageComposer.sendingImage") : t("chat.saved.type.image")}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={!isOnline || uploadingFile}
                  onClick={() => {
                    fileInputRef.current?.click();
                    setAttachmentMenuOpen(false);
                  }}
                  className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  {uploadingFile ? (
                    <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)]" />
                  ) : (
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="shrink-0 text-[var(--text-secondary)]"
                    >
                      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                    </svg>
                  )}
                  <span>
                    {uploadingFile ? t("messageComposer.sendingFile") : t("chat.saved.type.file")}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAttachmentMenuOpen(false);
                    onOpenProjectPicker();
                  }}
                  className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                    projectPickerOpen
                      ? "bg-accent-soft text-[var(--accent-primary-hover)]"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                  }`}
                >
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0 text-[var(--text-secondary)]"
                  >
                    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                    <path d="m3.3 7 8.7 5 8.7-5" />
                    <path d="M12 22V12" />
                  </svg>
                  <span>{t("messageComposer.shareProject")}</span>
                </button>
              </div>
            ) : null}

            {slashPanel ? (
              <SlashCommandPanel
                kind={slashPanel}
                userId={selectedSummary.currentMember.user_id}
                conversationId={selectedSummary.conversation.id}
                peerId={selectedSummary.directPeer?.id ?? null}
                onClose={() => {
                  setSlashPanel(null);
                  composerRef.current?.focus();
                }}
                onSent={() => onSlashMessageSent?.()}
              />
            ) : null}

            {slashOpen ? (
              <ul
                id="codit-slash-list"
                role="listbox"
                aria-label={t("chatPlus.slash.listLabel")}
                className="mb-1.5 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg"
              >
                {slashCandidates.map((item, index) => (
                  <li key={item.id} role="option" aria-selected={index === activeSlashIndex}>
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => pickSlash(item.id)}
                      className={`flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left text-xs sm:min-h-9 ${
                        index === activeSlashIndex
                          ? "bg-accent-soft text-[var(--accent-primary-hover)]"
                          : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                      }`}
                    >
                      <span className="font-mono font-medium">/{item.name}</span>
                      <span className="truncate text-[var(--text-secondary)]">
                        {t(`chatPlus.slash.${item.id}.desc` as "chatPlus.slash.code.desc")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {mentionOpen ? (
              <ul
                id="codit-mention-list"
                role="listbox"
                aria-label={t("messageComposer.mention")}
                className="mb-1.5 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg"
              >
                {mentionCandidates.map((item, index) => (
                  <li
                    key={item.profile.id}
                    role="option"
                    aria-selected={index === activeMentionIndex}
                  >
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => pickMention(item.profile.username)}
                      className={`flex min-h-9 w-full items-center gap-2 px-3 py-1.5 text-left text-xs ${
                        index === activeMentionIndex
                          ? "bg-accent-soft text-[var(--accent-primary-hover)]"
                          : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                      }`}
                    >
                      <span className="font-medium">
                        @{item.profile.username}
                      </span>
                      <span className="truncate text-[var(--text-secondary)]">
                        {item.profile.full_name}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            <form
              onSubmit={onSendMessage}
              className="codit-snowcap relative flex items-end gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 px-2 py-1.5 focus-within:border-[var(--accent-primary)]"
            >
              <button
                ref={attachmentTriggerRef}
                type="button"
                onClick={() => setAttachmentMenuOpen((prev) => !prev)}
                aria-label={t("messageComposer.openAttachmentMenu")}
                aria-haspopup="menu"
                aria-expanded={attachmentMenuOpen}
                aria-controls="codit-composer-attachments-menu"
                title={t("messageComposer.attachCodeImageFileOrProject")}
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
                  attachmentMenuOpen
                    ? "bg-accent-soft text-[var(--accent-primary-hover)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                }`}
              >
                {isUploadingAttachment ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)]" />
                ) : (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className={`transition-transform duration-150 ${
                      attachmentMenuOpen ? "rotate-45" : ""
                    }`}
                  >
                    <path d="M12 5v14" />
                    <path d="M5 12h14" />
                  </svg>
                )}
              </button>

              <label htmlFor="codit-message-composer" className="sr-only">
                {t("messageComposer.writeAMessage")}
              </label>
              <textarea
                ref={composerRef}
                id="codit-message-composer"
                rows={1}
                maxLength={MAX_MESSAGE_LENGTH}
                value={messageInput}
                onChange={(event) => {
                  onMessageInputChange(event.target.value);
                  updateMentionFromTextarea(event.target);
                  setSlash(findSlashQuery(event.target.value, event.target.selectionStart ?? 0));
                }}
                onClick={(event) =>
                  updateMentionFromTextarea(event.currentTarget)
                }
                onPaste={onComposerPaste}
                onKeyDown={(event) => {
                  if (slashOpen) {
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      const step = event.key === "ArrowDown" ? 1 : -1;
                      setSlashIndex(
                        (activeSlashIndex + step + slashCandidates.length) % slashCandidates.length,
                      );
                      return;
                    }
                    if (event.key === "Enter" || event.key === "Tab") {
                      event.preventDefault();
                      const chosen = slashCandidates[activeSlashIndex];
                      if (chosen) pickSlash(chosen.id);
                      return;
                    }
                    if (event.key === "Escape") {
                      event.preventDefault();
                      setSlash(null);
                      return;
                    }
                  }
                  if (mentionOpen) {
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      const step = event.key === "ArrowDown" ? 1 : -1;
                      setMentionIndex(
                        (activeMentionIndex + step + mentionCandidates.length) %
                          mentionCandidates.length,
                      );
                      return;
                    }
                    if (event.key === "Enter" || event.key === "Tab") {
                      event.preventDefault();
                      const chosen = mentionCandidates[activeMentionIndex];
                      if (chosen) pickMention(chosen.profile.username);
                      return;
                    }
                    if (event.key === "Escape") {
                      event.preventDefault();
                      setMention(null);
                      return;
                    }
                  }
                  onComposerKeyDown(event);
                }}
                aria-autocomplete="list"
                aria-controls={
                  slashOpen ? "codit-slash-list" : mentionOpen ? "codit-mention-list" : undefined
                }
                enterKeyHint="send"
                placeholder={
                  isOnline
                    ? t("chat.composer.placeholder")
                    : t("chat.composer.offlinePlaceholder")
                }
                className="max-h-28 min-h-10 min-w-0 flex-1 resize-none bg-transparent py-2 text-base text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none sm:text-sm"
              />

              {messageInput.trim() ? (
                <button
                  type="submit"
                  disabled={sendingMessage}
                  // Mantém o foco no textarea: o teclado do celular não fecha.
                  onMouseDown={(event) => event.preventDefault()}
                  onTouchEnd={(event) => {
                    // No toque, o clique sintético move o foco para o botão e
                    // fecha o teclado: cancela e envia o formulário direto.
                    if (event.cancelable) event.preventDefault();
                    const touch = event.changedTouches[0];
                    const rect = event.currentTarget.getBoundingClientRect();
                    const inside =
                      !touch ||
                      (touch.clientX >= rect.left &&
                        touch.clientX <= rect.right &&
                        touch.clientY >= rect.top &&
                        touch.clientY <= rect.bottom);
                    if (inside && !sendingMessage) {
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                  className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] px-4 text-xs font-bold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  {sendingMessage ? "..." : t("messageComposer.send")}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!isOnline || sendingMessage || uploadingAudio}
                  onClick={onToggleVoiceRecorder}
                  title={t("messageComposer.recordVoiceMessage")}
                  aria-label={
                    voiceRecorderOpen
                      ? t("messageComposer.closeVoiceRecorder")
                      : t("messageComposer.recordVoiceMessage")
                  }
                  aria-pressed={voiceRecorderOpen}
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-55 ${
                    voiceRecorderOpen
                      ? "bg-accent-soft text-[var(--accent-primary-hover)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" x2="12" y1="19" y2="22" />
                  </svg>
                </button>
              )}
            </form>
          </div>
        </div>
      )}
    </footer>
  );
}
