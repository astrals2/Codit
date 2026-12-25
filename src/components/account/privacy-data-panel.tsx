"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { SharingPrivacySettings } from "@/components/account/sharing-privacy-settings";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { saveFile } from "@/modules/downloads/download-manager";
import { getSupabaseClient } from "@/lib/supabase/client";
import type {
  PrivacyConsentChannel,
  PrivacyConsentDocumentType,
  PrivacyConsentRow,
  ProfileRow,
} from "@/lib/supabase/database.types";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { updateSendReadReceiptsPreference } from "@/modules/messaging/messaging-service";
import { deleteOwnAccount } from "@/modules/privacy/delete-account";
import { listMyPrivacyConsents } from "@/modules/privacy/privacy-consent-service";
import {
  listBlockedUsers,
  unblockUser,
  type BlockedUserItem,
} from "@/modules/social/social-service";

function getConsentDocKey(docType: PrivacyConsentDocumentType) {
  switch (docType) {
    case "privacy":
      return "privacyConsent.doc.privacy" as const;
    case "terms":
      return "privacyConsent.doc.terms" as const;
    default:
      return "privacyConsent.doc.privacy_and_terms" as const;
  }
}

function getConsentChannelKey(channel: PrivacyConsentChannel) {
  switch (channel) {
    case "email_signup":
      return "privacyConsent.channel.email_signup" as const;
    case "google_oauth":
      return "privacyConsent.channel.google_oauth" as const;
    case "native_app":
      return "privacyConsent.channel.native_app" as const;
    case "legacy_migration":
      return "privacyConsent.channel.legacy_migration" as const;
    default:
      return "privacyConsent.channel.reacceptance" as const;
  }
}

export interface PrivacyDataPanelProps {
  userId: string;
  profile: ProfileRow;
  isOnline: boolean;
  onRefreshProfile: () => Promise<ProfileRow | null>;
  onSignOut: () => Promise<void>;
}

export function PrivacyDataPanel({
  userId,
  profile,
  isOnline,
  onRefreshProfile,
  onSignOut,
}: PrivacyDataPanelProps) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const [consents, setConsents] = useState<PrivacyConsentRow[]>([]);
  const [loadingConsents, setLoadingConsents] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserItem[]>([]);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [confirmUsername, setConfirmUsername] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [optimisticReadReceipts, setOptimisticReadReceipts] = useState<
    boolean | null
  >(null);
  const [savingReadReceipts, setSavingReadReceipts] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sendReadReceipts =
    optimisticReadReceipts ?? profile.send_read_receipts !== false;

  const deleteDialogRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y({
    open: deleteModalOpen,
    containerRef: deleteDialogRef,
    onClose: () => {
      if (!deletingAccount) {
        setDeleteModalOpen(false);
      }
    },
  });

  useEffect(() => {
    let cancelled = false;
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    void listBlockedUsers(userId, client)
      .then((list) => {
        if (!cancelled) {
          setBlockedUsers(list);
        }
      })
      .catch(() => {
        // Silencia se migration de user_blocks ainda não foi aplicada.
      });

    void listMyPrivacyConsents(userId, client)
      .then((list) => {
        if (!cancelled) {
          setConsents(list);
          setLoadingConsents(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadingConsents(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [userId, profile.terms_accepted_at, profile.privacy_version]);

  async function handleToggleReadReceipts(nextValue: boolean) {
    if (!isOnline) {
      setError(
        "Conecte-se à internet para alterar preferências de privacidade.",
      );
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      setError("Cliente Supabase não configurado.");
      return;
    }
    setSavingReadReceipts(true);
    setError(null);
    setFeedback(null);
    try {
      await updateSendReadReceiptsPreference(userId, nextValue, client);
      setOptimisticReadReceipts(nextValue);
      await onRefreshProfile();
      setOptimisticReadReceipts(null);
      setFeedback(
        nextValue
          ? "Confirmação de leitura ativada para conversas diretas."
          : "Confirmação de leitura desativada para conversas diretas.",
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível atualizar a preferência de leitura.",
      );
    } finally {
      setSavingReadReceipts(false);
    }
  }

  async function handleExportData() {
    if (!isOnline) {
      setError("Conecte-se à internet para exportar seus dados.");
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      setError("Cliente Supabase não configurado.");
      return;
    }
    setExporting(true);
    setError(null);
    setFeedback(null);
    try {
      const { data, error: rpcError } = await client.rpc(
        "export_my_account_data",
      );
      if (rpcError || !data) {
        throw new Error(
          rpcError?.message ?? "Não foi possível gerar a exportação JSON.",
        );
      }
      const ai = await client.rpc("export_my_ai_data");
      // PGRST202: projeto ainda sem a migração de IA, logo sem dados de IA.
      if (ai.error && ai.error.code !== "PGRST202") {
        throw new Error("Não foi possível incluir os dados de IA na exportação.");
      }
      const full = ai.data ? { ...(data as object), ai: ai.data } : data;
      const blob = new Blob([JSON.stringify(full, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const fileName = `codit-dados-${profile.username || "conta"}.json`;
      if ((await saveFile(fileName, blob)) === "saved") {
        setFeedback("Exportação JSON salva com sucesso.");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível exportar seus dados agora.",
      );
    } finally {
      setExporting(false);
    }
  }

  async function handleUnblock(targetId: string) {
    if (!isOnline) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setUnblockingId(targetId);
    setError(null);
    try {
      await unblockUser(userId, targetId, client);
      setBlockedUsers((cur) =>
        cur.filter((item) => item.block.blocked_id !== targetId),
      );
      setFeedback("Usuário desbloqueado.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível desbloquear o usuário.",
      );
    } finally {
      setUnblockingId(null);
    }
  }

  async function handleDeleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOnline) {
      setError("Conecte-se à internet para excluir sua conta.");
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      setError("Cliente Supabase não configurado.");
      return;
    }
    setDeletingAccount(true);
    setError(null);
    try {
      await deleteOwnAccount(userId, confirmUsername, client);
      await onSignOut().catch(() => undefined);
      router.push("/");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível excluir sua conta.",
      );
      setDeletingAccount(false);
    }
  }

  const normalizedExpected = profile.username.toLowerCase();
  const normalizedTyped = confirmUsername
    .trim()
    .replace(/^@+/, "")
    .toLowerCase();
  const canConfirmDelete =
    normalizedExpected.length > 0 && normalizedTyped === normalizedExpected;

  return (
    <section
      aria-labelledby="codit-privacy-lgpd-title"
      className="codit-panel space-y-5 p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2
            id="codit-privacy-lgpd-title"
            className="text-base font-bold text-[var(--text-primary)] sm:text-lg"
          >
            Privacidade, Moderação e Dados (LGPD)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            Controle seus termos, exporte todos os seus dados em JSON ou exclua
            definitivamente sua conta.
          </p>
        </div>
        <Link
          href="/privacidade"
          className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
        >
          Ler Política de Privacidade
        </Link>
      </div>

      <div className="space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-4">
        <h3 className="text-xs font-bold text-[var(--text-primary)]">
          {t("privacyConsent.historyTitle")}
        </h3>
        {loadingConsents ? (
          <p className="text-xs text-[var(--text-secondary)]">
            {t("privacyConsent.historyLoading")}
          </p>
        ) : consents.length > 0 ? (
          <ul
            data-testid="privacy-consent-history"
            className="divide-y divide-[color:var(--border-subtle)]/70"
          >
            {consents.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs first:pt-0 last:pb-0"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-[var(--text-primary)]">
                    {t(getConsentDocKey(item.document_type))}{" "}
                    <code className="font-mono text-[11px] text-[var(--accent-primary-hover)]">
                      {t("privacyConsent.historyVersion", {
                        version: item.document_version,
                      })}
                    </code>
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {t(getConsentChannelKey(item.channel))}
                  </p>
                </div>
                <time
                  dateTime={item.accepted_at}
                  className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)]"
                >
                  {new Intl.DateTimeFormat(locale, {
                    dateStyle: "short",
                    timeStyle: "short",
                  }).format(Date.parse(item.accepted_at))}
                </time>
              </li>
            ))}
          </ul>
        ) : profile.terms_accepted_at ? (
          <p className="text-xs text-[var(--text-secondary)]">
            {t("privacyConsent.historyVersion", {
              version: profile.privacy_version ?? "2026-11",
            })}{" "}
            ·{" "}
            <strong className="text-[var(--text-primary)]">
              {new Intl.DateTimeFormat(locale, {
                dateStyle: "short",
                timeStyle: "short",
              }).format(Date.parse(profile.terms_accepted_at))}
            </strong>
          </p>
        ) : (
          <p className="text-xs text-[var(--text-secondary)]">
            {t("privacyConsent.historyEmpty")}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-4">
        <div className="min-w-0 flex-1 space-y-0.5">
          <label
            htmlFor="codit-send-read-receipts-toggle"
            className="block text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
          >
            Enviar indicador &ldquo;Visto&rdquo; em conversas diretas
          </label>
          <p className="text-xs text-[var(--text-secondary)]">
            Quando desativado, seus amigos não verão quando você leu a última
            mensagem em conversas diretas.
          </p>
        </div>
        <input
          id="codit-send-read-receipts-toggle"
          type="checkbox"
          checked={sendReadReceipts}
          disabled={savingReadReceipts || !isOnline}
          onChange={(event) =>
            void handleToggleReadReceipts(event.target.checked)
          }
          className="h-5 w-5 shrink-0 accent-[var(--accent-primary)] disabled:opacity-50"
        />
      </div>

      <SharingPrivacySettings userId={userId} isOnline={isOnline} />

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
        >
          {error}
        </p>
      ) : null}

      {feedback ? (
        <p
          role="status"
          className="rounded-xl border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
        >
          {feedback}
        </p>
      ) : null}

      {blockedUsers.length > 0 ? (
        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
          <h3 className="text-xs font-bold text-[var(--text-primary)]">
            Usuários bloqueados ({blockedUsers.length})
          </h3>
          <ul className="space-y-2">
            {blockedUsers.map(({ block, profile: blockedProfile }) => (
              <li
                key={block.blocked_id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[var(--text-primary)]">
                    {blockedProfile?.full_name ?? "Usuário"}
                  </p>
                  {blockedProfile?.username ? (
                    <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                      @{blockedProfile.username}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={unblockingId === block.blocked_id || !isOnline}
                  onClick={() => void handleUnblock(block.blocked_id)}
                  className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
                >
                  {unblockingId === block.blocked_id
                    ? "Desbloqueando..."
                    : "Desbloquear"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border-subtle)] pt-4">
        <button
          type="button"
          disabled={exporting || !isOnline}
          onClick={() => void handleExportData()}
          className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-60"
        >
          {exporting ? "Gerando JSON..." : "Exportar meus dados (JSON)"}
        </button>

        <button
          type="button"
          disabled={!isOnline}
          onClick={() => {
            setConfirmUsername("");
            setError(null);
            setDeleteModalOpen(true);
          }}
          className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-4 py-2 text-xs font-semibold text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/20 disabled:opacity-60"
        >
          Excluir minha conta definitivamente
        </button>
      </div>

      {deleteModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="codit-delete-account-title"
          className="codit-safe-modal fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs"
        >
          <div
            aria-hidden="true"
            onClick={() => {
              if (!deletingAccount) {
                setDeleteModalOpen(false);
              }
            }}
            className="fixed inset-0"
          />
          <div
            ref={deleteDialogRef}
            className="relative z-10 w-full max-w-md space-y-4 rounded-3xl border border-[var(--status-error)]/40 bg-[var(--bg-elevated)] p-5 shadow-2xl"
          >
            <div className="space-y-1">
              <h3
                id="codit-delete-account-title"
                className="text-base font-bold text-[var(--text-primary)]"
              >
                Excluir conta permanentemente
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Esta ação é irreversível. Seu perfil, perfil público, projetos
                do Sandbox, progresso nas trilhas, mensagens e dispositivos de
                push serão removidos definitivamente.
              </p>
            </div>

            <form
              onSubmit={(event) => void handleDeleteAccount(event)}
              className="space-y-3"
            >
              <div className="space-y-1.5">
                <label
                  htmlFor="codit-confirm-delete-username"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Digite{" "}
                  <code className="font-mono text-[var(--status-error)]">
                    @{profile.username}
                  </code>{" "}
                  para confirmar
                </label>
                <input
                  id="codit-confirm-delete-username"
                  type="text"
                  value={confirmUsername}
                  onChange={(event) => setConfirmUsername(event.target.value)}
                  placeholder={`@${profile.username}`}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] focus:border-[var(--status-error)] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={deletingAccount}
                  onClick={() => setDeleteModalOpen(false)}
                  className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={deletingAccount || !canConfirmDelete}
                  className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[var(--status-error)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--status-error)] disabled:opacity-50"
                >
                  {deletingAccount ? "Excluindo..." : "Confirmar exclusão"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  );
}
