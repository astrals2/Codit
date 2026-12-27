import { requireSupabaseClient, type CoditSupabaseClient } from "@/lib/supabase/client";
import type {
  PublicProfileRow,
  SandboxLanguage,
  SandboxProjectRow,
} from "@/lib/supabase/database.types";
import { extractSupabaseErrorMeta } from "@/lib/supabase/errors";
import {
  assertAuthenticatedUserMatches,
  assertHasAuthenticatedSession,
} from "@/lib/supabase/session-guard";
import { markProjectAsReceived } from "@/modules/sandbox/received-projects";
import {
  createSandboxProject,
  normalizeSandboxProjectRow,
} from "@/modules/sandbox/sandbox-project-service";
import {
  createProjectCommentSchema,
  sanitizeCommunitySearchTerm,
  uuidSchema,
} from "@/modules/social/social-schemas";
import {
  assertValidUuid,
  normalizePublicProfileRow,
  SocialServiceError,
  SocialValidationError,
  toSocialServiceError,
  type CommunityFeedCursor,
  type CommunityFeedSort,
  type CommunityProjectCard,
  type CommunityProjectsPage,
  type ProjectCommentWithAuthor,
  type RawPublicProfileDbRow,
} from "@/modules/social/social-types";

// Listagens (feed, perfil) não usam `files` (até 1M de caracteres por projeto)
// nem as colunas legadas `language`/`code`: selecionar só o necessário corta
// o tráfego do feed. A visualização usa `source_code`; a clonagem busca
// `files` à parte.
const SANDBOX_PROJECT_CARD_COLUMNS =
  "id,user_id,title,description,primary_language,runtime_target,source_code,entry_file,visibility,share_slug,is_pinned,likes_count,tags,repository_url,live_url,version,created_at,updated_at,deleted_at";

async function enrichProjectsWithSocialMeta(
  projects: SandboxProjectRow[],
  viewerId: string | null,
  client: CoditSupabaseClient,
): Promise<CommunityProjectCard[]> {
  if (projects.length === 0) {
    return [];
  }

  const authorIds = Array.from(new Set(projects.map((item) => item.user_id)));
  const projectIds = projects.map((item) => item.id);

  const [authorsResult, likesResult, commentsResult] = await Promise.all([
    client.from("public_profiles").select("*").in("id", authorIds),
    client
      .from("project_likes")
      .select("project_id, user_id")
      .in("project_id", projectIds),
    client
      .from("project_comments")
      .select("project_id")
      .in("project_id", projectIds),
  ]);

  if (authorsResult.error) {
    throw toSocialServiceError(authorsResult.error, {
      status: authorsResult.status,
      table: "public_profiles",
      operation: "enrichProjects.authors",
    });
  }
  if (likesResult.error) {
    throw toSocialServiceError(likesResult.error, {
      status: likesResult.status,
      table: "project_likes",
      operation: "enrichProjects.likes",
    });
  }
  if (commentsResult.error) {
    throw toSocialServiceError(commentsResult.error, {
      status: commentsResult.status,
      table: "project_comments",
      operation: "enrichProjects.comments",
    });
  }

  const authorMap = new Map<string, PublicProfileRow>(
    ((authorsResult.data ?? []) as RawPublicProfileDbRow[]).map((author) => {
      const normalized = normalizePublicProfileRow(author);
      return [normalized.id, normalized];
    }),
  );

  const likesCountMap = new Map<string, number>();
  const viewerLikedSet = new Set<string>();
  for (const like of likesResult.data ?? []) {
    likesCountMap.set(
      like.project_id,
      (likesCountMap.get(like.project_id) ?? 0) + 1,
    );
    if (viewerId && like.user_id === viewerId) {
      viewerLikedSet.add(like.project_id);
    }
  }

  const commentsCountMap = new Map<string, number>();
  for (const comment of commentsResult.data ?? []) {
    commentsCountMap.set(
      comment.project_id,
      (commentsCountMap.get(comment.project_id) ?? 0) + 1,
    );
  }

  return projects.map((project) => ({
    project: normalizeSandboxProjectRow(project),
    author: authorMap.get(project.user_id) ?? null,
    likesCount: likesCountMap.get(project.id) ?? 0,
    commentsCount: commentsCountMap.get(project.id) ?? 0,
    likedByViewer: viewerLikedSet.has(project.id),
  }));
}

const SAFE_CURSOR_TIMESTAMP_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9:.+-]+Z?$/;

function isValidFeedCursor(
  cursor: CommunityFeedCursor | null | undefined,
): cursor is CommunityFeedCursor {
  if (!cursor) {
    return false;
  }
  return (
    uuidSchema.safeParse(cursor.id).success &&
    SAFE_CURSOR_TIMESTAMP_RE.test(cursor.updatedAt) &&
    Number.isInteger(cursor.likesCount) &&
    cursor.likesCount >= 0
  );
}

function isMissingLikesCountColumnError(error: unknown): boolean {
  const meta = extractSupabaseErrorMeta(error);
  return (
    meta.code === "42703" ||
    meta.code === "PGRST204" ||
    meta.message.toLowerCase().includes("likes_count")
  );
}

export async function listCommunityProjects(
  options: {
    viewerId: string | null;
    scope: "all" | "friends";
    language?: SandboxLanguage | "all";
    sortBy?: CommunityFeedSort;
    cursor?: CommunityFeedCursor | null;
    limit?: number;
    /** Busca em título, descrição e nome/@ do autor (servidor, não só a página carregada). */
    textQuery?: string;
  },
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<CommunityProjectsPage> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 60);
  const { query: textTerm } = sanitizeCommunitySearchTerm(
    options.textQuery ?? "",
  );
  let textAuthorIds: string[] = [];
  if (textTerm) {
    const { data: authors } = await client
      .from("public_profiles")
      .select("id")
      .or(`username.ilike.%${textTerm}%,full_name.ilike.%${textTerm}%`)
      .limit(50);
    textAuthorIds = (authors ?? [])
      .map((row) => row.id)
      .filter((id): id is string => typeof id === "string");
  }
  const sortBy: CommunityFeedSort = options.sortBy ?? "recent";
  const validCursor = isValidFeedCursor(options.cursor) ? options.cursor : null;

  let friendIds: string[] | null = null;
  let effectiveViewerId = options.viewerId;

  if (options.scope === "friends") {
    if (!options.viewerId) {
      return { items: [], nextCursor: null, hasMore: false };
    }

    const validViewerId = assertValidUuid(
      options.viewerId,
      "Identificador do usuário",
    );
    effectiveViewerId = validViewerId;

    const {
      data: acceptedRows,
      error: friendError,
      status: friendStatus,
    } = await client
      .from("friendships")
      .select("requester_id, addressee_id")
      .or(`requester_id.eq.${validViewerId},addressee_id.eq.${validViewerId}`)
      .eq("status", "accepted");

    if (friendError) {
      throw toSocialServiceError(friendError, {
        status: friendStatus,
        table: "friendships",
        operation: "listCommunityProjects.friends",
      });
    }

    friendIds = Array.from(
      new Set(
        (acceptedRows ?? []).map((row) =>
          row.requester_id === validViewerId
            ? row.addressee_id
            : row.requester_id,
        ),
      ),
    );

    if (friendIds.length === 0) {
      return { items: [], nextCursor: null, hasMore: false };
    }
  }

  const runFeedQuery = async (effectiveSort: CommunityFeedSort) => {
    let query = client
      .from("sandbox_projects")
      .select(SANDBOX_PROJECT_CARD_COLUMNS)
      .in(
        "visibility",
        options.scope === "friends"
          ? ["friends", "public_portfolio"]
          : ["public_portfolio", "friends"],
      )
      .is("deleted_at", null);

    if (friendIds !== null) {
      query = query.in("user_id", friendIds);
    }

    if (options.language && options.language !== "all") {
      query = query.eq("primary_language", options.language);
    }

    if (textTerm) {
      const textFilters = [
        `title.ilike.%${textTerm}%`,
        `description.ilike.%${textTerm}%`,
      ];
      if (textAuthorIds.length > 0) {
        textFilters.push(`user_id.in.(${textAuthorIds.join(",")})`);
      }
      query = query.or(textFilters.join(","));
    }

    if (validCursor) {
      if (effectiveSort === "most_liked") {
        query = query.or(
          `likes_count.lt.${validCursor.likesCount},and(likes_count.eq.${validCursor.likesCount},updated_at.lt.${validCursor.updatedAt}),and(likes_count.eq.${validCursor.likesCount},updated_at.eq.${validCursor.updatedAt},id.lt.${validCursor.id})`,
        );
      } else {
        query = query.or(
          `updated_at.lt.${validCursor.updatedAt},and(updated_at.eq.${validCursor.updatedAt},id.lt.${validCursor.id})`,
        );
      }
    }

    if (effectiveSort === "most_liked") {
      query = query
        .order("likes_count", { ascending: false })
        .order("updated_at", { ascending: false })
        .order("id", { ascending: false });
    } else {
      query = query
        .order("updated_at", { ascending: false })
        .order("id", { ascending: false });
    }

    return query.limit(limit + 1);
  };

  let usedFallbackSort = false;
  let queryResult = await runFeedQuery(sortBy);

  if (
    queryResult.error &&
    sortBy === "most_liked" &&
    isMissingLikesCountColumnError(queryResult.error)
  ) {
    usedFallbackSort = true;
    queryResult = await runFeedQuery("recent");
  }

  if (queryResult.error) {
    throw toSocialServiceError(queryResult.error, {
      status: queryResult.status,
      table: "sandbox_projects",
      operation:
        options.scope === "friends"
          ? "listCommunityProjects.friendsProjects"
          : "listCommunityProjects.all",
    });
  }

  const rawRows = (queryResult.data ?? []) as SandboxProjectRow[];
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;

  let enriched = await enrichProjectsWithSocialMeta(
    pageRows,
    effectiveViewerId,
    client,
  );

  if (usedFallbackSort && sortBy === "most_liked") {
    enriched = [...enriched].sort((a, b) => {
      if (b.likesCount !== a.likesCount) {
        return b.likesCount - a.likesCount;
      }
      return b.project.updated_at.localeCompare(a.project.updated_at);
    });
  }

  const lastRow = pageRows[pageRows.length - 1];
  const lastEnriched = enriched[enriched.length - 1];
  const nextCursor: CommunityFeedCursor | null =
    hasMore && lastRow && lastEnriched
      ? {
          updatedAt: lastRow.updated_at,
          id: lastRow.id,
          likesCount:
            typeof lastRow.likes_count === "number"
              ? lastRow.likes_count
              : lastEnriched.likesCount,
        }
      : null;

  return {
    items: enriched,
    nextCursor,
    hasMore,
  };
}

export async function listVisibleProjectsByAuthor(
  authorId: string,
  viewerId: string | null,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<CommunityProjectCard[]> {
  const validAuthorId = assertValidUuid(authorId, "Identificador do autor");

  const { data, error, status } = await client
    .from("sandbox_projects")
    .select(SANDBOX_PROJECT_CARD_COLUMNS)
    .eq("user_id", validAuthorId)
    .in("visibility", ["public_portfolio", "friends"])
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(40);

  if (error) {
    throw toSocialServiceError(error, {
      status,
      table: "sandbox_projects",
      operation: "listVisibleProjectsByAuthor",
    });
  }

  return enrichProjectsWithSocialMeta(data ?? [], viewerId, client);
}

export async function getCommunityProjectById(
  projectId: string,
  viewerId: string | null,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<CommunityProjectCard | null> {
  const validProjectId = assertValidUuid(projectId, "Identificador do projeto");

  const { data, error, status } = await client
    .from("sandbox_projects")
    .select("*")
    .eq("id", validProjectId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) {
    throw toSocialServiceError(error, {
      status,
      table: "sandbox_projects",
      operation: "getCommunityProjectById",
    });
  }

  if (!data) {
    return null;
  }

  const enriched = await enrichProjectsWithSocialMeta([data], viewerId, client);
  return enriched[0] ?? null;
}

export async function toggleProjectLike(
  userId: string,
  projectId: string,
  currentlyLiked: boolean,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<{ liked: boolean }> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validProjectId = assertValidUuid(projectId, "Identificador do projeto");

  await assertAuthenticatedUserMatches(
    validUserId,
    client,
    (message) =>
      new SocialServiceError(message, {
        code: "AUTH_USER_MISMATCH",
        status: 403,
      }),
  );

  if (currentlyLiked) {
    const { error, status } = await client
      .from("project_likes")
      .delete()
      .eq("project_id", validProjectId)
      .eq("user_id", validUserId);

    if (error) {
      throw toSocialServiceError(error, {
        status,
        table: "project_likes",
        operation: "toggleProjectLike.delete",
      });
    }

    return { liked: false };
  }

  const { error, status } = await client.from("project_likes").insert({
    project_id: validProjectId,
    user_id: validUserId,
  });

  if (error) {
    if (error.code === "23505") {
      return { liked: true };
    }
    throw toSocialServiceError(error, {
      status,
      table: "project_likes",
      operation: "toggleProjectLike.insert",
    });
  }

  return { liked: true };
}

export async function listProjectComments(
  projectId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<ProjectCommentWithAuthor[]> {
  const validProjectId = assertValidUuid(projectId, "Identificador do projeto");

  const {
    data: commentsData,
    error: commentsError,
    status: commentsStatus,
  } = await client
    .from("project_comments")
    .select("*")
    .eq("project_id", validProjectId)
    .order("created_at", { ascending: true })
    .limit(100);

  if (commentsError) {
    throw toSocialServiceError(commentsError, {
      status: commentsStatus,
      table: "project_comments",
      operation: "listProjectComments",
    });
  }

  const comments = commentsData ?? [];
  if (comments.length === 0) {
    return [];
  }

  const authorIds = Array.from(new Set(comments.map((item) => item.user_id)));
  const {
    data: authorsData,
    error: authorsError,
    status: authorsStatus,
  } = await client
    .from("public_profiles")
    .select("*")
    .in("id", authorIds);

  if (authorsError) {
    throw toSocialServiceError(authorsError, {
      status: authorsStatus,
      table: "public_profiles",
      operation: "listProjectComments.authors",
    });
  }

  const authorMap = new Map<string, PublicProfileRow>(
    ((authorsData ?? []) as RawPublicProfileDbRow[]).map((author) => {
      const normalized = normalizePublicProfileRow(author);
      return [normalized.id, normalized];
    }),
  );

  return comments.map((comment) => ({
    comment,
    author: authorMap.get(comment.user_id) ?? null,
  }));
}

export async function createProjectComment(
  userId: string,
  projectId: string,
  content: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<ProjectCommentWithAuthor> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");
  const validProjectId = assertValidUuid(projectId, "Identificador do projeto");

  const parsed = createProjectCommentSchema.safeParse({ content });
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new SocialValidationError(
      firstIssue?.message ?? "Escreva um comentário válido.",
    );
  }

  await assertAuthenticatedUserMatches(
    validUserId,
    client,
    (message) =>
      new SocialServiceError(message, {
        code: "AUTH_USER_MISMATCH",
        status: 403,
      }),
  );

  const { data: comment, error, status } = await client
    .from("project_comments")
    .insert({
      project_id: validProjectId,
      user_id: validUserId,
      content: parsed.data.content,
    })
    .select("*")
    .single();

  if (error) {
    throw toSocialServiceError(error, {
      status,
      table: "project_comments",
      operation: "createProjectComment",
    });
  }

  const { data: authorData } = await client
    .from("public_profiles")
    .select("*")
    .eq("id", validUserId)
    .maybeSingle();

  return {
    comment,
    author: authorData
      ? normalizePublicProfileRow(authorData as RawPublicProfileDbRow)
      : null,
  };
}

export async function deleteProjectComment(
  commentId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<boolean> {
  const validCommentId = assertValidUuid(
    commentId,
    "Identificador do comentário",
  );

  await assertHasAuthenticatedSession(
    client,
    (message) =>
      new SocialServiceError(message, {
        code: "AUTH_REQUIRED",
        status: 401,
      }),
  );

  const { data, error, status } = await client
    .from("project_comments")
    .delete()
    .eq("id", validCommentId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw toSocialServiceError(error, {
      status,
      table: "project_comments",
      operation: "deleteProjectComment",
    });
  }

  return data !== null;
}

export async function cloneProjectToMySandbox(
  userId: string,
  sourceProject: SandboxProjectRow,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<SandboxProjectRow> {
  const validUserId = assertValidUuid(userId, "Identificador do usuário");

  await assertAuthenticatedUserMatches(
    validUserId,
    client,
    (message) =>
      new SocialServiceError(message, {
        code: "AUTH_USER_MISMATCH",
        status: 403,
      }),
  );

  const clonedTitle = `Cópia de ${sourceProject.title}`.slice(0, 120);

  // Projetos multiarquivo: copia a árvore inteira, não só o arquivo principal.
  const { data: sourceFiles } = await client
    .from("sandbox_projects")
    .select("files,entry_file")
    .eq("id", sourceProject.id)
    .maybeSingle();
  const files = sourceFiles?.files ?? sourceProject.files ?? null;
  const hasFiles = Boolean(files && Object.keys(files).length > 0);
  const entryFile = sourceFiles?.entry_file ?? sourceProject.entry_file ?? null;

  const clone = await createSandboxProject(
    validUserId,
    {
      title: clonedTitle,
      description: sourceProject.description,
      primaryLanguage: sourceProject.primary_language,
      sourceCode: sourceProject.source_code,
      ...(hasFiles && files ? { files } : {}),
      ...(hasFiles && entryFile ? { entryFile } : {}),
      visibility: "private",
    },
    client,
  );
  markProjectAsReceived(clone.id);
  return clone;
}

export async function getCommunityProjectCardById(
  projectId: string,
  viewerId: string | null,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<CommunityProjectCard | null> {
  const validProjectId = assertValidUuid(
    projectId,
    "Identificador do projeto",
  );

  const { data: rawProject, error, status } = await client
    .from("sandbox_projects")
    .select("*")
    .eq("id", validProjectId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) {
    throw toSocialServiceError(error, {
      status,
      table: "sandbox_projects",
      operation: "getCommunityProjectCardById",
    });
  }

  if (!rawProject) {
    return null;
  }

  const project = normalizeSandboxProjectRow(rawProject);

  const [authorRes, likesRes, commentsRes] = await Promise.all([
    client
      .from("public_profiles")
      .select("*")
      .eq("id", project.user_id)
      .maybeSingle(),
    client
      .from("project_likes")
      .select("user_id")
      .eq("project_id", project.id),
    client
      .from("project_comments")
      .select("id")
      .eq("project_id", project.id),
  ]);

  const likes = likesRes.data ?? [];
  const comments = commentsRes.data ?? [];

  return {
    project,
    author: authorRes.data
      ? normalizePublicProfileRow(authorRes.data as RawPublicProfileDbRow)
      : null,
    likesCount: likes.length,
    commentsCount: comments.length,
    likedByViewer: Boolean(
      viewerId && likes.some((like) => like.user_id === viewerId),
    ),
  };
}
