import {
  createProblemDetails,
  type ProblemDetails,
} from "@/lib/problem-details";
import {
  requireSupabaseClient,
  type CoditSupabaseClient,
} from "@/lib/supabase/client";
import type {
  PublicProfileRow,
  SandboxProjectCollaboratorRow,
  SandboxProjectRow,
} from "@/lib/supabase/database.types";
import {
  extractSupabaseErrorMeta,
  mapSupabaseDatabaseError,
} from "@/lib/supabase/errors";
import { assertAuthenticatedUserMatches } from "@/lib/supabase/session-guard";
import { normalizeSandboxProjectRow } from "@/modules/sandbox/sandbox-project-service";
import {
  buildCollabChannelTopic,
  collabUuidSchema,
  inviteCollaboratorSchema,
  removeCollaboratorSchema,
  respondCollaboratorInviteSchema,
  type ProjectCollaboratorWithProfile,
  type SharedProjectListItem,
} from "@/modules/sandbox/collab/collab-schemas";

export class CollabValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CollabValidationError";
  }
}

export class CollabServiceError extends Error {
  readonly code?: string | undefined;
  readonly status?: number | null | undefined;

  constructor(
    message: string,
    details?: { code?: string | undefined; status?: number | null | undefined },
  ) {
    super(message);
    this.name = "CollabServiceError";
    this.code = details?.code;
    this.status = details?.status ?? null;
  }
}

function mapCollabRpcError(
  error: unknown,
  status: number | null,
  operation: string,
): CollabServiceError {
  const meta = extractSupabaseErrorMeta(error, { status });
  const rawMessage =
    typeof (error as { message?: unknown } | null)?.message === "string"
      ? (error as { message: string }).message
      : "";

  if (rawMessage.includes("COLLAB_NOT_FRIENDS")) {
    return new CollabServiceError(
      "Apenas amigos aceitos podem colaborar neste projeto.",
      { code: "COLLAB_NOT_FRIENDS", status: 403 },
    );
  }
  if (rawMessage.includes("COLLAB_USER_BLOCKED")) {
    return new CollabServiceError(
      "Não é possível colaborar devido a um bloqueio ativo.",
      { code: "COLLAB_USER_BLOCKED", status: 403 },
    );
  }
  if (rawMessage.includes("COLLAB_LIMIT_EXCEEDED")) {
    return new CollabServiceError(
      "Limite atingido: cada projeto permite no máximo 4 colaboradores convidados.",
      { code: "COLLAB_LIMIT_EXCEEDED", status: 409 },
    );
  }

  return new CollabServiceError(
    mapSupabaseDatabaseError(error, {
      status: meta.status,
      table: "sandbox_project_collaborators",
      operation,
    }),
    {
      code: meta.code || undefined,
      status: meta.status,
    },
  );
}

export function buildCollabProblemDetails(
  error: unknown,
  fallbackTitle = "Erro na colaboração do estúdio",
): ProblemDetails {
  if (error instanceof CollabValidationError) {
    return createProblemDetails({
      type: "https://codit.app/problems/collab-validation",
      title: fallbackTitle,
      status: 400,
      detail: error.message,
    });
  }
  if (error instanceof CollabServiceError) {
    return createProblemDetails({
      type: error.code
        ? `https://codit.app/problems/${error.code.toLowerCase().replace(/_/g, "-")}`
        : "https://codit.app/problems/collab-service",
      title: fallbackTitle,
      status: error.status ?? 500,
      detail: error.message,
    });
  }
  return createProblemDetails({
    type: "https://codit.app/problems/collab-unknown",
    title: fallbackTitle,
    status: 500,
    detail:
      error instanceof Error
        ? error.message
        : "Não foi possível completar a operação de colaboração.",
  });
}

async function fetchPublicProfilesByIds(
  userIds: string[],
  client: CoditSupabaseClient,
): Promise<Map<string, PublicProfileRow>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, PublicProfileRow>();
  if (uniqueIds.length === 0) {
    return map;
  }

  const { data } = await client
    .from("public_profiles")
    .select("*")
    .in("id", uniqueIds);

  for (const row of (data ?? []) as PublicProfileRow[]) {
    map.set(row.id, row);
  }
  return map;
}

export async function inviteProjectCollaborator(
  ownerId: string,
  projectId: string,
  friendId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<SandboxProjectCollaboratorRow> {
  const parsed = inviteCollaboratorSchema.safeParse({ projectId, friendId });
  if (!parsed.success) {
    throw new CollabValidationError(
      parsed.error.issues[0]?.message ?? "Dados inválidos para convite.",
    );
  }

  await assertAuthenticatedUserMatches(ownerId, client, (message) =>
    new CollabServiceError(message, { code: "AUTH_USER_MISMATCH", status: 403 }),
  );

  const { data, error, status } = await client.rpc(
    "invite_project_collaborator",
    {
      p_project_id: parsed.data.projectId,
      p_friend_id: parsed.data.friendId,
    },
  );

  if (error || !data) {
    throw mapCollabRpcError(error, status, "inviteProjectCollaborator");
  }

  return data as SandboxProjectCollaboratorRow;
}

export async function respondProjectCollaboratorInvite(
  userId: string,
  projectId: string,
  accept: boolean,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<SandboxProjectCollaboratorRow> {
  const parsed = respondCollaboratorInviteSchema.safeParse({
    projectId,
    accept,
  });
  if (!parsed.success) {
    throw new CollabValidationError(
      parsed.error.issues[0]?.message ?? "Dados inválidos para responder convite.",
    );
  }

  await assertAuthenticatedUserMatches(userId, client, (message) =>
    new CollabServiceError(message, { code: "AUTH_USER_MISMATCH", status: 403 }),
  );

  const { data, error, status } = await client.rpc(
    "respond_project_collaborator_invite",
    {
      p_project_id: parsed.data.projectId,
      p_accept: parsed.data.accept,
    },
  );

  if (error || !data) {
    throw mapCollabRpcError(error, status, "respondProjectCollaboratorInvite");
  }

  return data as SandboxProjectCollaboratorRow;
}

export async function removeProjectCollaborator(
  actorId: string,
  projectId: string,
  targetUserId?: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<boolean> {
  const parsed = removeCollaboratorSchema.safeParse({
    projectId,
    targetUserId,
  });
  if (!parsed.success) {
    throw new CollabValidationError(
      parsed.error.issues[0]?.message ?? "Dados inválidos para remoção.",
    );
  }

  await assertAuthenticatedUserMatches(actorId, client, (message) =>
    new CollabServiceError(message, { code: "AUTH_USER_MISMATCH", status: 403 }),
  );

  const { data, error, status } = await client.rpc(
    "remove_project_collaborator",
    {
      p_project_id: parsed.data.projectId,
      ...(parsed.data.targetUserId
        ? { p_target_user_id: parsed.data.targetUserId }
        : {}),
    },
  );

  if (error) {
    throw mapCollabRpcError(error, status, "removeProjectCollaborator");
  }

  return Boolean(data);
}

/**
 * Endereço da sala ao vivo, que muda quando alguém perde o acesso. `null`: acesso encerrado.
 * Banco sem a função (migração ainda não aplicada) usa o endereço fixo de antes.
 */
export async function fetchCollabTopic(
  projectId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<string | null> {
  const { data, error } = await client.rpc("get_project_collab_topic", { p_project_id: projectId });
  if (!error) return data;
  if (error.code === "PGRST202") return buildCollabChannelTopic(projectId);
  if (error.message.includes("COLLAB_ACCESS_ENDED")) return null;
  throw error;
}

export async function listProjectCollaborators(
  projectId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<ProjectCollaboratorWithProfile[]> {
  const parsedId = collabUuidSchema.safeParse(projectId);
  if (!parsedId.success) {
    throw new CollabValidationError("ID de projeto inválido.");
  }

  const { data, error, status } = await client
    .from("sandbox_project_collaborators")
    .select("*")
    .eq("project_id", parsedId.data)
    .in("status", ["pending", "accepted"])
    .is("revoked_at", null)
    .order("invited_at", { ascending: true });

  if (error) {
    throw mapCollabRpcError(error, status, "listProjectCollaborators");
  }

  const rows = (data ?? []) as SandboxProjectCollaboratorRow[];
  const profilesMap = await fetchPublicProfilesByIds(
    rows.map((row) => row.collaborator_id),
    client,
  );

  return rows.map((membership) => ({
    membership,
    profile: profilesMap.get(membership.collaborator_id) ?? null,
  }));
}

export async function listSharedWithMeProjects(
  userId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<SharedProjectListItem[]> {
  const parsedUserId = collabUuidSchema.safeParse(userId);
  if (!parsedUserId.success) {
    throw new CollabValidationError("ID de usuário inválido.");
  }

  const { data, error, status } = await client
    .from("sandbox_project_collaborators")
    .select("*")
    .eq("collaborator_id", parsedUserId.data)
    .in("status", ["pending", "accepted"])
    .is("revoked_at", null)
    .order("updated_at", { ascending: false });

  if (error) {
    throw mapCollabRpcError(error, status, "listSharedWithMeProjects");
  }

  const memberships = (data ?? []) as SandboxProjectCollaboratorRow[];
  if (memberships.length === 0) {
    return [];
  }

  const acceptedProjectIds = memberships
    .filter((item) => item.status === "accepted")
    .map((item) => item.project_id);

  const [projectsResult, ownerProfilesMap] = await Promise.all([
    acceptedProjectIds.length > 0
      ? client
          .from("sandbox_projects")
          .select("*")
          .in("id", acceptedProjectIds)
          .is("deleted_at", null)
      : Promise.resolve({ data: [], error: null }),
    fetchPublicProfilesByIds(
      memberships.map((item) => item.owner_id),
      client,
    ),
  ]);

  const projectsMap = new Map<string, SandboxProjectRow>();
  for (const raw of (projectsResult.data ?? []) as SandboxProjectRow[]) {
    projectsMap.set(raw.id, normalizeSandboxProjectRow(raw));
  }

  return memberships
    .filter(
      (membership) =>
        membership.status === "pending" ||
        projectsMap.has(membership.project_id),
    )
    .map((membership) => ({
      membership,
      project: projectsMap.get(membership.project_id) ?? null,
      ownerProfile: ownerProfilesMap.get(membership.owner_id) ?? null,
    }));
}

export async function getCollaboratorProjectById(
  projectId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<SandboxProjectRow | null> {
  const parsedId = collabUuidSchema.safeParse(projectId);
  if (!parsedId.success) {
    return null;
  }

  const { data, error, status } = await client
    .from("sandbox_projects")
    .select("*")
    .eq("id", parsedId.data)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) {
    throw mapCollabRpcError(error, status, "getCollaboratorProjectById");
  }

  if (!data) {
    return null;
  }

  return normalizeSandboxProjectRow(data as SandboxProjectRow);
}
