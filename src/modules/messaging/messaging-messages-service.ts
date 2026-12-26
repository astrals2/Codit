import {
  requireSupabaseClient,
  type CoditSupabaseClient,
} from "@/lib/supabase/client";
import type {
  ChatMessageReactionRow,
  ChatMessageRow,
  ChatReactionEmoji,
  PublicProfileRow,
} from "@/lib/supabase/database.types";
import { assertAuthenticatedUserMatches } from "@/lib/supabase/session-guard";
import {
  chatReactionEmojiSchema,
  editChatMessageSchema,
  searchConversationQuerySchema,
  sendChatMessageSchema,
} from "@/modules/messaging/messaging-schemas";
import {
  type ChatMessageReplyPreview,
  type ChatMessageItem,
  type ListConversationMessagesOptions,
  MessagingValidationError,
  MessagingServiceError,
  toMessagingServiceError,
  assertValidUuid,
  fetchAcceptedFriendIds,
  findAlreadySentMessage,
} from "@/modules/messaging/messaging-service-core";
import { uuidSchema } from "@/modules/social/social-schemas";

const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/;

export async function listConversationMessages(
  userId: string,
  conversationId: string,
  options?: ListConversationMessagesOptions,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<ChatMessageItem[]> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validConversationId = assertValidUuid(
    conversationId,
    "Identificador da conversa",
  );
  const limit = Math.min(Math.max(options?.limit ?? 80, 1), 200);

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  let query = client
    .from("chat_messages")
    .select("*")
    .eq("conversation_id", validConversationId)
    .is("deleted_at", null);

  if (options?.before?.createdAt) {
    const beforeCreatedAt = options.before.createdAt;
    // O cursor entra num filtro `or(...)` do PostgREST: só aceita timestamp ISO,
    // para que vírgulas/parênteses não injetem condições extras.
    if (!ISO_TIMESTAMP_PATTERN.test(beforeCreatedAt)) {
      throw new MessagingValidationError("Cursor de mensagem inválido.");
    }
    const beforeId = options.before.id
      ? assertValidUuid(options.before.id, "Cursor de mensagem")
      : null;
    if (beforeId) {
      query = query.or(
        `created_at.lt.${beforeCreatedAt},and(created_at.eq.${beforeCreatedAt},id.lt.${beforeId})`,
      );
    } else {
      query = query.lt("created_at", beforeCreatedAt);
    }
  }

  const { data, error, status } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);

  if (error) {
    throw toMessagingServiceError(error, {
      status,
      table: "chat_messages",
      operation: "listConversationMessages",
    });
  }

  const rows = [...(data ?? [])].reverse();
  if (rows.length === 0) {
    return [];
  }

  const rowById = new Map<string, ChatMessageRow>(
    rows.map((item) => [item.id, item]),
  );

  // B1: busca mensagens respondidas que não estão nesta página (antigas ou removidas)
  const replyIds = Array.from(
    new Set(
      rows
        .map((item) => item.reply_to_message_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const missingReplyIds = replyIds.filter((id) => !rowById.has(id));
  const extraReplyRows = new Map<
    string,
    Pick<
      ChatMessageRow,
      "id" | "sender_id" | "content" | "message_type" | "deleted_at"
    >
  >();

  if (missingReplyIds.length > 0) {
    try {
      const { data: replyData, error: replyError } = await client
        .from("chat_messages")
        .select("id, sender_id, content, message_type, deleted_at")
        .eq("conversation_id", validConversationId)
        .in("id", missingReplyIds);

      if (!replyError && replyData) {
        for (const r of replyData) {
          extraReplyRows.set(r.id, r);
        }
      }
    } catch {
      // Fallback silencioso caso o cliente mockado não implemente busca secundária.
    }
  }

  const senderIds = Array.from(
    new Set([
      ...rows.map((item) => item.sender_id),
      ...Array.from(extraReplyRows.values()).map((item) => item.sender_id),
    ]),
  );
  const {
    data: sendersData,
    error: sendersError,
    status: sendersStatus,
  } = await client.from("public_profiles").select("*").in("id", senderIds);

  if (sendersError) {
    throw toMessagingServiceError(sendersError, {
      status: sendersStatus,
      table: "public_profiles",
      operation: "listConversationMessages.senders",
    });
  }

  const senderMap = new Map<string, PublicProfileRow>(
    (sendersData ?? []).map((item) => [item.id, item]),
  );

  const messageIds = rows.map((item) => item.id);
  const reactionsByMessage = new Map<string, ChatMessageReactionRow[]>();
  try {
    const { data: reactionsData, error: reactionsError } = await client
      .from("chat_message_reactions")
      .select("*")
      .in("message_id", messageIds);

    if (!reactionsError && reactionsData) {
      for (const reaction of reactionsData) {
        const list = reactionsByMessage.get(reaction.message_id) ?? [];
        list.push(reaction);
        reactionsByMessage.set(reaction.message_id, list);
      }
    }
  } catch {
    // Tabela de reações opcional antes da migração Fase 3.
  }

  return rows.map((message) => {
    let replyTo: ChatMessageReplyPreview | null = null;
    if (message.reply_to_message_id) {
      const target =
        rowById.get(message.reply_to_message_id) ??
        extraReplyRows.get(message.reply_to_message_id) ??
        null;
      if (!target || target.deleted_at !== null) {
        replyTo = {
          id: message.reply_to_message_id,
          senderId: target?.sender_id ?? null,
          senderName: target
            ? (senderMap.get(target.sender_id)?.full_name ?? null)
            : null,
          content: "[Mensagem removida]",
          messageType: "text",
          isDeleted: true,
        };
      } else {
        replyTo = {
          id: target.id,
          senderId: target.sender_id,
          senderName: senderMap.get(target.sender_id)?.full_name ?? null,
          content: target.content,
          messageType: target.message_type,
          isDeleted: false,
        };
      }
    }

    return {
      message,
      sender: senderMap.get(message.sender_id) ?? null,
      reactions: reactionsByMessage.get(message.id) ?? [],
      ...(replyTo ? { replyTo } : {}),
    };
  });
}

export async function sendConversationMessage(
  userId: string,
  conversationId: string,
  rawContent: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
  options?: {
    replyToMessageId?: string | null;
    /** `id` escolhido no aparelho: repetir o envio não duplica a mensagem. */
    messageId?: string;
  },
): Promise<ChatMessageItem> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validConversationId = assertValidUuid(
    conversationId,
    "Identificador da conversa",
  );

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  const parsed = sendChatMessageSchema.safeParse({
    content: rawContent,
    replyToMessageId: options?.replyToMessageId ?? undefined,
  });
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new MessagingValidationError(
      firstIssue?.message ?? "Escreva uma mensagem válida antes de enviar.",
    );
  }

  // As checagens abaixo repetem a RLS (can_send_chat_message) só para dar uma
  // mensagem clara. Validadas uma vez, ficam em cache por alguns minutos: as
  // mensagens seguintes da conversa vão direto ao insert, e a RLS segue barrando.
  const checkKey = `${validUserId}:${validConversationId}`;
  const usedCachedCheck = hasFreshSendCheck(client, checkKey);
  if (!usedCachedCheck) {
    await assertCanSendToConversation(validUserId, validConversationId, client);
    rememberSendCheck(client, checkKey);
  }

  // Perfil do remetente vem junto com o insert, sem somar uma ida ao servidor.
  const senderProfilePromise = fetchSenderProfile(validUserId, client);

  const messageId = uuidSchema.safeParse(options?.messageId).data;
  const { data, error, status } = await client
    .from("chat_messages")
    .insert({
      ...(messageId ? { id: messageId } : {}),
      conversation_id: validConversationId,
      sender_id: validUserId,
      message_type: "text",
      content: parsed.data.content,
      ...(parsed.data.replyToMessageId
        ? { reply_to_message_id: parsed.data.replyToMessageId }
        : {}),
    })
    .select("*")
    .single();

  const message =
    data ??
    (await findAlreadySentMessage(error, messageId, validUserId, client));
  if (!message) {
    forgetSendCheck(client, checkKey);
    // Com a checagem vinda do cache, a recusa pode ser saída do grupo ou fim
    // da amizade: refaz as checagens para explicar o motivo.
    if (usedCachedCheck) {
      try {
        await assertCanSendToConversation(
          validUserId,
          validConversationId,
          client,
        );
      } catch (checkError) {
        if (checkError instanceof MessagingValidationError) {
          throw checkError;
        }
      }
    }
    throw toMessagingServiceError(
      error ?? new Error("Falha ao enviar mensagem."),
      {
        status,
        table: "chat_messages",
        operation: "sendConversationMessage.insert",
      },
    );
  }

  return {
    message,
    sender: await senderProfilePromise,
  };
}

const SEND_CHECK_TTL_MS = 5 * 60_000;
const sendCheckCache = new WeakMap<object, Map<string, number>>();

function hasFreshSendCheck(client: CoditSupabaseClient, key: string): boolean {
  const checkedAt = sendCheckCache.get(client)?.get(key);
  return checkedAt !== undefined && Date.now() - checkedAt < SEND_CHECK_TTL_MS;
}

function rememberSendCheck(client: CoditSupabaseClient, key: string): void {
  let entries = sendCheckCache.get(client);
  if (!entries) {
    entries = new Map();
    sendCheckCache.set(client, entries);
  }
  entries.set(key, Date.now());
}

function forgetSendCheck(client: CoditSupabaseClient, key: string): void {
  sendCheckCache.get(client)?.delete(key);
}

async function fetchSenderProfile(
  userId: string,
  client: CoditSupabaseClient,
): Promise<PublicProfileRow | null> {
  try {
    const { data } = await client
      .from("public_profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    return data ?? null;
  } catch {
    return null;
  }
}

async function assertCanSendToConversation(
  validUserId: string,
  validConversationId: string,
  client: CoditSupabaseClient,
): Promise<void> {
  // A lista de amigos só importa em conversa direta, mas já sai junto com as
  // outras leituras para não somar mais uma ida ao servidor antes do insert.
  const acceptedFriendsPromise = fetchAcceptedFriendIds(validUserId, client);
  acceptedFriendsPromise.catch(() => undefined);

  const [conversationResult, membersResult] = await Promise.all([
    client
      .from("chat_conversations")
      .select("id, kind")
      .eq("id", validConversationId)
      .maybeSingle(),
    client
      .from("chat_conversation_members")
      .select("user_id")
      .eq("conversation_id", validConversationId)
      .is("left_at", null),
  ]);

  if (conversationResult.error) {
    throw toMessagingServiceError(conversationResult.error, {
      status: conversationResult.status,
      table: "chat_conversations",
      operation: "sendConversationMessage.conversation",
    });
  }

  if (membersResult.error) {
    throw toMessagingServiceError(membersResult.error, {
      status: membersResult.status,
      table: "chat_conversation_members",
      operation: "sendConversationMessage.members",
    });
  }

  const conversation = conversationResult.data;
  const activeMembers = membersResult.data ?? [];

  if (!conversation) {
    throw new MessagingValidationError("Conversa não encontrada.");
  }

  if (!activeMembers.some((item) => item.user_id === validUserId)) {
    throw new MessagingValidationError(
      "Você não participa mais desta conversa.",
    );
  }

  if (conversation.kind === "direct") {
    const otherMember = activeMembers.find(
      (item) => item.user_id !== validUserId,
    );
    if (!otherMember) {
      throw new MessagingValidationError(
        "Destinatário da conversa não encontrado.",
      );
    }

    const acceptedFriends = await acceptedFriendsPromise;
    if (!acceptedFriends.has(otherMember.user_id)) {
      throw new MessagingValidationError(
        "Apenas amigos aceitos podem enviar mensagens entre si no Codit.",
      );
    }
  }
}

export async function softDeleteConversationMessage(
  userId: string,
  messageId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<boolean> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validMessageId = assertValidUuid(
    messageId,
    "Identificador da mensagem",
  );

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  // Captura o storage_path antes do soft-delete, pois o trigger zera metadata_json.
  let storagePathToRemove: string | null = null;
  try {
    const { data: existingRow } = await client
      .from("chat_messages")
      .select("message_type, metadata_json")
      .eq("id", validMessageId)
      .eq("sender_id", validUserId)
      .is("deleted_at", null)
      .maybeSingle();

    const rawPath = existingRow?.metadata_json?.storage_path;
    if (
      existingRow &&
      (existingRow.message_type === "audio" ||
        existingRow.message_type === "image" ||
        existingRow.message_type === "file") &&
      typeof rawPath === "string" &&
      rawPath.trim().length > 0
    ) {
      storagePathToRemove = rawPath.trim();
    }
  } catch {
    storagePathToRemove = null;
  }

  const { data, error, status } = await client
    .from("chat_messages")
    .update({
      deleted_at: new Date().toISOString(),
    })
    .eq("id", validMessageId)
    .eq("sender_id", validUserId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) {
    throw toMessagingServiceError(error, {
      status,
      table: "chat_messages",
      operation: "softDeleteConversationMessage",
    });
  }

  if (data !== null && storagePathToRemove) {
    try {
      await client.storage
        .from("chat-attachments")
        .remove([storagePathToRemove]);
    } catch {
      // Remoção de arquivo no Storage é best-effort após a redação da mensagem.
    }
  }

  return data !== null;
}

export async function editConversationMessage(
  userId: string,
  messageId: string,
  rawContent: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<ChatMessageRow> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validMessageId = assertValidUuid(
    messageId,
    "Identificador da mensagem",
  );

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  const parsed = editChatMessageSchema.safeParse({ content: rawContent });
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new MessagingValidationError(
      firstIssue?.message ?? "Escreva um conteúdo válido para editar.",
    );
  }

  const { data, error, status } = await client.rpc("edit_chat_message", {
    p_message_id: validMessageId,
    p_content: parsed.data.content,
  });

  if (error || !data) {
    throw toMessagingServiceError(
      error ?? new Error("Não foi possível editar a mensagem."),
      {
        status,
        table: "chat_messages",
        operation: "editConversationMessage.rpc",
      },
    );
  }

  return data;
}

export async function toggleMessageReaction(
  userId: string,
  messageId: string,
  emoji: ChatReactionEmoji,
  currentlyReacted: boolean,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<boolean> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validMessageId = assertValidUuid(
    messageId,
    "Identificador da mensagem",
  );

  const parsedEmoji = chatReactionEmojiSchema.safeParse(emoji);
  if (!parsedEmoji.success) {
    throw new MessagingValidationError("Reação não suportada.");
  }

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  if (currentlyReacted) {
    const { error, status } = await client
      .from("chat_message_reactions")
      .delete()
      .eq("message_id", validMessageId)
      .eq("user_id", validUserId)
      .eq("emoji", parsedEmoji.data);

    if (error) {
      throw toMessagingServiceError(error, {
        status,
        table: "chat_message_reactions",
        operation: "toggleMessageReaction.delete",
      });
    }
    return false;
  }

  const { error, status } = await client.from("chat_message_reactions").insert({
    message_id: validMessageId,
    user_id: validUserId,
    emoji: parsedEmoji.data,
  });

  if (error) {
    throw toMessagingServiceError(error, {
      status,
      table: "chat_message_reactions",
      operation: "toggleMessageReaction.insert",
    });
  }

  return true;
}

export async function searchConversationMessages(
  userId: string,
  conversationId: string,
  rawQuery: string,
  limit = 30,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<ChatMessageItem[]> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validConversationId = assertValidUuid(
    conversationId,
    "Identificador da conversa",
  );

  const parsedQuery = searchConversationQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    return [];
  }

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  const { data, error, status } = await client.rpc(
    "search_conversation_messages",
    {
      p_conversation_id: validConversationId,
      p_query: parsedQuery.data,
      p_limit: Math.min(Math.max(limit, 1), 100),
    },
  );

  if (error) {
    throw toMessagingServiceError(error, {
      status,
      table: "chat_messages",
      operation: "searchConversationMessages",
    });
  }

  const rows = data ?? [];
  if (rows.length === 0) {
    return [];
  }

  const senderIds = Array.from(new Set(rows.map((item) => item.sender_id)));
  const { data: sendersData } = await client
    .from("public_profiles")
    .select("*")
    .in("id", senderIds);

  const senderMap = new Map<string, PublicProfileRow>(
    (sendersData ?? []).map((item) => [item.id, item]),
  );

  return rows.map((message) => ({
    message,
    sender: senderMap.get(message.sender_id) ?? null,
    reactions: [],
  }));
}
