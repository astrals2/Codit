import { execSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

interface LocalSupabaseEnv {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

interface TestActor {
  id: string;
  email: string;
  client: SupabaseClient;
}

function readSupabaseStatusEnv(): Record<string, string> {
  const commands = ["supabase status -o env", "npx supabase status -o env"];
  for (const command of commands) {
    try {
      const raw = execSync(command, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      const parsed: Record<string, string> = {};
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq === -1) continue;
        const key = trimmed.slice(0, eq).trim();
        const value = trimmed
          .slice(eq + 1)
          .trim()
          .replace(/^"(.*)"$/, "$1");
        parsed[key] = value;
      }
      if (Object.keys(parsed).length > 0) {
        return parsed;
      }
    } catch {
      continue;
    }
  }
  return {};
}

function resolveLocalSupabaseEnv(): LocalSupabaseEnv {
  const fromStatus =
    process.env.SUPABASE_URL &&
    process.env.SUPABASE_ANON_KEY &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
      ? {}
      : readSupabaseStatusEnv();

  const url =
    process.env.SUPABASE_URL ?? fromStatus.API_URL ?? "http://127.0.0.1:54321";
  const anonKey = process.env.SUPABASE_ANON_KEY ?? fromStatus.ANON_KEY ?? "";
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? fromStatus.SERVICE_ROLE_KEY ?? "";

  if (!anonKey || !serviceRoleKey) {
    throw new Error(
      "Supabase local indisponível. Execute `npx supabase start` ou defina SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  return { url, anonKey, serviceRoleKey };
}

function makeClient(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

describe("Supabase RLS & SECURITY DEFINER integration suite", () => {
  let env: LocalSupabaseEnv;
  let admin: SupabaseClient;
  let anon: SupabaseClient;
  let userA: TestActor;
  let userB: TestActor;
  let userC: TestActor;

  const createdUserIds: string[] = [];

  async function createSignedInActor(tag: string): Promise<TestActor> {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const email = `rls_${tag}_${suffix}@codit.local`;
    const password = `CoditRls!${suffix}99`;

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: `Teste RLS ${tag.toUpperCase()}`,
      },
    });

    if (error || !data.user) {
      throw new Error(
        `Falha ao criar usuário ${tag}: ${error?.message ?? "sem usuário"}`,
      );
    }

    createdUserIds.push(data.user.id);

    const client = makeClient(env.url, env.anonKey);
    const { error: signInError } = await client.auth.signInWithPassword({
      email,
      password,
    });
    if (signInError) {
      throw new Error(
        `Falha ao autenticar usuário ${tag}: ${signInError.message}`,
      );
    }

    return {
      id: data.user.id,
      email,
      client,
    };
  }

  beforeAll(async () => {
    env = resolveLocalSupabaseEnv();
    admin = makeClient(env.url, env.serviceRoleKey);
    anon = makeClient(env.url, env.anonKey);

    userA = await createSignedInActor("a");
    userB = await createSignedInActor("b");
    userC = await createSignedInActor("c");
  });

  afterAll(async () => {
    const failures: string[] = [];
    for (const userId of createdUserIds) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error && error.status !== 404) failures.push(`${userId}: ${error.message}`);
    }
    expect(failures).toEqual([]);
  });

  it("quem não tem conta não lê dados de pessoas, mas segue vendo o que é público", async () => {
    const { data: someone } = await admin.from("public_profiles").select("id").limit(1).single();
    const target = (someone as { id: string }).id;

    for (const table of ["public_profiles", "profile_portfolios", "user_badges"]) {
      const { data, error } = await anon.from(table).select("*").limit(1);
      expect(error, table).not.toBeNull();
      expect(data, table).toBeNull();
    }
    expect((await anon.rpc("get_profile_friend_count", { p_user_id: target })).error).not.toBeNull();
    expect((await anon.rpc("get_study_heatmap", { p_user_id: target })).error).not.toBeNull();
    expect((await anon.from("app_announcements").insert({ message: "x" })).error).not.toBeNull();

    // Com conta continua funcionando.
    const signedIn = await userA.client.from("public_profiles").select("id").eq("id", target);
    expect(signedIn.error).toBeNull();
    expect(signedIn.data).toHaveLength(1);
    expect(
      (await userA.client.rpc("get_profile_friend_count", { p_user_id: target })).error,
    ).toBeNull();

    // Páginas públicas de verdade.
    expect((await anon.from("tracks").select("id").limit(1)).data).toHaveLength(1);
    expect((await anon.rpc("verify_track_certificate", { p_code: "CDT-0000-0000-0000" })).error).toBeNull();
    expect((await anon.rpc("get_public_project", { p_id: target })).error).toBeNull();
  });

  it("enforces strict user_id isolation on profiles and private sandbox_projects", async () => {
    const { data: anonProfiles } = await anon.from("profiles").select("id");
    expect(anonProfiles ?? []).toHaveLength(0);

    const { data: bReadsA } = await userB.client
      .from("profiles")
      .select("id")
      .eq("id", userA.id);
    expect(bReadsA ?? []).toHaveLength(0);

    const { error: roleEscalationError } = await userA.client
      .from("profiles")
      .update({ role: "admin" })
      .eq("id", userA.id);
    expect(roleEscalationError).not.toBeNull();

    const { data: privateProject, error: insertError } = await userA.client
      .from("sandbox_projects")
      .insert({
        user_id: userA.id,
        title: "Projeto Privado RLS",
        primary_language: "javascript",
        source_code: "console.log('privado');",
        visibility: "private",
      })
      .select("id")
      .single();

    expect(insertError).toBeNull();
    expect(privateProject?.id).toBeTruthy();

    const { data: bReadsPrivate } = await userB.client
      .from("sandbox_projects")
      .select("id")
      .eq("id", privateProject!.id);
    expect(bReadsPrivate ?? []).toHaveLength(0);

    const { error: cForgetsOwner } = await userC.client
      .from("sandbox_projects")
      .insert({
        user_id: userA.id,
        title: "Tentativa IDOR",
        primary_language: "javascript",
        source_code: "console.log('idor');",
        visibility: "private",
      });
    expect(cForgetsOwner).not.toBeNull();
  });

  it("blocks 3rd-user enumeration on are_users_friends while allowing participants", async () => {
    const { error: reqError } = await userA.client.from("friendships").insert({
      requester_id: userA.id,
      addressee_id: userB.id,
      status: "pending",
    });
    expect(reqError).toBeNull();

    const { error: acceptError } = await userB.client
      .from("friendships")
      .update({ status: "accepted" })
      .eq("requester_id", userA.id)
      .eq("addressee_id", userB.id);
    expect(acceptError).toBeNull();

    const { data: aChecksAB, error: aErr } = await userA.client.rpc(
      "are_users_friends",
      { p_user_a: userA.id, p_user_b: userB.id },
    );
    expect(aErr).toBeNull();
    expect(aChecksAB).toBe(true);

    const { data: bChecksAB, error: bErr } = await userB.client.rpc(
      "are_users_friends",
      { p_user_a: userA.id, p_user_b: userB.id },
    );
    expect(bErr).toBeNull();
    expect(bChecksAB).toBe(true);

    // 3º usuário (userC) não pode enumerar se userA e userB são amigos
    const { data: cEnumeratesAB, error: cErr } = await userC.client.rpc(
      "are_users_friends",
      { p_user_a: userA.id, p_user_b: userB.id },
    );
    expect(cErr).toBeNull();
    expect(cEnumeratesAB).toBe(false);

    // Usuário anônimo não tem EXECUTE em are_users_friends
    const { error: anonErr } = await anon.rpc("are_users_friends", {
      p_user_a: userA.id,
      p_user_b: userB.id,
    });
    expect(anonErr).not.toBeNull();
  });

  it("blocks 3rd-user enumeration on is_active_chat_member and redacts soft-deleted chat_messages", async () => {
    // Usuário não amigo não pode abrir DM
    const { error: nonFriendDmError } = await userA.client.rpc(
      "get_or_create_direct_conversation",
      { p_friend_id: userC.id },
    );
    expect(nonFriendDmError).not.toBeNull();

    // Amigos aceitos (A <-> B) criam DM
    const { data: conversationId, error: dmError } = await userA.client.rpc(
      "get_or_create_direct_conversation",
      { p_friend_id: userB.id },
    );
    expect(dmError).toBeNull();
    expect(typeof conversationId).toBe("string");

    // Participante próprio recebe true
    const { data: aIsMember } = await userA.client.rpc(
      "is_active_chat_member",
      { p_conversation_id: conversationId, p_user_id: userA.id },
    );
    expect(aIsMember).toBe(true);

    // 3º usuário (userC) tentando enumerar se userA pertence à conversa recebe false
    const { data: cEnumeratesMember, error: cEnumErr } = await userC.client.rpc(
      "is_active_chat_member",
      { p_conversation_id: conversationId, p_user_id: userA.id },
    );
    expect(cEnumErr).toBeNull();
    expect(cEnumeratesMember).toBe(false);

    // 3º usuário não lê a conversa nem envia mensagens
    const { data: cReadsConv } = await userC.client
      .from("chat_conversations")
      .select("id")
      .eq("id", conversationId);
    expect(cReadsConv ?? []).toHaveLength(0);

    const { error: cInsertMsgErr } = await userC.client
      .from("chat_messages")
      .insert({
        conversation_id: conversationId,
        sender_id: userC.id,
        message_type: "text",
        content: "Intrusão",
      });
    expect(cInsertMsgErr).not.toBeNull();

    // userA envia mensagem sensível
    const secretText = "Conteúdo sensível que deve sumir após exclusão";
    const { data: insertedMsg, error: sendErr } = await userA.client
      .from("chat_messages")
      .insert({
        conversation_id: conversationId,
        sender_id: userA.id,
        message_type: "text",
        content: secretText,
      })
      .select("id, content, deleted_at")
      .single();

    expect(sendErr).toBeNull();
    expect(insertedMsg?.content).toBe(secretText);

    // Edição de conteúdo sem soft-delete continua bloqueada
    const { error: editContentErr } = await userA.client
      .from("chat_messages")
      .update({ content: "Texto adulterado" })
      .eq("id", insertedMsg!.id);
    expect(editContentErr).not.toBeNull();

    // userB não pode excluir mensagem de userA
    const { data: bDeleteAttempt } = await userB.client
      .from("chat_messages")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", insertedMsg!.id)
      .select("id");
    expect(bDeleteAttempt ?? []).toHaveLength(0);

    // userA faz soft-delete -> trigger redige automaticamente content
    const { data: deletedMsg, error: softDeleteErr } = await userA.client
      .from("chat_messages")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", insertedMsg!.id)
      .select("id, content, deleted_at")
      .single();

    expect(softDeleteErr).toBeNull();
    expect(deletedMsg?.deleted_at).not.toBeNull();
    expect(deletedMsg?.content).toBe("[Mensagem removida]");

    // Confirma via service_role e via userB que o texto original foi redigido no banco
    const { data: bReadsDeleted } = await userB.client
      .from("chat_messages")
      .select("content, deleted_at")
      .eq("id", insertedMsg!.id)
      .single();
    expect(bReadsDeleted?.content).toBe("[Mensagem removida]");

    // Restauração de mensagem excluída permanece bloqueada
    const { error: restoreErr } = await userA.client
      .from("chat_messages")
      .update({ deleted_at: null })
      .eq("id", insertedMsg!.id);
    expect(restoreErr).not.toBeNull();

    // UPDATE direto em chat_conversation_members está revogado (incl. troca de conversation_id)
    const { error: directMemberUpdateErr } = await userA.client
      .from("chat_conversation_members")
      .update({ last_read_at: new Date().toISOString() })
      .eq("conversation_id", conversationId)
      .eq("user_id", userA.id);
    expect(directMemberUpdateErr).not.toBeNull();

    // Leitura via RPC autorizada continua funcionando
    const { data: markReadOk, error: markReadErr } = await userA.client.rpc(
      "mark_conversation_read",
      { p_conversation_id: conversationId },
    );
    expect(markReadErr).toBeNull();
    expect(markReadOk).toBe(true);

    // 3º usuário não pode disparar notify_incoming_call na conversa
    const { error: cCallErr } = await userC.client.rpc("notify_incoming_call", {
      p_conversation_id: conversationId,
      p_has_video: false,
    });
    expect(cCallErr).not.toBeNull();
  });

  it("isolates notifications and push_devices per user_id", async () => {
    const { error: cReadsNotificationsErr, data: cReadsNotifications } =
      await userC.client
        .from("notifications")
        .select("id")
        .eq("recipient_id", userA.id);
    expect(cReadsNotificationsErr).toBeNull();
    expect(cReadsNotifications ?? []).toHaveLength(0);

    const { data: cReadsPush } = await userC.client
      .from("push_devices")
      .select("id")
      .eq("user_id", userA.id);
    expect(cReadsPush ?? []).toHaveLength(0);

    // Web Push: register_web_push_device exige HTTPS e autenticação, e isola por user_id
    const webEndpoint = `https://fcm.googleapis.com/fcm/send/rls_web_${Date.now()}_0123456789`;
    const webP256dh =
      "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";
    const webAuth = "tBHItJI5svbpez7KI4CCXg";

    const { error: anonWebPushErr } = await anon.rpc(
      "register_web_push_device",
      { p_endpoint: webEndpoint, p_p256dh: webP256dh, p_auth: webAuth },
    );
    expect(anonWebPushErr).not.toBeNull();

    const { error: httpWebPushErr } = await userA.client.rpc(
      "register_web_push_device",
      {
        p_endpoint: "http://fcm.googleapis.com/fcm/send/insecure_0123456789",
        p_p256dh: webP256dh,
        p_auth: webAuth,
      },
    );
    expect(httpWebPushErr).not.toBeNull();

    const { error: aWebPushErr } = await userA.client.rpc(
      "register_web_push_device",
      { p_endpoint: webEndpoint, p_p256dh: webP256dh, p_auth: webAuth },
    );
    expect(aWebPushErr).toBeNull();

    const { data: aOwnWebPush } = await userA.client
      .from("push_devices")
      .select("platform, token")
      .eq("token", webEndpoint);
    expect(aOwnWebPush).toEqual([{ platform: "web", token: webEndpoint }]);

    const { data: cReadsAWebPush } = await userC.client
      .from("push_devices")
      .select("id")
      .eq("token", webEndpoint);
    expect(cReadsAWebPush ?? []).toHaveLength(0);

    await userC.client.rpc("unregister_push_device", { p_token: webEndpoint });
    const { data: stillPresentForA } = await userA.client
      .from("push_devices")
      .select("id")
      .eq("token", webEndpoint);
    expect(stillPresentForA).toHaveLength(1);

    await userA.client.rpc("unregister_push_device", { p_token: webEndpoint });
    const { data: removedForA } = await userA.client
      .from("push_devices")
      .select("id")
      .eq("token", webEndpoint);
    expect(removedForA ?? []).toHaveLength(0);
  });

  it("enforces Phase 4 RLS on tracks, lessons, telemetry and executes get_learning_retention_analytics", async () => {
    const { data: tracks, error: tracksErr } = await anon
      .from("tracks")
      .select("id, slug")
      .eq("slug", "python-fundamentos");
    expect(tracksErr).toBeNull();
    expect(tracks?.length).toBeGreaterThanOrEqual(1);

    const { data: lessons, error: lessonsErr } = await userA.client
      .from("lessons")
      .select("id, slug")
      .eq("track_id", tracks![0]!.id)
      .order("order_index", { ascending: true });
    expect(lessonsErr).toBeNull();
    expect(lessons?.length).toBeGreaterThanOrEqual(1);

    const targetLessonId = lessons![0]!.id as string;

    // Escrita direta no catálogo curricular permanece bloqueada para clientes
    const { error: userWritesTrackErr } = await userA.client
      .from("tracks")
      .insert({ slug: "idor-track", title: "Track Indevida" });
    expect(userWritesTrackErr).not.toBeNull();

    // Telemetria isolada por user_id
    const { error: aLogErr } = await userA.client
      .from("client_error_logs")
      .insert({
        user_id: userA.id,
        trace_id: "req_rls_test_1",
        source: "manual",
        error_type: "TestError",
        message: "Erro sanitizado de teste",
        route: "/projetos",
      });
    expect(aLogErr).toBeNull();

    const { error: bForgetsLogOwnerErr } = await userB.client
      .from("client_error_logs")
      .insert({
        user_id: userA.id,
        trace_id: "req_rls_idor",
        source: "manual",
        error_type: "IdorError",
        message: "Tentativa IDOR",
        route: "/projetos",
      });
    expect(bForgetsLogOwnerErr).not.toBeNull();

    const { data: bReadsALogs } = await userB.client
      .from("client_error_logs")
      .select("id")
      .eq("user_id", userA.id);
    expect(bReadsALogs ?? []).toHaveLength(0);

    // Tentativas de lição isoladas por user_id + RPC get_learning_retention_analytics
    const { error: attemptFailErr } = await userA.client
      .from("learning_lesson_attempts")
      .insert({
        user_id: userA.id,
        lesson_id: targetLessonId,
        passed: false,
        duration_seconds: 18,
        hint_level_used: 1,
        failed_assertion_id: "var-nome",
        failed_assertion_label: "Variável nome deve ser string não vazia",
        runtime_target: "client_pyodide",
      });
    expect(attemptFailErr).toBeNull();

    const { error: bForgesAttemptErr } = await userB.client
      .from("learning_lesson_attempts")
      .insert({
        user_id: userA.id,
        lesson_id: targetLessonId,
        passed: true,
        duration_seconds: 5,
      });
    expect(bForgesAttemptErr).not.toBeNull();

    const { data: bReadsAAttempts } = await userB.client
      .from("learning_lesson_attempts")
      .select("id")
      .eq("user_id", userA.id);
    expect(bReadsAAttempts ?? []).toHaveLength(0);

    const { error: anonAnalyticsErr } = await anon.rpc(
      "get_learning_retention_analytics",
      { p_track_slug: "python-fundamentos" },
    );
    expect(anonAnalyticsErr).not.toBeNull();

    const { data: aAnalytics, error: aAnalyticsErr } = await userA.client.rpc(
      "get_learning_retention_analytics",
      { p_track_slug: "python-fundamentos" },
    );
    expect(aAnalyticsErr).toBeNull();
    expect(Array.isArray(aAnalytics)).toBe(true);
    const firstRow = (
      aAnalytics as Array<{
        lesson_id: string;
        total_attempts: number;
        top_failed_assertion_label: string | null;
      }>
    ).find((row) => row.lesson_id === targetLessonId);
    expect(Number(firstRow?.total_attempts)).toBe(1);
    expect(firstRow?.top_failed_assertion_label).toBe(
      "Variável nome deve ser string não vazia",
    );
  });

  it("enforces bilateral user_blocks on DM creation and chat_messages insert", async () => {
    // Cria DM enquanto A e B ainda são amigos
    const { data: convId, error: dmErr } = await userA.client.rpc(
      "get_or_create_direct_conversation",
      { p_friend_id: userB.id },
    );
    expect(dmErr).toBeNull();
    expect(typeof convId).toBe("string");

    // userA bloqueia userB -> trigger remove amizade
    const { error: blockErr } = await userA.client.from("user_blocks").insert({
      blocker_id: userA.id,
      blocked_id: userB.id,
      reason: "Teste RLS bloqueio bilateral",
    });
    expect(blockErr).toBeNull();

    // userB (bloqueado) falha ao abrir DM com userA
    const { error: blockedDmErr } = await userB.client.rpc(
      "get_or_create_direct_conversation",
      { p_friend_id: userA.id },
    );
    expect(blockedDmErr).not.toBeNull();

    // userB (bloqueado) falha ao enviar mensagem na DM existente
    const { error: blockedMsgErr } = await userB.client
      .from("chat_messages")
      .insert({
        conversation_id: convId,
        sender_id: userB.id,
        message_type: "text",
        content: "Mensagem bloqueada",
      });
    expect(blockedMsgErr).not.toBeNull();

    // userA também falha ao enviar DM enquanto bloqueio existir (bilateral)
    const { error: blockerMsgErr } = await userA.client
      .from("chat_messages")
      .insert({
        conversation_id: convId,
        sender_id: userA.id,
        message_type: "text",
        content: "Mensagem bilateral bloqueada",
      });
    expect(blockerMsgErr).not.toBeNull();
  });

  it("deletes profiles, public_profiles, sandbox_projects and push_devices via delete_my_account", async () => {
    const disposable = await createSignedInActor("del");

    const { data: prof } = await disposable.client
      .from("profiles")
      .select("username")
      .eq("id", disposable.id)
      .single();
    expect(prof?.username).toBeTruthy();

    const { error: projectErr } = await disposable.client.from("sandbox_projects").insert({
      user_id: disposable.id,
      title: "Projeto para exclusão LGPD",
      primary_language: "javascript",
      source_code: "console.log('lgpd');",
      visibility: "private",
    });
    expect(projectErr).toBeNull();

    await disposable.client.rpc("register_push_device", {
      p_token: `fcm_lgpd_test_token_${Date.now()}_0123456789`,
    });
    await disposable.client.rpc("register_web_push_device", {
      p_endpoint: `https://fcm.googleapis.com/fcm/send/lgpd_web_${Date.now()}_0123456789`,
      p_p256dh:
        "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
      p_auth: "tBHItJI5svbpez7KI4CCXg",
    });

    // Username errado falha
    const { error: wrongErr } = await disposable.client.rpc(
      "delete_my_account",
      { p_confirm_username: "usuario_errado" },
    );
    expect(wrongErr).not.toBeNull();

    // Username correto remove tudo
    const { data: deletedOk, error: deleteErr } = await disposable.client.rpc(
      "delete_my_account",
      { p_confirm_username: prof!.username },
    );
    expect(deleteErr).toBeNull();
    expect(deletedOk).toBe(true);

    const [pRes, pubRes, projRes, pushRes] = await Promise.all([
      admin.from("profiles").select("id").eq("id", disposable.id),
      admin.from("public_profiles").select("id").eq("id", disposable.id),
      admin.from("sandbox_projects").select("id").eq("user_id", disposable.id),
      admin.from("push_devices").select("id").eq("user_id", disposable.id),
    ]);

    expect(pRes.data ?? []).toHaveLength(0);
    expect(pubRes.data ?? []).toHaveLength(0);
    expect(projRes.data ?? []).toHaveLength(0);
    expect(pushRes.data ?? []).toHaveLength(0);
  });

  it("counts the study day in Brasília and returns the streak kept by a freeze", async () => {
    const brasiliaDay = (offset: number) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
        new Date(Date.now() + offset * 86_400_000),
      );
    const { data: today } = await userA.client.rpc("study_day");
    expect(today).toBe(brasiliaDay(0));

    const learner = await createSignedInActor("streak");
    const { error: seedErr } = await admin
      .from("profiles")
      .update({ current_streak: 5, last_activity_date: brasiliaDay(-2) })
      .eq("id", learner.id);
    expect(seedErr).toBeNull();
    const { data: lesson } = await admin
      .from("lessons")
      .select("id, test_cases")
      .eq("slug", "variaveis-e-saudacao")
      .single();
    const total = (lesson!.test_cases as unknown[]).length;
    const { data, error } = await learner.client.rpc("record_lesson_attempt", {
      p_lesson_id: lesson!.id,
      p_code: "function saudar(nome) { return nome; }",
      p_passed: true,
      p_passed_cases: total,
      p_total_cases: total,
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({ current_streak: 6 });

    const { error: expireErr } = await learner.client.rpc("expire_broken_streaks");
    expect(expireErr).not.toBeNull();
  });

  it("deletes an account that has chats and keeps the group for whoever stays", async () => {
    const [gone, stays, other] = await Promise.all([
      createSignedInActor("leaver"),
      createSignedInActor("stays"),
      createSignedInActor("other"),
    ]);
    const must = <T,>(result: { data: T; error: { message: string } | null }): NonNullable<T> => {
      if (result.error) throw new Error(result.error.message);
      return result.data as NonNullable<T>;
    };
    must(
      await admin
        .from("friendships")
        .insert(
          [
            [gone, stays],
            [other, gone],
            [stays, other],
          ].map(([a, b]) => ({ requester_id: a!.id, addressee_id: b!.id, status: "accepted" })),
        )
        .select("id"),
    );

    const openedByLeaver = must(
      await gone.client.rpc("get_or_create_direct_conversation", { p_friend_id: stays.id }),
    ) as string;
    const openedByOther = must(
      await other.client.rpc("get_or_create_direct_conversation", { p_friend_id: gone.id }),
    ) as string;
    const group = must(
      await gone.client.rpc("create_group_conversation", {
        p_title: "Grupo que continua",
        p_member_ids: [stays.id, other.id],
      }),
    ) as string;
    const send = async (actor: TestActor, content: string, replyTo?: string) =>
      must(
        await actor.client
          .from("chat_messages")
          .insert({
            conversation_id: group,
            sender_id: actor.id,
            content,
            ...(replyTo ? { reply_to_message_id: replyTo } : {}),
          })
          .select("id")
          .single(),
      ).id as string;
    const quoted = await send(gone, "segredo de quem saiu");
    const reply = await send(stays, "resposta que fica", quoted);
    must(await stays.client.rpc("set_chat_pinned_message", { p_conversation_id: group, p_message_id: quoted }));
    await send(gone, "outro segredo");
    must(
      await admin
        .from("notifications")
        .insert({ recipient_id: stays.id, actor_id: gone.id, category: "message", title: "Mensagem de quem saiu" })
        .select("id"),
    );

    const { username } = must(
      await gone.client.from("profiles").select("username").eq("id", gone.id).single(),
    ) as { username: string };
    const deletion = await gone.client.rpc("delete_my_account", { p_confirm_username: username });
    expect(deletion.error).toBeNull();
    expect(deletion.data).toBe(true);

    const conversation = must(
      await stays.client.from("chat_conversations").select("*").eq("id", group).single(),
    );
    expect(conversation.last_message_preview).toBe("resposta que fica");
    expect(conversation.pinned_message_id).toBeNull();
    expect(conversation.pinned_preview).toBeNull();

    const members = must(
      await admin
        .from("chat_conversation_members")
        .select("user_id, role, added_by")
        .eq("conversation_id", group),
    ) as { user_id: string; role: string; added_by: string | null }[];
    expect(members.map((member) => member.user_id).sort()).toEqual([stays.id, other.id].sort());
    const owners = members.filter((member) => member.role === "owner");
    expect(owners).toHaveLength(1);
    expect(conversation.created_by).toBe(owners[0]!.user_id);

    const messages = must(
      await admin
        .from("chat_messages")
        .select("id, content, reply_to_message_id")
        .eq("conversation_id", group)
        .eq("message_type", "text"),
    ) as { id: string; content: string; reply_to_message_id: string | null }[];
    expect(messages).toEqual([
      { id: reply, content: "resposta que fica", reply_to_message_id: null },
    ]);
    await send(other, "o grupo segue funcionando");

    const direct = must(
      await admin.from("chat_conversations").select("id").in("id", [openedByLeaver, openedByOther]),
    );
    expect(direct).toHaveLength(0);
    const notices = must(
      await admin.from("notifications").select("id").eq("recipient_id", stays.id).eq("title", "Mensagem de quem saiu"),
    );
    expect(notices).toHaveLength(0);

    const orphanList = await stays.client.rpc("list_orphan_chat_attachments", {});
    expect(orphanList.error).not.toBeNull();
    must(await admin.rpc("list_orphan_chat_attachments", {}));
  });

  it("enforces B1 same-conversation reply_to_message_id and B2 edit_chat_message window/author/block rules", async () => {
    const actor1 = await createSignedInActor("b12a");
    const actor2 = await createSignedInActor("b12b");
    const actor3 = await createSignedInActor("b12c");

    // Amizades aceitas: actor1 <-> actor2 e actor1 <-> actor3
    await admin.from("friendships").insert([
      {
        requester_id: actor1.id,
        addressee_id: actor2.id,
        status: "accepted",
        accepted_at: new Date().toISOString(),
      },
      {
        requester_id: actor1.id,
        addressee_id: actor3.id,
        status: "accepted",
        accepted_at: new Date().toISOString(),
      },
    ]);

    const { data: conv12, error: conv12Err } = await actor1.client.rpc(
      "get_or_create_direct_conversation",
      { p_friend_id: actor2.id },
    );
    expect(conv12Err).toBeNull();
    const { data: conv13, error: conv13Err } = await actor1.client.rpc(
      "get_or_create_direct_conversation",
      { p_friend_id: actor3.id },
    );
    expect(conv13Err).toBeNull();

    // Mensagem original na conv12 e outra na conv13
    const { data: msg12, error: msg12Err } = await actor1.client
      .from("chat_messages")
      .insert({
        conversation_id: conv12,
        sender_id: actor1.id,
        message_type: "text",
        content: "Mensagem original 12",
      })
      .select("*")
      .single();
    expect(msg12Err).toBeNull();

    const { data: msg13, error: msg13Err } = await actor1.client
      .from("chat_messages")
      .insert({
        conversation_id: conv13,
        sender_id: actor1.id,
        message_type: "text",
        content: "Mensagem original 13",
      })
      .select("*")
      .single();
    expect(msg13Err).toBeNull();

    // B1: responder mensagem da mesma conversa funciona
    const { data: validReply, error: validReplyErr } = await actor2.client
      .from("chat_messages")
      .insert({
        conversation_id: conv12,
        sender_id: actor2.id,
        message_type: "text",
        content: "Resposta válida",
        reply_to_message_id: msg12!.id,
      })
      .select("*")
      .single();
    expect(validReplyErr).toBeNull();
    expect(validReply?.reply_to_message_id).toBe(msg12!.id);

    // B1: responder mensagem de OUTRA conversa é rejeitado pelo banco
    const { error: crossConvReplyErr } = await actor1.client
      .from("chat_messages")
      .insert({
        conversation_id: conv12,
        sender_id: actor1.id,
        message_type: "text",
        content: "Tentativa cross-conversation",
        reply_to_message_id: msg13!.id,
      });
    expect(crossConvReplyErr).not.toBeNull();

    // Data e estado da mensagem são do servidor, não do aparelho
    const { data: forgedRow, error: forgedErr } = await actor1.client
      .from("chat_messages")
      .insert({
        conversation_id: conv12,
        sender_id: actor1.id,
        message_type: "text",
        content: "Mensagem do futuro",
        created_at: "2100-01-01T00:00:00Z",
        deleted_at: "2100-01-01T00:00:00Z",
      })
      .select("created_at, deleted_at")
      .single();
    expect(forgedErr).toBeNull();
    expect(new Date(forgedRow!.created_at).getUTCFullYear()).toBeLessThan(2100);
    expect(forgedRow!.deleted_at).toBeNull();

    // B2: UPDATE direto de conteúdo continua bloqueado
    const { error: directUpdateErr } = await actor1.client
      .from("chat_messages")
      .update({ content: "Forjado via UPDATE" })
      .eq("id", msg12!.id);
    expect(directUpdateErr).not.toBeNull();

    // B2: autor edita via RPC dentro da janela de 15 min -> sucesso + edited_at preenchido
    const { data: editedRow, error: editOkErr } = await actor1.client.rpc(
      "edit_chat_message",
      { p_message_id: msg12!.id, p_content: "Mensagem editada com sucesso" },
    );
    expect(editOkErr).toBeNull();
    expect(editedRow?.content).toBe("Mensagem editada com sucesso");
    expect(editedRow?.edited_at).toBeTruthy();

    // B2: outro usuário tentando editar mensagem alheia falha
    const { error: foreignEditErr } = await actor2.client.rpc(
      "edit_chat_message",
      { p_message_id: msg12!.id, p_content: "Tentativa de terceiros" },
    );
    expect(foreignEditErr).not.toBeNull();

    // B2: edição fora da janela de 15 minutos falha (insere com created_at retroativo pois UPDATE em created_at é bloqueado pelo trigger)
    const oldTimestamp = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    const { data: oldMsg, error: oldMsgErr } = await admin
      .from("chat_messages")
      .insert({
        conversation_id: msg13!.conversation_id,
        sender_id: actor1.id,
        message_type: "text",
        content: "Mensagem antiga fora da janela",
        created_at: oldTimestamp,
      })
      .select("id")
      .single();
    expect(oldMsgErr).toBeNull();
    const { error: expiredEditErr } = await actor1.client.rpc(
      "edit_chat_message",
      { p_message_id: oldMsg!.id, p_content: "Editado tarde demais" },
    );
    expect(expiredEditErr).not.toBeNull();

    // B2: bloqueio bilateral impede edição
    await actor2.client.from("user_blocks").insert({
      blocker_id: actor2.id,
      blocked_id: actor1.id,
      reason: "Teste B2 bloqueio",
    });
    const { error: blockedEditErr } = await actor1.client.rpc(
      "edit_chat_message",
      { p_message_id: msg12!.id, p_content: "Editado após bloqueio" },
    );
    expect(blockedEditErr).not.toBeNull();

    // B4: preferência send_read_receipts sincroniza em public_profiles
    const { error: prefErr } = await actor3.client
      .from("profiles")
      .update({ send_read_receipts: false })
      .eq("id", actor3.id);
    expect(prefErr).toBeNull();
    const { data: pubActor3 } = await actor1.client
      .from("public_profiles")
      .select("send_read_receipts")
      .eq("id", actor3.id)
      .single();
    expect(pubActor3?.send_read_receipts).toBe(false);
  });

  it("enforces friends-only weekly XP ranking without PII and excludes blocked users (C2)", async () => {
    const rankA = await createSignedInActor("rank_a");
    const rankB = await createSignedInActor("rank_b");
    const rankC = await createSignedInActor("rank_c");

    // Anônimo não pode consultar ranking
    const { error: anonErr } = await anon.rpc("get_friends_weekly_xp_ranking");
    expect(anonErr).not.toBeNull();

    // rankA e rankB tornam-se amigos aceitos; rankC não é amigo
    const { data: reqRow, error: reqErr } = await rankA.client
      .from("friendships")
      .insert({
        requester_id: rankA.id,
        addressee_id: rankB.id,
        status: "pending",
      })
      .select("id")
      .single();
    expect(reqErr).toBeNull();

    const { error: accErr } = await rankB.client
      .from("friendships")
      .update({ status: "accepted" })
      .eq("id", reqRow!.id);
    expect(accErr).toBeNull();

    // Registra submissões com XP na semana para os 3 usuários
    const { data: firstLesson } = await admin
      .from("lessons")
      .select("id")
      .eq("is_published", true)
      .limit(1)
      .single();
    expect(firstLesson?.id).toBeTruthy();

    await admin.from("exercise_submissions").insert([
      {
        user_id: rankA.id,
        lesson_id: firstLesson!.id,
        code: "ok",
        passed: true,
        passed_cases: 1,
        total_cases: 1,
        execution_ms: 5,
        hint_level_used: 0,
        xp_earned: 50,
      },
      {
        user_id: rankB.id,
        lesson_id: firstLesson!.id,
        code: "ok",
        passed: true,
        passed_cases: 1,
        total_cases: 1,
        execution_ms: 5,
        hint_level_used: 0,
        xp_earned: 120,
      },
      {
        user_id: rankC.id,
        lesson_id: firstLesson!.id,
        code: "ok",
        passed: true,
        passed_cases: 1,
        total_cases: 1,
        execution_ms: 5,
        hint_level_used: 0,
        xp_earned: 500,
      },
    ]);

    const { data: beforeBlock, error: rankErr } = await rankA.client.rpc(
      "get_friends_weekly_xp_ranking",
    );
    expect(rankErr).toBeNull();
    expect(Array.isArray(beforeBlock)).toBe(true);

    const idsBefore = (beforeBlock ?? []).map(
      (row: { user_id: string }) => row.user_id,
    );
    expect(idsBefore).toEqual([rankB.id, rankA.id]);
    expect(idsBefore).not.toContain(rankC.id);

    // Nenhum campo privado/e-mail exposto
    for (const row of beforeBlock ?? []) {
      expect(row).not.toHaveProperty("email");
      expect(row).not.toHaveProperty("role");
    }

    // rankB bloqueia rankA -> rankB deixa de aparecer no ranking de rankA
    const { error: blockErr } = await rankB.client.from("user_blocks").insert({
      blocker_id: rankB.id,
      blocked_id: rankA.id,
      reason: "Teste C2 bloqueio ranking",
    });
    expect(blockErr).toBeNull();

    const { data: afterBlock, error: rankAfterErr } = await rankA.client.rpc(
      "get_friends_weekly_xp_ranking",
    );
    expect(rankAfterErr).toBeNull();
    const idsAfter = (afterBlock ?? []).map(
      (row: { user_id: string }) => row.user_id,
    );
    expect(idsAfter).toEqual([rankA.id]);
    expect(idsAfter).not.toContain(rankB.id);
    expect(idsAfter).not.toContain(rankC.id);
  });

  it("isolates code_runner_rate_limits and consume_code_runner_rate_limit to service_role only", async () => {
    const runnerUser = await createSignedInActor("runner_rl");

    // anon e authenticated não podem ler nem escrever em code_runner_rate_limits
    const { error: anonSelectErr } = await anon
      .from("code_runner_rate_limits")
      .select("user_id")
      .limit(1);
    expect(anonSelectErr).not.toBeNull();

    const { error: authSelectErr } = await runnerUser.client
      .from("code_runner_rate_limits")
      .select("user_id")
      .limit(1);
    expect(authSelectErr).not.toBeNull();

    const { error: authInsertErr } = await runnerUser.client
      .from("code_runner_rate_limits")
      .insert({ user_id: runnerUser.id, request_count: 0 });
    expect(authInsertErr).not.toBeNull();

    // anon e authenticated não podem invocar consume_code_runner_rate_limit
    const { error: anonRpcErr } = await anon.rpc(
      "consume_code_runner_rate_limit",
      { p_user_id: runnerUser.id },
    );
    expect(anonRpcErr).not.toBeNull();

    const { error: authRpcErr } = await runnerUser.client.rpc(
      "consume_code_runner_rate_limit",
      { p_user_id: runnerUser.id },
    );
    expect(authRpcErr).not.toBeNull();

    // service_role (admin) consegue consumir e o cooldown bloqueia segunda chamada imediata
    const { data: firstCall, error: firstErr } = await admin.rpc(
      "consume_code_runner_rate_limit",
      {
        p_user_id: runnerUser.id,
        p_max_requests: 10,
        p_window_seconds: 60,
        p_cooldown_seconds: 3,
      },
    );
    expect(firstErr).toBeNull();
    expect(firstCall?.allowed).toBe(true);

    const { data: secondCall, error: secondErr } = await admin.rpc(
      "consume_code_runner_rate_limit",
      {
        p_user_id: runnerUser.id,
        p_max_requests: 10,
        p_window_seconds: 60,
        p_cooldown_seconds: 3,
      },
    );
    expect(secondErr).toBeNull();
    expect(secondCall?.allowed).toBe(false);
    expect(secondCall?.retry_after_seconds).toBeGreaterThanOrEqual(1);
  });

  it("enforces RLS, RPCs, bilateral block, and private Realtime auth for project collaboration", async () => {
    const owner = await createSignedInActor("collab_owner");
    const friend = await createSignedInActor("collab_friend");
    const stranger = await createSignedInActor("collab_stranger");

    // Cria amizade aceita entre owner e friend (stranger não é amigo)
    const { error: friendErr } = await admin.from("friendships").insert({
      requester_id: owner.id,
      addressee_id: friend.id,
      status: "accepted",
      accepted_at: new Date().toISOString(),
    });
    expect(friendErr).toBeNull();

    // Owner cria projeto privado
    const { data: project, error: projErr } = await owner.client
      .from("sandbox_projects")
      .insert({
        user_id: owner.id,
        title: "Projeto Pair Programming",
        primary_language: "javascript",
        runtime_target: "client_iframe",
        source_code: "console.log('collab');",
        visibility: "private",
        version: 1,
      })
      .select("*")
      .single();
    expect(projErr).toBeNull();
    expect(project).not.toBeNull();
    const projectId = project!.id as string;

    // 1. Escrita direta em sandbox_project_collaborators bloqueada
    const { error: directInsertErr } = await owner.client
      .from("sandbox_project_collaborators")
      .insert({
        project_id: projectId,
        owner_id: owner.id,
        collaborator_id: friend.id,
        status: "accepted",
      });
    expect(directInsertErr).not.toBeNull();

    // 2. Owner não pode convidar stranger (não-amigo)
    const { error: strangerInviteErr } = await owner.client.rpc(
      "invite_project_collaborator",
      { p_project_id: projectId, p_friend_id: stranger.id },
    );
    expect(strangerInviteErr).not.toBeNull();

    // 3. Owner convida friend -> sucesso (pending)
    const { data: inviteRow, error: inviteErr } = await owner.client.rpc(
      "invite_project_collaborator",
      { p_project_id: projectId, p_friend_id: friend.id },
    );
    expect(inviteErr).toBeNull();
    expect(inviteRow?.status).toBe("pending");

    // Antes de aceitar, friend e stranger não podem colaborar nem ler projeto privado
    const { data: canBefore } = await friend.client.rpc(
      "can_collaborate_on_project",
      { p_project_id: projectId },
    );
    expect(canBefore).toBe(false);

    // 4. Friend aceita convite -> pode ler sandbox_projects e colaborar, mas NÃO pode dar UPDATE/DELETE
    const { data: acceptedRow, error: acceptErr } = await friend.client.rpc(
      "respond_project_collaborator_invite",
      { p_project_id: projectId, p_accept: true },
    );
    expect(acceptErr).toBeNull();
    expect(acceptedRow?.status).toBe("accepted");

    const { data: canAfter } = await friend.client.rpc(
      "can_collaborate_on_project",
      { p_project_id: projectId },
    );
    expect(canAfter).toBe(true);

    const { data: strangerCan } = await stranger.client.rpc(
      "can_collaborate_on_project",
      { p_project_id: projectId },
    );
    expect(strangerCan).toBe(false);

    // Friend consegue ler projeto privado
    const { data: readByFriend, error: readFriendErr } = await friend.client
      .from("sandbox_projects")
      .select("id, title")
      .eq("id", projectId)
      .maybeSingle();
    expect(readFriendErr).toBeNull();
    expect(readByFriend?.id).toBe(projectId);

    // Stranger NÃO consegue ler projeto privado
    const { data: readByStranger } = await stranger.client
      .from("sandbox_projects")
      .select("id")
      .eq("id", projectId)
      .maybeSingle();
    expect(readByStranger).toBeNull();

    // Friend NÃO consegue dar UPDATE em sandbox_projects
    const { data: updateByFriend } = await friend.client
      .from("sandbox_projects")
      .update({ title: "Hackeado" })
      .eq("id", projectId)
      .select("id");
    expect(updateByFriend ?? []).toHaveLength(0);

    // 5. Canal Realtime privado `codit:collab:<projectId>` bloqueia stranger
    const strangerChannel = stranger.client.channel(
      `codit:collab:${projectId}`,
      {
        config: { private: true },
      },
    );
    const strangerSubStatus = await new Promise<string>((resolve) => {
      const timeout = setTimeout(() => resolve("TIMEOUT"), 4000);
      strangerChannel.subscribe((status) => {
        if (
          status === "SUBSCRIBED" ||
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          clearTimeout(timeout);
          resolve(status);
        }
      });
    });
    await strangerChannel.unsubscribe();
    expect(strangerSubStatus).not.toBe("SUBSCRIBED");

    // 6. Bloqueio bilateral revoga colaboração automaticamente e corta acesso
    const { error: blockErr } = await friend.client.from("user_blocks").insert({
      blocker_id: friend.id,
      blocked_id: owner.id,
      reason: "Teste revogação collab",
    });
    expect(blockErr).toBeNull();

    const { data: canAfterBlock } = await friend.client.rpc(
      "can_collaborate_on_project",
      { p_project_id: projectId },
    );
    expect(canAfterBlock).toBe(false);

    const { data: readAfterBlock } = await friend.client
      .from("sandbox_projects")
      .select("id")
      .eq("id", projectId)
      .maybeSingle();
    expect(readAfterBlock).toBeNull();
  });

  it("enforces RLS on lesson_reviews & daily_challenge_completions, SM-2 scheduling and single daily XP credit (Épico 4)", async () => {
    const learnerA = await createSignedInActor("sr_a");
    const learnerB = await createSignedInActor("sr_b");

    // 1. Anônimo não acessa RPCs de revisão nem desafio diário
    const { error: anonDailyErr } = await anon.rpc("get_daily_challenge");
    expect(anonDailyErr).not.toBeNull();

    const { data: publishedLesson } = await admin
      .from("lessons")
      .select("id, test_cases")
      .eq("is_published", true)
      .limit(1)
      .single();
    expect(publishedLesson?.id).toBeTruthy();

    const lessonId = publishedLesson!.id;
    const totalCases = Array.isArray(publishedLesson!.test_cases)
      ? publishedLesson!.test_cases.length
      : 0;

    // 2. Escrita direta em lesson_reviews e daily_challenge_completions é bloqueada
    const { error: directReviewInsertErr } = await learnerA.client
      .from("lesson_reviews")
      .insert({
        user_id: learnerA.id,
        lesson_id: lessonId,
        next_review_at: new Date().toISOString(),
      });
    expect(directReviewInsertErr).not.toBeNull();

    const { error: directDailyInsertErr } = await learnerA.client
      .from("daily_challenge_completions")
      .insert({
        user_id: learnerA.id,
        challenge_date: new Date().toISOString().slice(0, 10),
        lesson_id: lessonId,
        xp_bonus: 99,
      });
    expect(directDailyInsertErr).not.toBeNull();

    // 3. Agendamento SM-2 com datas controladas: erro agenda antes, dica 3 conta como acerto fraco, acerto limpo agenda depois
    const baseIso = "2026-12-03T12:00:00.000Z";
    const { data: failReview, error: failErr } = await learnerA.client.rpc(
      "schedule_lesson_review",
      {
        p_lesson_id: lessonId,
        p_passed: false,
        p_hint_level_used: 0,
        p_reviewed_at: baseIso,
      },
    );
    expect(failErr).toBeNull();
    expect(failReview.last_quality).toBe(1);
    expect(failReview.repetitions).toBe(0);
    expect(Date.parse(failReview.next_review_at)).toBe(
      Date.parse("2026-12-04T00:00:00.000Z"),
    );

    const { data: weakPassReview, error: weakErr } = await learnerA.client.rpc(
      "schedule_lesson_review",
      {
        p_lesson_id: lessonId,
        p_passed: true,
        p_hint_level_used: 3,
        p_reviewed_at: baseIso,
      },
    );
    expect(weakErr).toBeNull();
    expect(weakPassReview.last_quality).toBe(3);
    expect(weakPassReview.interval_days).toBe(1);

    const { data: cleanPassReview, error: cleanErr } =
      await learnerA.client.rpc("schedule_lesson_review", {
        p_lesson_id: lessonId,
        p_passed: true,
        p_hint_level_used: 0,
        p_reviewed_at: baseIso,
      });
    expect(cleanErr).toBeNull();
    expect(cleanPassReview.last_quality).toBe(5);
    expect(Date.parse(cleanPassReview.next_review_at)).toBeGreaterThan(
      Date.parse(weakPassReview.next_review_at),
    );

    // 4. Isolamento RLS: learnerB não vê revisões de learnerA
    const { data: reviewsSeenByB } = await learnerB.client
      .from("lesson_reviews")
      .select("lesson_id")
      .eq("user_id", learnerA.id);
    expect(reviewsSeenByB ?? []).toHaveLength(0);

    // 5. Desafio diário determinístico + crédito de XP limitado a 1x/dia
    const { data: daily1, error: dailyErr1 } = await learnerA.client.rpc(
      "get_daily_challenge",
    );
    expect(dailyErr1).toBeNull();
    expect(daily1?.lesson?.id).toBeTruthy();
    const { data: studyDay } = await learnerA.client.rpc("study_day");
    expect(daily1?.challenge_date).toBe(studyDay);

    const dailyLessonId = daily1.lesson.id as string;
    const dailyTotalCases = Array.isArray(daily1.lesson.test_cases)
      ? daily1.lesson.test_cases.length
      : totalCases;

    const { data: firstClaim, error: claimErr1 } = await learnerA.client.rpc(
      "complete_daily_challenge",
      {
        p_lesson_id: dailyLessonId,
        p_code: "function solucaoValida() { return true; }",
        p_passed: true,
        p_passed_cases: dailyTotalCases,
        p_total_cases: dailyTotalCases,
        p_execution_ms: 15,
        p_hint_level_used: 0,
        p_failed_case_ids: [],
      },
    );
    expect(claimErr1).toBeNull();
    expect(firstClaim.already_claimed).toBe(false);
    expect(firstClaim.xp_earned).toBe(25);
    expect(firstClaim.current_streak).toBeGreaterThanOrEqual(1);
    expect(firstClaim.badges).toContain("daily_challenger");

    // 2ª chamada no mesmo dia NÃO pode creditar XP novamente
    const { data: secondClaim, error: claimErr2 } = await learnerA.client.rpc(
      "complete_daily_challenge",
      {
        p_lesson_id: dailyLessonId,
        p_code: "function solucaoValida() { return true; }",
        p_passed: true,
        p_passed_cases: dailyTotalCases,
        p_total_cases: dailyTotalCases,
        p_execution_ms: 10,
        p_hint_level_used: 0,
        p_failed_case_ids: [],
      },
    );
    expect(claimErr2).toBeNull();
    expect(secondClaim.already_claimed).toBe(true);
    expect(secondClaim.xp_earned).toBe(0);
    expect(secondClaim.xp_total).toBe(firstClaim.xp_total);

    // 6. learnerB não lê daily_challenge_completions de learnerA e não forja xp_total em profiles
    const { data: dailySeenByB } = await learnerB.client
      .from("daily_challenge_completions")
      .select("lesson_id")
      .eq("user_id", learnerA.id);
    expect(dailySeenByB ?? []).toHaveLength(0);

    const { error: xpForgeErr } = await learnerA.client
      .from("profiles")
      .update({ xp_total: 999999 })
      .eq("id", learnerA.id);
    expect(xpForgeErr).not.toBeNull();
  });

  it("enforces voice message RLS, chat-attachments Storage policies, 5 MB limit, bilateral block and delete own", async () => {
    const sender = await createSignedInActor("voice_sender");
    const friend = await createSignedInActor("voice_friend");
    const outsider = await createSignedInActor("voice_outsider");

    // Amizade aceita entre sender e friend
    const { error: friendErr } = await admin.from("friendships").insert({
      requester_id: sender.id,
      addressee_id: friend.id,
      status: "accepted",
      accepted_at: new Date().toISOString(),
    });
    expect(friendErr).toBeNull();

    const { data: convId, error: convErr } = await sender.client.rpc(
      "get_or_create_direct_conversation",
      { p_friend_id: friend.id },
    );
    expect(convErr).toBeNull();
    expect(typeof convId).toBe("string");

    const validPath = `${convId}/${sender.id}/voice-note-1.webm`;
    const smallAudio = new Blob([new Uint8Array(1024)], { type: "audio/webm" });

    // 1. Membro autorizado faz upload de áudio válido
    const { error: uploadOkErr } = await sender.client.storage
      .from("chat-attachments")
      .upload(validPath, smallAudio, { contentType: "audio/webm" });
    expect(uploadOkErr).toBeNull();

    // 2. Upload acima de 5 MB é rejeitado pelo bucket/Storage
    const oversizedPath = `${convId}/${sender.id}/too-big.webm`;
    const oversizedAudio = new Blob([new Uint8Array(5 * 1024 * 1024 + 64)], {
      type: "audio/webm",
    });
    const { error: uploadBigErr } = await sender.client.storage
      .from("chat-attachments")
      .upload(oversizedPath, oversizedAudio, { contentType: "audio/webm" });
    expect(uploadBigErr).not.toBeNull();

    // 3. Extensão/MIME não permitidos são rejeitados
    const { error: uploadBadMimeErr } = await sender.client.storage
      .from("chat-attachments")
      .upload(
        `${convId}/${sender.id}/evil.html`,
        new Blob(["<script>alert(1)</script>"], { type: "text/html" }),
        { contentType: "text/html" },
      );
    expect(uploadBadMimeErr).not.toBeNull();

    // 4. Terceiro não-membro não pode subir nem gerar URL assinada do anexo
    const { error: outsiderUploadErr } = await outsider.client.storage
      .from("chat-attachments")
      .upload(`${convId}/${outsider.id}/intruder.webm`, smallAudio, {
        contentType: "audio/webm",
      });
    expect(outsiderUploadErr).not.toBeNull();

    const { data: outsiderSigned, error: outsiderSignErr } =
      await outsider.client.storage
        .from("chat-attachments")
        .createSignedUrl(validPath, 60);
    expect(outsiderSignErr !== null || !outsiderSigned?.signedUrl).toBe(true);

    // 5. Amigo membro consegue gerar URL assinada
    const { data: friendSigned, error: friendSignErr } =
      await friend.client.storage
        .from("chat-attachments")
        .createSignedUrl(validPath, 60);
    expect(friendSignErr).toBeNull();
    expect(friendSigned?.signedUrl).toBeTruthy();

    // 6. Envio de mensagem message_type = 'audio' e soft-delete com remoção do Storage
    const { data: audioMsg, error: msgInsertErr } = await sender.client
      .from("chat_messages")
      .insert({
        conversation_id: convId,
        sender_id: sender.id,
        message_type: "audio",
        content: "Mensagem de voz (0:04)",
        metadata_json: {
          storage_path: validPath,
          mime_type: "audio/webm",
          file_size: 1024,
          duration_ms: 4000,
          waveform: [20, 45, 70, 35],
        },
      })
      .select("*")
      .single();
    expect(msgInsertErr).toBeNull();
    expect(audioMsg?.message_type).toBe("audio");

    // Amigo NÃO pode deletar arquivo de sender no Storage
    const { data: friendDelData } = await friend.client.storage
      .from("chat-attachments")
      .remove([validPath]);
    expect(friendDelData ?? []).toHaveLength(0);

    // Autor faz soft-delete (redação automática) e remove seu próprio objeto no Storage
    const { data: deletedMsg, error: softDelErr } = await sender.client
      .from("chat_messages")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", audioMsg!.id)
      .select("content, metadata_json, deleted_at")
      .single();
    expect(softDelErr).toBeNull();
    expect(deletedMsg?.content).toBe("[Mensagem removida]");
    expect(deletedMsg?.metadata_json).toEqual({});

    const { data: ownDelData, error: ownDelErr } = await sender.client.storage
      .from("chat-attachments")
      .remove([validPath]);
    expect(ownDelErr).toBeNull();
    expect((ownDelData ?? []).length).toBeGreaterThanOrEqual(1);

    // 7. Bloqueio bilateral impede novo upload no bucket para a DM
    const { error: blockErr } = await friend.client
      .from("user_blocks")
      .insert({ blocker_id: friend.id, blocked_id: sender.id });
    expect(blockErr).toBeNull();

    const { error: blockedUploadErr } = await sender.client.storage
      .from("chat-attachments")
      .upload(`${convId}/${sender.id}/after-block.webm`, smallAudio, {
        contentType: "audio/webm",
      });
    expect(blockedUploadErr).not.toBeNull();
  });

  it("enforces RLS and CHECK constraint on profiles.preferred_locale", async () => {
    const owner = await createSignedInActor("i18n_owner");
    const other = await createSignedInActor("i18n_other");

    // Dono lê valor padrão 'system' e atualiza para 'en' e 'pt-BR'
    const { data: initialRow, error: readErr } = await owner.client
      .from("profiles")
      .select("preferred_locale")
      .eq("id", owner.id)
      .single();
    expect(readErr).toBeNull();
    expect(initialRow?.preferred_locale).toBe("system");

    const { error: updateEnErr } = await owner.client
      .from("profiles")
      .update({ preferred_locale: "en" })
      .eq("id", owner.id);
    expect(updateEnErr).toBeNull();

    const { data: afterEn } = await owner.client
      .from("profiles")
      .select("preferred_locale")
      .eq("id", owner.id)
      .single();
    expect(afterEn?.preferred_locale).toBe("en");

    // Valor fora da allowlist é rejeitado pela constraint CHECK
    const { error: invalidLocaleErr } = await owner.client
      .from("profiles")
      .update({ preferred_locale: "fr" })
      .eq("id", owner.id);
    expect(invalidLocaleErr).not.toBeNull();

    // Outro usuário não consegue alterar preferred_locale do dono
    await other.client
      .from("profiles")
      .update({ preferred_locale: "pt-BR" })
      .eq("id", owner.id);

    const { data: afterOtherAttempt } = await owner.client
      .from("profiles")
      .select("preferred_locale")
      .eq("id", owner.id)
      .single();
    expect(afterOtherAttempt?.preferred_locale).toBe("en");
  });

  it("enforces immutability, owner isolation, idempotency, export, and deletion on privacy_consents", async () => {
    const alice = await createSignedInActor("consent_alice");
    const bob = await createSignedInActor("consent_bob");

    // 1. Alice registra consentimento via RPC e atualiza profiles
    const { data: firstConsent, error: firstErr } = await alice.client.rpc(
      "record_privacy_consent",
      {
        p_version: "2026-11",
        p_channel: "google_oauth",
        p_document_type: "privacy_and_terms",
        p_app_version: "0.1.28",
      },
    );
    expect(firstErr).toBeNull();
    expect(firstConsent?.user_id).toBe(alice.id);
    expect(firstConsent?.document_version).toBe("2026-11");
    expect(firstConsent?.channel).toBe("google_oauth");

    // 2. Segunda chamada com mesma versão é idempotente (mantém exatamente 1 registro)
    const { data: dupConsent, error: dupErr } = await alice.client.rpc(
      "record_privacy_consent",
      {
        p_version: "2026-11",
        p_channel: "reacceptance",
        p_document_type: "privacy_and_terms",
        p_app_version: "0.1.28",
      },
    );
    expect(dupErr).toBeNull();
    expect(dupConsent?.id).toBe(firstConsent?.id);

    const { data: aliceRows } = await alice.client
      .from("privacy_consents")
      .select("*")
      .eq("user_id", alice.id);
    expect(aliceRows?.length).toBe(1);

    // 3. profiles.terms_accepted_at e privacy_version foram atualizados
    const { data: aliceProfile } = await alice.client
      .from("profiles")
      .select("terms_accepted_at, privacy_version")
      .eq("id", alice.id)
      .single();
    expect(aliceProfile?.terms_accepted_at).toBeTruthy();
    expect(aliceProfile?.privacy_version).toBe("2026-11");

    // 4. Bob não consegue ler registros de Alice
    const { data: bobReadAlice } = await bob.client
      .from("privacy_consents")
      .select("*")
      .eq("user_id", alice.id);
    expect(bobReadAlice ?? []).toHaveLength(0);

    // 5. Inserção, edição e exclusão diretas na tabela são bloqueadas
    const { error: directInsertSelfErr } = await alice.client
      .from("privacy_consents")
      .insert({
        user_id: alice.id,
        document_version: "2027-01",
        channel: "reacceptance",
      });
    expect(directInsertSelfErr).not.toBeNull();

    const { error: directInsertOtherErr } = await bob.client
      .from("privacy_consents")
      .insert({
        user_id: alice.id,
        document_version: "2027-02",
        channel: "reacceptance",
      });
    expect(directInsertOtherErr).not.toBeNull();

    const { error: directUpdateErr } = await alice.client
      .from("privacy_consents")
      .update({ document_version: "9999-99" } as never)
      .eq("id", firstConsent!.id);
    expect(directUpdateErr).not.toBeNull();

    const { error: directDeleteErr } = await alice.client
      .from("privacy_consents")
      .delete()
      .eq("id", firstConsent!.id);
    expect(directDeleteErr).not.toBeNull();

    // 6. Exportação LGPD inclui privacy_consents
    const { data: exported, error: exportErr } = await alice.client.rpc(
      "export_my_account_data",
    );
    expect(exportErr).toBeNull();
    const exportedConsents = (exported as { privacy_consents?: unknown[] })
      ?.privacy_consents;
    expect(Array.isArray(exportedConsents)).toBe(true);
    expect(exportedConsents?.length).toBe(1);

    // 7. Nova versão gera 2º registro e atualiza profiles.privacy_version
    const { data: secondConsent, error: secondErr } = await alice.client.rpc(
      "record_privacy_consent",
      {
        p_version: "2027-01",
        p_channel: "reacceptance",
        p_document_type: "privacy_and_terms",
        p_app_version: "0.1.28",
      },
    );
    expect(secondErr).toBeNull();
    expect(secondConsent?.document_version).toBe("2027-01");

    const { data: aliceAfterUpdate } = await alice.client
      .from("privacy_consents")
      .select("id")
      .eq("user_id", alice.id);
    expect(aliceAfterUpdate?.length).toBe(2);
  });

  it("enforces profile-media storage RLS, update_profile_customization RPC, direct-update lock, public sync, and delete_my_account cleanup", async () => {
    const owner = await createSignedInActor("pmedia_owner");
    const intruder = await createSignedInActor("pmedia_intruder");

    const tinyPng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
      0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
      0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ]);

    const ownAvatarPath = `${owner.id}/avatar-rls1.png`;
    const ownBannerPath = `${owner.id}/banner-rls1.png`;

    // 1. Upload válido na própria pasta funciona
    const { error: uploadOkErr } = await owner.client.storage
      .from("profile-media")
      .upload(ownAvatarPath, tinyPng, { contentType: "image/png" });
    expect(uploadOkErr).toBeNull();

    const { error: bannerOkErr } = await owner.client.storage
      .from("profile-media")
      .upload(ownBannerPath, tinyPng, { contentType: "image/png" });
    expect(bannerOkErr).toBeNull();

    // 2. Upload de SVG é rejeitado pelo bucket/política
    const { error: svgErr } = await owner.client.storage
      .from("profile-media")
      .upload(
        `${owner.id}/avatar-bad.svg`,
        new TextEncoder().encode("<svg/>"),
        { contentType: "image/svg+xml" },
      );
    expect(svgErr).not.toBeNull();

    // 3. Outro usuário NÃO pode gravar na pasta do owner
    const { error: foreignUploadErr } = await intruder.client.storage
      .from("profile-media")
      .upload(`${owner.id}/avatar-hack.png`, tinyPng, {
        contentType: "image/png",
      });
    expect(foreignUploadErr).not.toBeNull();

    // 4. UPDATE direto nos novos campos de personalização é bloqueado pelo trigger
    const { error: directUpdateErr } = await owner.client
      .from("profiles")
      .update({ profile_font: "lora" } as never)
      .eq("id", owner.id);
    expect(directUpdateErr).not.toBeNull();

    // 5. RPC rejeita caminho de outra pasta, fonte fora da lista e opacidade fora de 0..1
    const { error: rpcForeignPathErr } = await owner.client.rpc(
      "update_profile_customization",
      {
        p_avatar_path: `${intruder.id}/avatar-stolen.png`,
        p_background_opacity: 0.3,
        p_profile_font: "lora",
      },
    );
    expect(rpcForeignPathErr).not.toBeNull();

    const { error: rpcBadFontErr } = await owner.client.rpc(
      "update_profile_customization",
      {
        p_avatar_path: ownAvatarPath,
        p_background_opacity: 0.3,
        p_profile_font: "comic_sans" as never,
      },
    );
    expect(rpcBadFontErr).not.toBeNull();

    const { error: rpcBadOpacityErr } = await owner.client.rpc(
      "update_profile_customization",
      {
        p_avatar_path: ownAvatarPath,
        p_background_opacity: 1.5,
        p_profile_font: "lora",
      },
    );
    expect(rpcBadOpacityErr).not.toBeNull();

    // 6. RPC válida salva e sincroniza com public_profiles e export_my_account_data
    const { data: updatedProfile, error: rpcOkErr } = await owner.client.rpc(
      "update_profile_customization",
      {
        p_avatar_path: ownAvatarPath,
        p_banner_path: ownBannerPath,
        p_background_path: null,
        p_background_preset: "blueprint_grid",
        p_background_opacity: 0.65,
        p_profile_font: "space_grotesk",
      },
    );
    expect(rpcOkErr).toBeNull();
    expect(updatedProfile?.avatar_path).toBe(ownAvatarPath);
    expect(updatedProfile?.banner_path).toBe(ownBannerPath);
    expect(updatedProfile?.profile_font).toBe("space_grotesk");

    const { data: pubRow } = await intruder.client
      .from("public_profiles")
      .select(
        "avatar_path, banner_path, background_preset, background_opacity, profile_font",
      )
      .eq("id", owner.id)
      .single();
    expect(pubRow?.avatar_path).toBe(ownAvatarPath);
    expect(pubRow?.banner_path).toBe(ownBannerPath);
    expect(pubRow?.background_preset).toBe("blueprint_grid");
    expect(Number(pubRow?.background_opacity)).toBeCloseTo(0.65);
    expect(pubRow?.profile_font).toBe("space_grotesk");

    const { data: exported, error: exportErr } = await owner.client.rpc(
      "export_my_account_data",
    );
    expect(exportErr).toBeNull();
    const exportedMedia = (
      exported as { profile_media?: Record<string, unknown> }
    )?.profile_media;
    expect(exportedMedia?.avatar_path).toBe(ownAvatarPath);
    expect(exportedMedia?.profile_font).toBe("space_grotesk");

    // 7. Excluir conta remove os arquivos do bucket profile-media
    const { data: ownerProf } = await admin
      .from("profiles")
      .select("username")
      .eq("id", owner.id)
      .single();
    const { error: removeMediaErr } = await owner.client.storage
      .from("profile-media")
      .remove([ownAvatarPath, ownBannerPath]);
    expect(removeMediaErr).toBeNull();
    const { error: deleteErr } = await owner.client.rpc("delete_my_account", {
      p_confirm_username: ownerProf!.username,
    });
    expect(deleteErr).toBeNull();

    const { data: remainingFiles } = await admin.storage
      .from("profile-media")
      .list(owner.id);
    expect(remainingFiles ?? []).toHaveLength(0);
  });

  it("enforces classroom isolation: join by code, owner-only progress, no direct writes (turmas)", async () => {
    const { data: classroomId, error: createError } = await userA.client.rpc(
      "create_classroom",
      { p_name: "Turma RLS" },
    );
    expect(createError).toBeNull();
    expect(classroomId).toBeTruthy();

    // Escrita direta é negada para qualquer usuário autenticado
    const { error: directInsert } = await userB.client.from("classrooms").insert({
      owner_id: userB.id,
      name: "Direta",
      invite_code: "DIRETA01",
    });
    expect(directInsert).not.toBeNull();

    // Quem não participa não enxerga a turma nem seu progresso
    const { data: cSees } = await userC.client
      .from("classrooms")
      .select("id")
      .eq("id", classroomId as string);
    expect(cSees ?? []).toHaveLength(0);

    const { error: cProgress } = await userC.client.rpc("get_classroom_progress", {
      p_classroom_id: classroomId as string,
    });
    expect(cProgress).not.toBeNull();

    // Código inválido falha; código válido entra e passa a enxergar a turma
    const { data: mine } = await userA.client.rpc("list_my_classrooms");
    const code = (mine as Array<{ id: string; invite_code: string | null }>).find(
      (row) => row.id === classroomId,
    )?.invite_code;
    expect(code).toMatch(/^[A-Z0-9]{8}$/);

    // Código inválido não revela nada: retorna NULL (e conta para o limite de tentativas).
    const { data: badJoin, error: badCode } = await userB.client.rpc(
      "join_classroom",
      { p_code: "00000000" },
    );
    expect(badCode).toBeNull();
    expect(badJoin).toBeNull();

    const { error: joinError } = await userB.client.rpc("join_classroom", {
      p_code: code,
    });
    expect(joinError).toBeNull();

    const { data: bSees } = await userB.client
      .from("classrooms")
      .select("id")
      .eq("id", classroomId as string);
    expect(bSees ?? []).toHaveLength(1);

    // Aluno não vê o código de convite nem o progresso; dono vê o progresso
    const { data: bList } = await userB.client.rpc("list_my_classrooms");
    const bRow = (bList as Array<{ id: string; invite_code: string | null }>).find(
      (row) => row.id === classroomId,
    );
    expect(bRow?.invite_code).toBeNull();

    const { error: bProgress } = await userB.client.rpc("get_classroom_progress", {
      p_classroom_id: classroomId as string,
    });
    expect(bProgress).not.toBeNull();

    const { data: ownerProgress, error: ownerProgressError } =
      await userA.client.rpc("get_classroom_progress", {
        p_classroom_id: classroomId as string,
      });
    expect(ownerProgressError).toBeNull();
    expect((ownerProgress as Array<{ user_id: string }>).map((r) => r.user_id)).toEqual([
      userB.id,
    ]);

    // Aluno não atribui trilhas nem exclui a turma
    const { error: bDelete } = await userB.client.rpc("delete_classroom", {
      p_classroom_id: classroomId as string,
    });
    expect(bDelete).not.toBeNull();
  });

  it("restricts moderation queue and lesson authoring RPCs to staff (is_staff)", async () => {
    const { error: reportsError } = await userA.client.rpc(
      "admin_list_moderation_reports",
      { p_status: null, p_limit: 10 },
    );
    expect(reportsError).not.toBeNull();

    const { error: resolveError } = await userA.client.rpc(
      "admin_resolve_moderation_report",
      {
        p_report_id: "00000000-0000-4000-8000-000000000000",
        p_status: "resolved",
        p_note: null,
      },
    );
    expect(resolveError).not.toBeNull();

    const { error: lessonsError } = await userA.client.rpc("admin_list_lessons", {
      p_track_id: null,
    });
    expect(lessonsError).not.toBeNull();

    const { error: upsertError } = await userA.client.rpc("admin_upsert_lesson", {
      p_id: null,
      p_track_id: "00000000-0000-4000-8000-000000000000",
      p_slug: "tentativa-idor",
      p_title: "Tentativa",
      p_summary: "",
      p_content_md: "",
      p_starter_code: "",
      p_solution_code: "",
      p_language: "javascript",
      p_order_index: 1,
      p_xp_reward: 10,
      p_estimated_minutes: 5,
      p_hints: [],
      p_test_cases: [],
      p_assertions: [],
      p_is_published: false,
    });
    expect(upsertError).not.toBeNull();
  });

  it("allows only active members to pin messages and blocks direct conversation updates", async () => {
    // Remove o bloqueio criado em testes anteriores e garante amizade aceita
    // (idempotente: ignora conflito se já existir).
    await admin
      .from("user_blocks")
      .delete()
      .or(
        `and(blocker_id.eq.${userA.id},blocked_id.eq.${userB.id}),and(blocker_id.eq.${userB.id},blocked_id.eq.${userA.id})`,
      );
    await admin.from("friendships").insert({
      requester_id: userA.id,
      addressee_id: userB.id,
      status: "accepted",
    });

    const { data: conversationId, error: dmError } = await userA.client.rpc(
      "get_or_create_direct_conversation",
      { p_friend_id: userB.id },
    );
    expect(dmError).toBeNull();
    expect(conversationId).toBeTruthy();

    const { data: message } = await userA.client
      .from("chat_messages")
      .insert({
        conversation_id: conversationId as string,
        sender_id: userA.id,
        content: "Mensagem para fixar",
        message_type: "text",
      })
      .select("id")
      .single();

    const { error: outsiderPin } = await userC.client.rpc("set_chat_pinned_message", {
      p_conversation_id: conversationId as string,
      p_message_id: message?.id ?? null,
    });
    expect(outsiderPin).not.toBeNull();

    const { error: memberPin } = await userA.client.rpc("set_chat_pinned_message", {
      p_conversation_id: conversationId as string,
      p_message_id: message?.id ?? null,
    });
    expect(memberPin).toBeNull();

    const { data: pinned } = await userB.client
      .from("chat_conversations")
      .select("pinned_message_id, pinned_preview")
      .eq("id", conversationId as string)
      .single();
    expect(pinned?.pinned_message_id).toBe(message?.id);

    const { data: directUpdate } = await userA.client
      .from("chat_conversations")
      .update({ pinned_preview: "forjado" })
      .eq("id", conversationId as string)
      .select("id");
    expect(directUpdate ?? []).toHaveLength(0);
  });

  it("exposes only public or unlisted projects to anon via get_public_project, without PII", async () => {
    const insertProject = async (visibility: string) => {
      const { data, error } = await userA.client
        .from("sandbox_projects")
        .insert({
          user_id: userA.id,
          title: `Link público ${visibility}`,
          primary_language: "javascript",
          source_code: "console.log('oi');",
          visibility,
        })
        .select("id")
        .single();
      expect(error).toBeNull();
      return data!.id as string;
    };
    const privateId = await insertProject("private");
    const friendsId = await insertProject("friends");
    const unlistedId = await insertProject("unlisted");
    const publicId = await insertProject("public_portfolio");

    for (const hiddenId of [privateId, friendsId]) {
      const { data, error } = await anon.rpc("get_public_project", { p_id: hiddenId });
      expect(error).toBeNull();
      expect(data ?? []).toHaveLength(0);
    }

    for (const visibleId of [unlistedId, publicId]) {
      const { data, error } = await anon.rpc("get_public_project", { p_id: visibleId });
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
      const row = (data as Record<string, unknown>[])[0]!;
      expect(row.id).toBe(visibleId);
      expect(row.author_id).toBe(userA.id);
      expect(Object.keys(row)).not.toContain("email");
      expect(Object.keys(row)).not.toContain("user_id");
    }

    // Unlisted continua fora do SELECT direto de anon (só a RPC expõe).
    const { data: anonDirect } = await anon
      .from("sandbox_projects")
      .select("id")
      .eq("id", unlistedId);
    expect(anonDirect ?? []).toHaveLength(0);

    await userA.client.from("sandbox_projects").update({ deleted_at: new Date().toISOString() }).eq("id", publicId);
    const { data: deleted } = await anon.rpc("get_public_project", { p_id: publicId });
    expect(deleted ?? []).toHaveLength(0);
  });

  describe("nivelamento de trilha", () => {
    const suffix = Math.random().toString(36).slice(2, 8);
    const language = "go";
    const ids: Record<"beginner" | "intermediate" | "advanced", string> = {
      beginner: "",
      intermediate: "",
      advanced: "",
    };
    const right = [0, 1, 2, 0, 1];
    const wrong = [1, 0, 0, 1, 0];

    beforeAll(async () => {
      for (const difficulty of ["beginner", "intermediate", "advanced"] as const) {
        const { data, error } = await admin
          .from("tracks")
          .insert({
            slug: `nivel-${difficulty}-${suffix}`,
            title: `Nível ${difficulty}`,
            description: "Trilha de teste",
            language,
            difficulty,
            category: "programming",
            is_published: true,
          })
          .select("id")
          .single();
        expect(error).toBeNull();
        ids[difficulty] = (data as { id: string }).id;
        const lesson = await admin.from("lessons").insert({
          track_id: ids[difficulty],
          slug: `nivel-licao-${difficulty}-${suffix}`,
          title: "Lição",
          order_index: 1,
          is_published: true,
        });
        expect(lesson.error).toBeNull();
        const questions = await admin.from("track_exam_questions").insert(
          right.map((correct_index, index) => ({
            track_id: ids[difficulty],
            position: index + 1,
            prompt: `Questão ${index + 1}`,
            options: ["a", "b", "c"],
            correct_index,
          })),
        );
        expect(questions.error).toBeNull();
      }
    });

    afterAll(async () => {
      await admin.from("tracks").delete().in("id", Object.values(ids));
    });

    async function unlocked(actor: TestActor, trackId: string) {
      const { data } = await actor.client.rpc("get_track_unlock_states");
      return (data as { track_id: string; is_unlocked: boolean; is_completed: boolean; exam_passed: boolean }[])
        .find((row) => row.track_id === trackId)!;
    }

    it("abre um nível de cada vez, sem gabarito, conclusão, XP nem certificado", async () => {
      const actor = await createSignedInActor("nivel");
      const place = (id: string, answers: number[]) =>
        actor.client.rpc("submit_track_placement", { p_track_id: id, p_answers: answers });

      const exam = await actor.client.rpc("get_track_placement", { p_track_id: ids.beginner });
      expect(exam.error).toBeNull();
      expect((exam.data as { questions: unknown[] }).questions).toHaveLength(5);
      expect(JSON.stringify(exam.data)).not.toMatch(/correct_index|explanation/);

      // Não dá para pular direto para a prova da intermediária.
      const early = await actor.client.rpc("get_track_placement", { p_track_id: ids.intermediate });
      expect(early.data).toMatchObject({ is_unlocked: false, questions: [] });
      expect((await place(ids.intermediate, right)).error).not.toBeNull();

      expect((await place(ids.beginner, [0, 1])).error).not.toBeNull();
      expect((await place(ids.beginner, [0, 1, 2, 0, 9])).error).not.toBeNull();

      const passed = await place(ids.beginner, right);
      expect(passed.error).toBeNull();
      expect(passed.data).toMatchObject({ passed: true, score: 5, review: [] });
      const opened = (passed.data as { unlocked_tracks: { id: string }[] }).unlocked_tracks;
      expect(opened[0]!.id).toBe(ids.intermediate);
      expect(opened.map((item) => item.id)).not.toContain(ids.advanced);

      const beginner = await unlocked(actor, ids.beginner);
      expect(beginner).toMatchObject({ is_completed: false, exam_passed: false });
      expect((await unlocked(actor, ids.intermediate)).is_unlocked).toBe(true);
      expect((await unlocked(actor, ids.advanced)).is_unlocked).toBe(false);

      const { data: profile } = await actor.client.from("profiles").select("xp_total").eq("id", actor.id).single();
      expect(profile).toMatchObject({ xp_total: 0 });
      const attempts = await admin.from("track_exam_attempts").select("id").eq("user_id", actor.id);
      expect(attempts.data).toEqual([]);
      const activity = await admin.from("activity_events").select("id").eq("user_id", actor.id);
      expect(activity.data ?? []).toEqual([]);

      expect((await place(ids.beginner, right)).error).not.toBeNull();
      expect((await place(ids.intermediate, right)).error).toBeNull();
      expect((await unlocked(actor, ids.advanced)).is_unlocked).toBe(true);
    });

    it("reprovação espera, não vaza acertos, e ninguém grava ou lê a tentativa de outra pessoa", async () => {
      const actor = await createSignedInActor("nivel2");
      const failed = await actor.client.rpc("submit_track_placement", {
        p_track_id: ids.beginner,
        p_answers: wrong,
      });
      expect(failed.data).toMatchObject({ passed: false, review: [], unlocked_tracks: [] });
      expect((failed.data as { retry_after: string | null }).retry_after).not.toBeNull();
      const again = await actor.client.rpc("submit_track_placement", {
        p_track_id: ids.beginner,
        p_answers: right,
      });
      expect(again.error).not.toBeNull();
      expect((await unlocked(actor, ids.intermediate)).is_unlocked).toBe(false);

      const forged = await actor.client.from("track_placement_attempts").insert({
        user_id: actor.id,
        track_id: ids.beginner,
        score: 5,
        total: 5,
        passed: true,
      });
      expect(forged.error).not.toBeNull();
      const other = await userB.client.from("track_placement_attempts").select("id").eq("user_id", actor.id);
      expect(other.data).toEqual([]);
      expect((await anon.rpc("get_track_placement", { p_track_id: ids.beginner })).error).not.toBeNull();
      expect((await anon.from("track_placement_attempts").select("id")).error).not.toBeNull();
    });
  });

  describe("dicas da lição", () => {
    const suffix = Math.random().toString(36).slice(2, 8);
    let trackId = "";
    let lessonId = "";
    type Hint = { hint_level: number; content: string | null; attempts_needed: number | null };

    beforeAll(async () => {
      const track = await admin
        .from("tracks")
        .insert({
          slug: `dicas-${suffix}`,
          title: "Dicas",
          description: "Trilha de teste",
          language: "javascript",
          difficulty: "beginner",
          category: "tutorial",
          is_published: true,
        })
        .select("id")
        .single<{ id: string }>();
      trackId = track.data!.id;
      const lesson = await admin
        .from("lessons")
        .insert({
          track_id: trackId,
          slug: `dicas-licao-${suffix}`,
          title: "Lição",
          language: "javascript",
          order_index: 1,
          xp_reward: 40,
          is_published: true,
          hints: [1, 2, 3].map((level) => ({ level, title: `T${level}`, content: `texto ${level}` })),
          test_cases: [{ id: "a", label: "a", expression: "f()", expected: 1 }],
        })
        .select("id")
        .single<{ id: string }>();
      expect(lesson.error).toBeNull();
      lessonId = lesson.data!.id;
    });

    afterAll(async () => {
      await admin.from("tracks").delete().eq("id", trackId);
    });

    const hintsOf = (client: SupabaseClient, level?: number) =>
      client.rpc("get_lesson_hints", {
        p_lesson_id: lessonId,
        ...(level ? { p_open_level: level } : {}),
      });
    const texts = (data: unknown) => (data as Hint[]).map((hint) => hint.content);
    const attempt = (actor: TestActor, passed: boolean) =>
      actor.client.rpc("record_lesson_attempt", {
        p_lesson_id: lessonId,
        p_code: "function f() { return 1; }",
        p_passed: passed,
        p_passed_cases: passed ? 1 : 0,
        p_total_cases: 1,
        p_hint_level_used: 0,
        p_failed_case_ids: passed ? [] : ["a"],
      });

    it("abre uma por vez conforme as tentativas, e a última corta o XP mesmo com cliente mentindo", async () => {
      const actor = await createSignedInActor("dicas");
      expect(texts((await hintsOf(actor.client)).data)).toEqual([null, null, null]);
      expect((await actor.client.from("lessons").select("hints").eq("id", lessonId)).error).not.toBeNull();

      for (const level of [2, 3, 4]) expect((await hintsOf(actor.client, level)).error).not.toBeNull();
      expect(texts((await hintsOf(actor.client, 1)).data)).toEqual(["texto 1", null, null]);
      expect((await hintsOf(actor.client, 2)).error?.message).toBe("LESSON_HINT_LOCKED");

      await attempt(actor, false);
      expect(texts((await hintsOf(actor.client, 2)).data)).toEqual(["texto 1", "texto 2", null]);
      const waiting = (await hintsOf(actor.client)).data as Hint[];
      expect(waiting.map((hint) => hint.attempts_needed)).toEqual([0, 0, 2]);
      expect((await hintsOf(actor.client, 3)).error).not.toBeNull();

      await attempt(actor, false);
      await attempt(actor, false);
      expect(texts((await hintsOf(actor.client, 3)).data)).toEqual(["texto 1", "texto 2", "texto 3"]);

      const passed = await attempt(actor, true);
      expect(passed.data).toMatchObject({ xp_earned: 20 });
      expect((passed.data as { badges: string[] }).badges).not.toContain("no_hint_solver");
    });

    it("sem dica o XP é inteiro, e a lição concluída mostra todas", async () => {
      const actor = await createSignedInActor("dicas2");
      const passed = await attempt(actor, true);
      expect(passed.data).toMatchObject({ xp_earned: 40 });
      expect((passed.data as { badges: string[] }).badges).toContain("no_hint_solver");
      expect(texts((await hintsOf(actor.client)).data)).toEqual(["texto 1", "texto 2", "texto 3"]);
    });

    it("visitante abre só a primeira, e ninguém lê dica de lição não publicada", async () => {
      const guest = (await hintsOf(anon, 1)).data as Hint[];
      expect(texts(guest)).toEqual(["texto 1", null, null]);
      expect(guest.map((hint) => hint.attempts_needed)).toEqual([0, null, null]);
      expect((await hintsOf(anon, 2)).error).not.toBeNull();

      await admin.from("lessons").update({ is_published: false }).eq("id", lessonId);
      expect((await hintsOf(anon, 1)).data).toEqual([]);
      await admin.from("lessons").update({ is_published: true }).eq("id", lessonId);
    });
  });

  describe("sala ao vivo do projeto", () => {
    async function canJoin(actor: TestActor, topic: string): Promise<boolean> {
      const channel = actor.client.channel(topic, { config: { private: true } });
      const status = await new Promise<string>((resolve) => {
        const timeout = setTimeout(() => resolve("TIMEOUT"), 4000);
        channel.subscribe((next) => {
          clearTimeout(timeout);
          resolve(next);
        });
      });
      await actor.client.removeChannel(channel);
      return status === "SUBSCRIBED";
    }

    const topicOf = (actor: TestActor, projectId: string) =>
      actor.client.rpc("get_project_collab_topic", { p_project_id: projectId });

    it.each(["remoção", "bloqueio", "amizade desfeita"])(
      "%s troca a sala, e quem perdeu o acesso não entra em nenhuma",
      async (how) => {
        const [owner, friend] = await Promise.all([
          createSignedInActor("salaowner"),
          createSignedInActor("salafriend"),
        ]);
        await admin
          .from("friendships")
          .insert({ requester_id: owner.id, addressee_id: friend.id, status: "accepted" });
        const { data: project } = await owner.client
          .from("sandbox_projects")
          .insert({ user_id: owner.id, title: "Sala", source_code: "x", primary_language: "javascript" })
          .select("id")
          .single<{ id: string }>();
        const projectId = project!.id;
        await owner.client.rpc("invite_project_collaborator", {
          p_project_id: projectId,
          p_friend_id: friend.id,
        });
        // Convite pendente ainda não abre a sala.
        expect((await topicOf(friend, projectId)).error?.message).toContain("COLLAB_ACCESS_ENDED");
        await friend.client.rpc("respond_project_collaborator_invite", {
          p_project_id: projectId,
          p_accept: true,
        });

        const before = (await topicOf(owner, projectId)).data as string;
        expect(before).toBe(`codit:collab:${projectId}`);
        expect((await topicOf(friend, projectId)).data).toBe(before);
        expect(await canJoin(friend, before)).toBe(true);

        // Alguém que já está na sala é avisado pelo servidor.
        const warned = new Promise<boolean>((resolve) => {
          const channel = owner.client
            .channel(before, { config: { private: true } })
            .on("broadcast", { event: "collab:room-changed" }, () => resolve(true))
            .subscribe((status) => {
              if (status !== "SUBSCRIBED") return;
              setTimeout(() => resolve(false), 6000);
              void endAccess();
            });
          void channel;
        });
        async function endAccess() {
          if (how === "remoção") {
            await owner.client.rpc("remove_project_collaborator", {
              p_project_id: projectId,
              p_target_user_id: friend.id,
            });
          } else if (how === "bloqueio") {
            await owner.client
              .from("user_blocks")
              .insert({ blocker_id: owner.id, blocked_id: friend.id });
          } else {
            await owner.client.from("friendships").delete().eq("requester_id", owner.id);
          }
        }
        expect(await warned).toBe(true);
        await owner.client.removeAllChannels();

        const after = (await topicOf(owner, projectId)).data as string;
        expect(after).toMatch(new RegExp(`^${before}:[0-9a-f-]{36}$`));
        expect((await topicOf(friend, projectId)).error?.message).toContain("COLLAB_ACCESS_ENDED");
        expect(await canJoin(owner, after)).toBe(true);
        expect(await canJoin(friend, after)).toBe(false);
        expect(await canJoin(friend, before)).toBe(false);
        expect(await canJoin(owner, before)).toBe(false);

        const rooms = await friend.client.from("sandbox_project_collab_rooms").select("*");
        expect(rooms.error).not.toBeNull();
        // Apagar o projeto leva a sala junto, sem travar nos convites.
        const removed = await admin.from("sandbox_projects").delete().eq("id", projectId);
        expect(removed.error).toBeNull();
      },
      30_000,
    );

    it("visitante não pergunta o endereço", async () => {
      const { error } = await anon.rpc("get_project_collab_topic", {
        p_project_id: "11111111-1111-4111-8111-111111111111",
      });
      expect(error).not.toBeNull();
    });
  });

  describe("Codit Connect (celular como câmera e microfone)", () => {
    let owner: TestActor;
    let friend: TestActor;
    let conversationId: string;

    interface Pairing {
      id: string;
      token: string;
      code: string;
      primary_key: string;
    }

    async function openPairing(actor = owner): Promise<Pairing> {
      const { data, error } = await actor.client
        .rpc("create_companion_session", { p_conversation_id: conversationId })
        .single<Pairing>();
      expect(error).toBeNull();
      return data!;
    }

    async function claim(actor: TestActor, secret: string) {
      const { data, error } = await actor.client
        .rpc("claim_companion_session", { p_secret: secret, p_device_label: "Celular" })
        .single<{ result: string; id: string | null; call_title: string | null }>();
      expect(error).toBeNull();
      return data!;
    }

    async function canJoinTopic(actor: TestActor, sessionId: string): Promise<boolean> {
      const channel = actor.client.channel(`codit:companion:${sessionId}`, {
        config: { private: true },
      });
      const status = await new Promise<string>((resolve) => {
        const timeout = setTimeout(() => resolve("TIMEOUT"), 4000);
        channel.subscribe((next) => {
          clearTimeout(timeout);
          resolve(next);
        });
      });
      await actor.client.removeChannel(channel);
      return status === "SUBSCRIBED";
    }

    beforeAll(async () => {
      owner = await createSignedInActor("connectowner");
      friend = await createSignedInActor("connectfriend");
      await admin.from("friendships").insert({
        requester_id: owner.id,
        addressee_id: friend.id,
        status: "accepted",
      });
      const { data, error } = await owner.client.rpc("get_or_create_direct_conversation", {
        p_friend_id: friend.id,
      });
      expect(error).toBeNull();
      conversationId = data as string;
    });

    it("só quem está na conversa cria, e a tabela não é lida direto", async () => {
      const asAnon = await anon.rpc("create_companion_session", {
        p_conversation_id: conversationId,
      });
      expect(asAnon.error).not.toBeNull();
      const asStranger = await userC.client.rpc("create_companion_session", {
        p_conversation_id: conversationId,
      });
      expect(asStranger.error?.message).toContain("companion_not_allowed");

      const pairing = await openPairing();
      expect(pairing.code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
      for (const table of ["companion_sessions", "companion_claim_failures"]) {
        const read = await owner.client.from(table).select("*");
        expect(read.error).not.toBeNull();
      }
      const { data: stored } = await admin
        .from("companion_sessions")
        .select("*")
        .eq("id", pairing.id)
        .single();
      expect(JSON.stringify(stored)).not.toContain(pairing.token);
      expect(JSON.stringify(stored)).not.toContain(pairing.code);
    });

    it("o código vale uma vez, só na mesma conta, e o celular não se aprova", async () => {
      const pairing = await openPairing();
      // A outra pessoa da chamada, mesmo com o código certo, não conecta aparelho.
      expect(await claim(friend, pairing.code)).toMatchObject({ result: "invalid", id: null });

      expect(await claim(owner, pairing.code)).toMatchObject({
        result: "ok",
        id: pairing.id,
        call_title: "Teste RLS CONNECTFRIEND",
      });
      expect((await claim(owner, pairing.code)).result).toBe("invalid");
      expect((await claim(owner, pairing.token)).result).toBe("invalid");

      const approve = (actor: TestActor, key: string) =>
        actor.client.rpc("approve_companion_session", {
          p_session_id: pairing.id,
          p_primary_key: key,
        });
      expect((await approve(owner, "chave-errada")).data).toBe(false);
      expect((await approve(friend, pairing.primary_key)).data).toBe(false);
      expect((await approve(owner, pairing.primary_key)).data).toBe(true);
      expect((await approve(owner, pairing.primary_key)).data).toBe(false);
    });

    it("o canal é só do dono e fecha quando a sessão termina", async () => {
      const pairing = await openPairing();
      expect(await canJoinTopic(owner, pairing.id)).toBe(true);
      expect(await canJoinTopic(friend, pairing.id)).toBe(false);

      const seenByFriend = await friend.client.rpc("get_companion_session", {
        p_session_id: pairing.id,
      });
      expect(seenByFriend.data).toEqual([]);
      const endedByFriend = await friend.client.rpc("end_companion_session", {
        p_session_id: pairing.id,
      });
      expect(endedByFriend.data).toBe(false);

      const ended = await owner.client.rpc("end_companion_session", { p_session_id: pairing.id });
      expect(ended.data).toBe(true);
      expect(await canJoinTopic(owner, pairing.id)).toBe(false);
      expect((await claim(owner, pairing.token)).result).toBe("invalid");
    });

    it("código vencido não entra, e um pareamento novo encerra o anterior", async () => {
      const first = await openPairing();
      const second = await openPairing();
      const { data: previous } = await owner.client
        .rpc("get_companion_session", { p_session_id: first.id })
        .single<{ status: string }>();
      expect(previous?.status).toBe("ended");

      await admin
        .from("companion_sessions")
        .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
        .eq("id", second.id);
      await admin.from("companion_claim_failures").delete().eq("user_id", owner.id);
      expect((await claim(owner, second.token)).result).toBe("invalid");
    });

    it("cinco erros bloqueiam até o código certo, e criar tem limite", async () => {
      await admin.from("companion_claim_failures").delete().eq("user_id", owner.id);
      const pairing = await openPairing();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        expect((await claim(owner, `ERRADO${attempt}`)).result).toBe("invalid");
      }
      expect((await claim(owner, pairing.code)).result).toBe("blocked");

      const attempts = await Promise.all(
        Array.from({ length: 10 }, () =>
          owner.client.rpc("create_companion_session", { p_conversation_id: conversationId }),
        ),
      );
      expect(attempts.some((item) => item.error?.message.includes("companion_rate_limited"))).toBe(
        true,
      );
    });

    it("quem sai da conversa perde o pareamento aberto", async () => {
      const { data: group, error: groupError } = await friend.client.rpc(
        "create_group_conversation",
        { p_title: "Grupo Connect", p_member_ids: [owner.id] },
      );
      expect(groupError).toBeNull();
      await admin.from("companion_sessions").delete().eq("owner_id", owner.id);
      await admin.from("companion_claim_failures").delete().eq("user_id", owner.id);
      const { data: pairing } = await owner.client
        .rpc("create_companion_session", { p_conversation_id: group })
        .single<Pairing>();
      expect(await canJoinTopic(owner, pairing!.id)).toBe(true);

      const left = await owner.client.rpc("remove_or_leave_group_member", {
        p_conversation_id: group,
      });
      expect(left.error).toBeNull();
      expect((await claim(owner, pairing!.token)).result).toBe("invalid");
      expect(await canJoinTopic(owner, pairing!.id)).toBe(false);
    });
  });
});
