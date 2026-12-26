import {
  requireSupabaseClient,
  type CoditSupabaseClient,
} from "@/lib/supabase/client";
import type {
  ChatMessageMetadataJson,
  SandboxProjectRow,
} from "@/lib/supabase/database.types";
import { assertAuthenticatedUserMatches } from "@/lib/supabase/session-guard";
import {
  formatAudioDuration,
  sanitizeAudioWaveform,
  lessonHelpMetadataSchema,
  parseLessonHelpMetadata,
  sendCodeMessageSchema,
  type LessonHelpMetadata,
  validateChatAttachmentFile,
  validateChatAudioFile,
  validateChatImageFile,
} from "@/modules/messaging/messaging-schemas";
import {
  type ChatMessageItem,
  MessagingValidationError,
  MessagingServiceError,
  toMessagingServiceError,
  assertValidUuid,
  fetchAcceptedFriendIds,
  findAlreadySentMessage,
} from "@/modules/messaging/messaging-service-core";
import { uuidSchema } from "@/modules/social/social-schemas";

export async function assertCanSendInConversation(
  validUserId: string,
  validConversationId: string,
  client: CoditSupabaseClient,
): Promise<void> {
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
      operation: "assertCanSendInConversation.conversation",
    });
  }

  if (membersResult.error) {
    throw toMessagingServiceError(membersResult.error, {
      status: membersResult.status,
      table: "chat_conversation_members",
      operation: "assertCanSendInConversation.members",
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

    const acceptedFriends = await fetchAcceptedFriendIds(validUserId, client);
    if (!acceptedFriends.has(otherMember.user_id)) {
      throw new MessagingValidationError(
        "Apenas amigos aceitos podem enviar mensagens entre si no Codit.",
      );
    }
  }
}

export async function sendCodeConversationMessage(
  userId: string,
  conversationId: string,
  input: {
    code: string;
    language?: string;
    filename?: string;
    /** Pedido de ajuda da lição: validado por `lessonHelpMetadataSchema`. */
    lessonHelp?: LessonHelpMetadata;
  },
  client: CoditSupabaseClient = requireSupabaseClient(),
  options?: { replyToMessageId?: string | null; messageId?: string },
): Promise<ChatMessageItem> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validConversationId = assertValidUuid(
    conversationId,
    "Identificador da conversa",
  );
  const validReplyToId = options?.replyToMessageId
    ? assertValidUuid(options.replyToMessageId, "Mensagem respondida")
    : null;

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  const parsed = sendCodeMessageSchema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new MessagingValidationError(
      firstIssue?.message ?? "Informe um trecho de código válido.",
    );
  }

  let lessonHelp: LessonHelpMetadata | null = null;
  if (input.lessonHelp) {
    const helpParsed = lessonHelpMetadataSchema.safeParse(input.lessonHelp);
    if (!helpParsed.success) {
      throw new MessagingValidationError("Pedido de ajuda inválido.");
    }
    lessonHelp = helpParsed.data;
  }

  await assertCanSendInConversation(validUserId, validConversationId, client);

  const metadata: ChatMessageMetadataJson = {
    language: parsed.data.language,
    ...(parsed.data.filename ? { filename: parsed.data.filename } : {}),
    ...(lessonHelp ?? {}),
  };

  const messageId = uuidSchema.safeParse(options?.messageId).data;
  const { data, error, status } = await client
    .from("chat_messages")
    .insert({
      ...(messageId ? { id: messageId } : {}),
      conversation_id: validConversationId,
      sender_id: validUserId,
      message_type: "code",
      content: parsed.data.code,
      metadata_json: metadata,
      ...(validReplyToId ? { reply_to_message_id: validReplyToId } : {}),
    })
    .select("*")
    .single();

  const message =
    data ?? (await findAlreadySentMessage(error, messageId, validUserId, client));
  if (!message) {
    throw toMessagingServiceError(
      error ?? new Error("Falha ao enviar bloco de código."),
      {
        status,
        table: "chat_messages",
        operation: "sendCodeConversationMessage.insert",
      },
    );
  }

  const { data: senderData } = await client
    .from("public_profiles")
    .select("*")
    .eq("id", validUserId)
    .maybeSingle();

  return {
    message,
    sender: senderData ?? null,
    reactions: [],
  };
}

export async function sendImageConversationMessage(
  userId: string,
  conversationId: string,
  file: File,
  caption?: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
  options?: { replyToMessageId?: string | null },
): Promise<ChatMessageItem> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validConversationId = assertValidUuid(
    conversationId,
    "Identificador da conversa",
  );
  const validReplyToId = options?.replyToMessageId
    ? assertValidUuid(options.replyToMessageId, "Mensagem respondida")
    : null;

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  const validation = validateChatImageFile(file);
  if (!validation.ok) {
    throw new MessagingValidationError(validation.message);
  }

  await assertCanSendInConversation(validUserId, validConversationId, client);

  const randomId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const storagePath = `${validConversationId}/${validUserId}/${randomId}.${validation.extension}`;

  const { error: uploadError } = await client.storage
    .from("chat-attachments")
    .upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadError) {
    throw toMessagingServiceError(uploadError, {
      table: "chat-attachments",
      operation: "sendImageConversationMessage.upload",
    });
  }

  const cleanCaption = caption?.trim() || file.name || "Imagem anexada";
  const metadata: ChatMessageMetadataJson = {
    storage_path: storagePath,
    mime_type: file.type,
    file_size: file.size,
    filename: file.name,
  };

  const { data, error, status } = await client
    .from("chat_messages")
    .insert({
      conversation_id: validConversationId,
      sender_id: validUserId,
      message_type: "image",
      content: cleanCaption.slice(0, 2000),
      metadata_json: metadata,
      ...(validReplyToId ? { reply_to_message_id: validReplyToId } : {}),
    })
    .select("*")
    .single();

  if (error || !data) {
    throw toMessagingServiceError(
      error ?? new Error("Falha ao enviar imagem."),
      {
        status,
        table: "chat_messages",
        operation: "sendImageConversationMessage.insert",
      },
    );
  }

  const { data: senderData } = await client
    .from("public_profiles")
    .select("*")
    .eq("id", validUserId)
    .maybeSingle();

  return {
    message: data,
    sender: senderData ?? null,
    reactions: [],
  };
}

export async function sendFileConversationMessage(
  userId: string,
  conversationId: string,
  file: File,
  caption?: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
  options?: { replyToMessageId?: string | null },
): Promise<ChatMessageItem> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validConversationId = assertValidUuid(
    conversationId,
    "Identificador da conversa",
  );
  const validReplyToId = options?.replyToMessageId
    ? assertValidUuid(options.replyToMessageId, "Mensagem respondida")
    : null;

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  const validation = validateChatAttachmentFile(file);
  if (!validation.ok) {
    throw new MessagingValidationError(validation.message);
  }

  await assertCanSendInConversation(validUserId, validConversationId, client);

  const randomId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const storagePath = `${validConversationId}/${validUserId}/${randomId}.${validation.extension}`;

  const { error: uploadError } = await client.storage
    .from("chat-attachments")
    .upload(storagePath, file, {
      contentType: validation.mimeType,
      upsert: false,
    });

  if (uploadError) {
    throw toMessagingServiceError(uploadError, {
      table: "chat-attachments",
      operation: "sendFileConversationMessage.upload",
    });
  }

  const cleanCaption = caption?.trim() || validation.safeName;
  const metadata: ChatMessageMetadataJson = {
    storage_path: storagePath,
    mime_type: validation.mimeType,
    file_size: file.size,
    filename: validation.safeName,
  };

  const { data, error, status } = await client
    .from("chat_messages")
    .insert({
      conversation_id: validConversationId,
      sender_id: validUserId,
      message_type: "file",
      content: cleanCaption.slice(0, 2000),
      metadata_json: metadata,
      ...(validReplyToId ? { reply_to_message_id: validReplyToId } : {}),
    })
    .select("*")
    .single();

  if (error || !data) {
    throw toMessagingServiceError(
      error ?? new Error("Falha ao enviar arquivo."),
      {
        status,
        table: "chat_messages",
        operation: "sendFileConversationMessage.insert",
      },
    );
  }

  const { data: senderData } = await client
    .from("public_profiles")
    .select("*")
    .eq("id", validUserId)
    .maybeSingle();

  return {
    message: data,
    sender: senderData ?? null,
    reactions: [],
  };
}

export async function sendAudioConversationMessage(
  userId: string,
  conversationId: string,
  audio: {
    blob: Blob;
    mimeType?: string;
    durationMs: number;
    waveform?: number[];
  },
  client: CoditSupabaseClient = requireSupabaseClient(),
  options?: { replyToMessageId?: string | null },
): Promise<ChatMessageItem> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validConversationId = assertValidUuid(
    conversationId,
    "Identificador da conversa",
  );
  const validReplyToId = options?.replyToMessageId
    ? assertValidUuid(options.replyToMessageId, "Mensagem respondida")
    : null;

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  const validation = validateChatAudioFile({
    type: audio.mimeType || audio.blob.type,
    size: audio.blob.size,
    durationMs: audio.durationMs,
  });
  if (!validation.ok) {
    throw new MessagingValidationError(validation.message);
  }

  await assertCanSendInConversation(validUserId, validConversationId, client);

  const randomId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const storagePath = `${validConversationId}/${validUserId}/${randomId}.${validation.extension}`;

  const { error: uploadError } = await client.storage
    .from("chat-attachments")
    .upload(storagePath, audio.blob, {
      contentType: validation.mimeType,
      upsert: false,
    });

  if (uploadError) {
    throw toMessagingServiceError(uploadError, {
      table: "chat-attachments",
      operation: "sendAudioConversationMessage.upload",
    });
  }

  const waveform = sanitizeAudioWaveform(audio.waveform);
  const durationLabel = formatAudioDuration(validation.durationMs);
  const metadata: ChatMessageMetadataJson = {
    storage_path: storagePath,
    mime_type: validation.mimeType,
    file_size: audio.blob.size,
    duration_ms: validation.durationMs,
    ...(waveform.length > 0 ? { waveform } : {}),
  };

  const { data, error, status } = await client
    .from("chat_messages")
    .insert({
      conversation_id: validConversationId,
      sender_id: validUserId,
      message_type: "audio",
      content: `Mensagem de voz (${durationLabel})`,
      metadata_json: metadata,
      ...(validReplyToId ? { reply_to_message_id: validReplyToId } : {}),
    })
    .select("*")
    .single();

  if (error || !data) {
    try {
      await client.storage.from("chat-attachments").remove([storagePath]);
    } catch {
      // Melhor esforço para evitar arquivo órfão caso o insert falhe.
    }
    throw toMessagingServiceError(
      error ?? new Error("Falha ao enviar mensagem de voz."),
      {
        status,
        table: "chat_messages",
        operation: "sendAudioConversationMessage.insert",
      },
    );
  }

  const { data: senderData } = await client
    .from("public_profiles")
    .select("*")
    .eq("id", validUserId)
    .maybeSingle();

  return {
    message: data,
    sender: senderData ?? null,
    reactions: [],
  };
}

export async function getSignedChatAttachmentUrl(
  storagePath: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<string | null> {
  if (!storagePath.trim()) {
    return null;
  }

  const { data, error } = await client.storage
    .from("chat-attachments")
    .createSignedUrl(storagePath, 3600);

  if (error || !data?.signedUrl) {
    return null;
  }

  return data.signedUrl;
}

export async function sendProjectShareConversationMessage(
  userId: string,
  conversationId: string,
  project: Pick<
    SandboxProjectRow,
    "id" | "title" | "primary_language" | "visibility" | "description"
  >,
  caption?: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
  options: { collabInvite?: boolean; replyToMessageId?: string | null } = {},
): Promise<ChatMessageItem> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validConversationId = assertValidUuid(
    conversationId,
    "Identificador da conversa",
  );
  const validProjectId = assertValidUuid(
    project.id,
    "Identificador do projeto",
  );
  const validReplyToId = options.replyToMessageId
    ? assertValidUuid(options.replyToMessageId, "Mensagem respondida")
    : null;

  await assertAuthenticatedUserMatches(validUserId, client, (message) => {
    return new MessagingServiceError(message, {
      code: "AUTH_USER_MISMATCH",
      status: 403,
    });
  });

  await assertCanSendInConversation(validUserId, validConversationId, client);

  const content =
    caption?.trim() || `Compartilhou o mini-projeto "${project.title}"`;
  const metadata: ChatMessageMetadataJson = {
    project_id: validProjectId,
    project_title: project.title,
    project_language: project.primary_language,
    project_visibility: project.visibility,
    project_description: project.description,
    ...(options.collabInvite ? { collab_invite: true } : {}),
  };

  const { data, error, status } = await client
    .from("chat_messages")
    .insert({
      conversation_id: validConversationId,
      sender_id: validUserId,
      message_type: "project_share",
      content: content.slice(0, 2000),
      metadata_json: metadata,
      ...(validReplyToId ? { reply_to_message_id: validReplyToId } : {}),
    })
    .select("*")
    .single();

  if (error || !data) {
    throw toMessagingServiceError(
      error ?? new Error("Falha ao compartilhar projeto."),
      {
        status,
        table: "chat_messages",
        operation: "sendProjectShareConversationMessage.insert",
      },
    );
  }

  const { data: senderData } = await client
    .from("public_profiles")
    .select("*")
    .eq("id", validUserId)
    .maybeSingle();

  return {
    message: data,
    sender: senderData ?? null,
    reactions: [],
  };
}

export interface LessonHelpPayload {
  code: string;
  senderName: string;
  meta: LessonHelpMetadata;
}

/** Lê o pedido de ajuda (mensagem `code`) citado em `?ajuda=`; `null` se não existe, não é visível ou não é pedido de ajuda. */
export async function getLessonHelpMessage(
  messageId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<LessonHelpPayload | null> {
  const validId = assertValidUuid(messageId, "Mensagem");
  const { data } = await client
    .from("chat_messages")
    .select("content, sender_id, metadata_json, message_type, deleted_at")
    .eq("id", validId)
    .maybeSingle();
  if (!data || data.deleted_at || data.message_type !== "code") return null;
  const meta = parseLessonHelpMetadata(data.metadata_json);
  if (!meta) return null;
  const { data: sender } = await client
    .from("public_profiles")
    .select("full_name, username")
    .eq("id", data.sender_id)
    .maybeSingle();
  return {
    code: data.content,
    meta,
    senderName: sender?.full_name || (sender?.username ? `@${sender.username}` : "um colega"),
  };
}
