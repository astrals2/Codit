import { type CoditSupabaseClient } from "@/lib/supabase/client";
import type {
  ChatConversationMemberRow,
  ChatConversationRow,
  ChatMessageReactionRow,
  ChatMessageRow,
  FriendshipRow,
  PublicProfileRow,
} from "@/lib/supabase/database.types";
import {
  extractSupabaseErrorMeta,
  isMissingDatabaseSchemaError,
  isTablePrivilegeError,
  mapSupabaseDatabaseError,
} from "@/lib/supabase/errors";
import { uuidSchema } from "@/modules/social/social-schemas";

export interface ChatMemberProfile {
  member: ChatConversationMemberRow;
  profile: PublicProfileRow;
}

export interface ConversationSummary {
  conversation: ChatConversationRow;
  members: ChatMemberProfile[];
  activeMemberCount: number;
  currentMember: ChatConversationMemberRow;
  directPeer: PublicProfileRow | null;
  isDirectFriendActive: boolean;
  canSendMessages: boolean;
  unreadCount: number;
  displayTitle: string;
}

export interface ChatMessageReplyPreview {
  id: string;
  senderId: string | null;
  senderName: string | null;
  content: string;
  messageType: ChatMessageRow["message_type"];
  isDeleted: boolean;
}

export interface ChatMessageItem {
  message: ChatMessageRow;
  sender: PublicProfileRow | null;
  reactions?: ChatMessageReactionRow[] | undefined;
  replyTo?: ChatMessageReplyPreview | null | undefined;
}

export interface ListConversationMessagesOptions {
  limit?: number;
  before?: {
    createdAt: string;
    id?: string;
  };
}

export interface MessagingServiceErrorDetails {
  isMigrationMissing?: boolean | undefined;
  isPermissionGrantMissing?: boolean | undefined;
  code?: string | undefined;
  status?: number | null | undefined;
}

export class MessagingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MessagingValidationError";
  }
}

export class MessagingServiceError extends Error {
  readonly isMigrationMissing: boolean;
  readonly isPermissionGrantMissing: boolean;
  readonly code?: string | undefined;
  readonly status?: number | null | undefined;

  constructor(message: string, details: MessagingServiceErrorDetails = {}) {
    super(message);
    this.name = "MessagingServiceError";
    this.isMigrationMissing = Boolean(details.isMigrationMissing);
    this.isPermissionGrantMissing = Boolean(details.isPermissionGrantMissing);
    this.code = details.code;
    this.status = details.status ?? null;
  }
}

export function toMessagingServiceError(
  error: unknown,
  context?: { status?: number | null; table?: string; operation?: string },
): MessagingServiceError {
  const meta = extractSupabaseErrorMeta(error, context);
  // Leituras em segundo plano e envio de texto já têm o erro (ou a fila) na tela.
  const isShownInline =
    /^(list|search|fetch|markConversationRead|sendConversationMessage)/.test(
      context?.operation ?? "",
    );
  return new MessagingServiceError(
    mapSupabaseDatabaseError(error, {
      status: meta.status,
      table: context?.table,
      operation: context?.operation,
      silent: isShownInline,
    }),
    {
      isMigrationMissing: isMissingDatabaseSchemaError(error),
      isPermissionGrantMissing: isTablePrivilegeError(error),
      code: meta.code || undefined,
      status: meta.status,
    },
  );
}

export function assertValidUuid(
  value: string,
  fieldLabel = "Identificador",
): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new MessagingValidationError(`${fieldLabel} inválido.`);
  }
  return parsed.data;
}

export function collectAcceptedFriendIds(
  viewerId: string,
  friendships: ReadonlyArray<
    Pick<FriendshipRow, "requester_id" | "addressee_id" | "status">
  >,
): Set<string> {
  const result = new Set<string>();
  for (const row of friendships) {
    if (row.status !== "accepted") {
      continue;
    }
    if (row.requester_id === viewerId) {
      result.add(row.addressee_id);
    } else if (row.addressee_id === viewerId) {
      result.add(row.requester_id);
    }
  }
  return result;
}

export async function fetchAcceptedFriendIds(
  userId: string,
  client: CoditSupabaseClient,
): Promise<Set<string>> {
  const { data, error, status } = await client
    .from("friendships")
    .select("requester_id, addressee_id, status")
    .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
    .eq("status", "accepted");

  if (error) {
    throw toMessagingServiceError(error, {
      status,
      table: "friendships",
      operation: "fetchAcceptedFriendIds",
    });
  }

  return collectAcceptedFriendIds(userId, data ?? []);
}

/**
 * Reenvio de uma mensagem com `id` escolhido no aparelho: a tentativa anterior
 * chegou ao servidor e só a resposta se perdeu. Devolve a que já está lá.
 */
export async function findAlreadySentMessage(
  insertError: { code?: string } | null,
  messageId: string | undefined,
  senderId: string,
  client: CoditSupabaseClient,
): Promise<ChatMessageRow | null> {
  if (!messageId || insertError?.code !== "23505") {
    return null;
  }
  const { data } = await client
    .from("chat_messages")
    .select("*")
    .eq("id", messageId)
    .eq("sender_id", senderId)
    .maybeSingle();
  return data;
}
