"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { emitAppToast } from "@/lib/app-toast";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useIsOnline } from "@/lib/use-is-online";
import {
  GITHUB_CONNECTED_EVENT,
  GITHUB_FINISH_PARAM,
  completeGitHubConnectFromUrl,
  disconnectGitHub,
  getGitHubStatus,
  listGitHubRepos,
  openGitHubAuthorizeUrl,
  resolveGitHubReturnTo,
  setFeaturedGitHubRepos,
  startGitHubConnect,
  type GitHubRepoSummary,
  type GitHubStatus,
} from "@/modules/github/github-service";
import {
  EMPTY_PORTFOLIO,
  PORTFOLIO_SOCIAL_NETWORKS,
  getProfilePortfolio,
  normalizeSocialLink,
  saveProfilePortfolio,
  type PortfolioSocialLinks,
  type PortfolioSocialNetworkId,
  type ProfilePortfolio,
} from "@/modules/profiles/portfolio-service";
import { readScreenLocale, translateForScreen } from "@/modules/i18n/i18n-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

const MAX_FEATURED = 6;

const PANEL_CLASS =
  "space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5";
const PRIMARY_BUTTON =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON =
  "inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-60";
const INPUT_CLASS =
  "min-h-10 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none";

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(readScreenLocale(), { dateStyle: "medium" }).format(
    new Date(iso),
  );
}

export function GitHubMark({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

export function ProfessionalProfilePanel({ userId }: { userId: string }) {
  const isOnline = useIsOnline();
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [portfolio, setPortfolio] = useState<ProfilePortfolio>(EMPTY_PORTFOLIO);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setLoaded(true);
      return;
    }
    const [nextStatus, nextPortfolio] = await Promise.all([
      getGitHubStatus(client).catch(() => null),
      getProfilePortfolio(userId, client),
    ]);
    setStatus(nextStatus);
    setPortfolio(nextPortfolio);
    setLoaded(true);
  }, [userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    // No app nativo a autorização acontece no navegador externo: ao voltar
    // para a janela, o painel confere se a conexão foi concluída.
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    window.addEventListener(GITHUB_CONNECTED_EVENT, onFocus);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(GITHUB_CONNECTED_EVENT, onFocus);
    };
  }, [refresh]);

  // Web: o GitHub volta para esta página com `github_finish`; a conexão só é
  // gravada depois que o servidor confere que o fluxo é desta conta.
  useEffect(() => {
    const href = window.location.href;
    const url = new URL(href);
    if (!url.searchParams.has("github") && !url.searchParams.has(GITHUB_FINISH_PARAM)) return;
    url.searchParams.delete("github");
    url.searchParams.delete(GITHUB_FINISH_PARAM);
    window.history.replaceState(window.history.state, "", url.toString());
    void completeGitHubConnectFromUrl(href);
  }, []);

  return (
    <div className="space-y-4">
      <GitHubConnectionCard
        status={status}
        loaded={loaded}
        isOnline={isOnline}
        onChanged={refresh}
      />
      <FeaturedReposCard
        connected={status?.connected === true}
        isOnline={isOnline}
        featured={portfolio.featuredRepos.map((repo) => repo.full_name)}
        onSaved={(featuredRepos) =>
          setPortfolio((current) => ({ ...current, featuredRepos }))
        }
      />
      {loaded ? (
        <AvailabilityAndLinksCard
          key={JSON.stringify([portfolio.openToWork, portfolio.socialLinks])}
          userId={userId}
          isOnline={isOnline}
          portfolio={portfolio}
          onSaved={setPortfolio}
        />
      ) : null}
    </div>
  );
}

function GitHubConnectionCard({
  status,
  loaded,
  isOnline,
  onChanged,
}: {
  status: GitHubStatus | null;
  loaded: boolean;
  isOnline: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [includePrivate, setIncludePrivate] = useState(false);

  async function handleConnect() {
    setBusy(true);
    setError(null);
    try {
      const url = await startGitHubConnect(await resolveGitHubReturnTo(), undefined, {
        includePrivate,
      });
      await openGitHubAuthorizeUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("professionalProfile.couldNotOpenGithub"));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    setError(null);
    try {
      await disconnectGitHub();
      await onChanged();
      emitAppToast({
        tone: "info",
        title: "GitHub desconectado",
        detail: t("professionalProfile.coditNoLongerHasAccessTo"),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("professionalProfile.couldNotDisconnect"));
    } finally {
      setBusy(false);
    }
  }

  const connected = status?.connected === true;

  return (
    <section aria-labelledby="github-connection-title" className={PANEL_CLASS}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 inline-flex size-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)]">
            <GitHubMark size={18} />
          </span>
          <div className="min-w-0">
            <h2
              id="github-connection-title"
              className="font-display text-base font-semibold text-[var(--text-primary)]"
            >
              GitHub
            </h2>
            <p className="max-w-prose text-xs leading-relaxed text-[var(--text-secondary)]">
              {connected
                ? t("professionalProfile.importRepositoriesInTheStudioSend")
                : t("professionalProfile.connectYourAccountToImportRepositories")}
            </p>
          </div>
        </div>
        {loaded && status?.connected ? (
          <span className="rounded-md border border-[var(--border-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
            @{status.login}
          </span>
        ) : null}
      </div>

      {!loaded ? (
        <p role="status" className="text-xs text-[var(--text-muted)]">
          {t("professionalProfile.checkingConnection")}
        </p>
      ) : status === null ? (
        <p className="text-xs text-[var(--text-secondary)]">
          {t("professionalProfile.theGithubIntegrationIsUnavailableRight")}
        </p>
      ) : status.connected ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
          <p className="text-xs text-[var(--text-secondary)]">
            {t("professionalProfile.connectedOn")} {formatDate(status.connectedAt)}. {t("professionalProfile.disconnectingRevokesCoditSAccessOn")}
          </p>
          <button
            type="button"
            onClick={() => void handleDisconnect()}
            disabled={busy || !isOnline}
            className={SECONDARY_BUTTON}
          >
            {busy ? t("professionalProfile.disconnecting") : t("connect.disconnect")}
          </button>
        </div>
      ) : (
        <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {t("professionalProfile.githubWillAskForReadAnd")}
          </p>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-xs leading-relaxed text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={includePrivate}
              onChange={(event) => setIncludePrivate(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)]"
            />
            <span>
              {t("professionalProfile.includePrivateRepositories")}
              <span className="block text-[var(--text-secondary)]">
                {t("professionalProfile.githubOnlyOffersAccessToAll")}
              </span>
            </span>
          </label>
          <button
            type="button"
            onClick={() => void handleConnect()}
            disabled={busy || !isOnline}
            className={PRIMARY_BUTTON}
          >
            <GitHubMark size={14} />
            {busy ? t("professionalProfile.openingGithub") : t("professionalProfile.connectGithub")}
          </button>
        </div>
      )}

      {error ? (
        <p role="alert" className="text-xs text-[var(--status-error)]">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function FeaturedReposCard({
  connected,
  isOnline,
  featured,
  onSaved,
}: {
  connected: boolean;
  isOnline: boolean;
  featured: string[];
  onSaved: (repos: ProfilePortfolio["featuredRepos"]) => void;
}) {
  const { t } = useI18n();
  const [repos, setRepos] = useState<GitHubRepoSummary[] | null>(null);
  const [selected, setSelected] = useState<string[]>(featured);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const featuredKey = featured.join("|");

  const [syncedKey, setSyncedKey] = useState(featuredKey);
  if (syncedKey !== featuredKey) {
    // Destaques carregados ou salvos fora daqui: realinha a seleção.
    setSyncedKey(featuredKey);
    setSelected(featuredKey ? featuredKey.split("|") : []);
  }

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    void (async () => {
      try {
        const all: GitHubRepoSummary[] = [];
        for (let page = 1; page <= 4; page += 1) {
          const result = await listGitHubRepos(page);
          all.push(...result.repos);
          if (!result.hasMore) break;
        }
        if (!cancelled) setRepos(all.filter((repo) => !repo.private));
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : null);
          setRepos([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connected]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = repos ?? [];
    return needle
      ? list.filter((repo) => repo.fullName.toLowerCase().includes(needle))
      : list;
  }, [repos, query]);

  const dirty = selected.join("|") !== featuredKey;

  function toggle(fullName: string) {
    setSelected((current) =>
      current.includes(fullName)
        ? current.filter((item) => item !== fullName)
        : current.length >= MAX_FEATURED
          ? current
          : [...current, fullName],
    );
  }

  async function handleSave() {
    setBusy(true);
    setError(null);
    try {
      const saved = await setFeaturedGitHubRepos(selected);
      onSaved(saved);
      emitAppToast({
        tone: "success",
        title: t("professionalProfile.featuredRepositoriesSaved"),
        detail:
          saved.length === 0
            ? t("professionalProfile.noRepositoriesShowOnYourProfile")
            : translateForScreen(saved.length === 1 ? "professionalProfile.savedOne" : "professionalProfile.savedMany", { count: saved.length }),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : null);
    } finally {
      setBusy(false);
    }
  }

  if (!connected && featured.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="featured-repos-title" className={PANEL_CLASS}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2
            id="featured-repos-title"
            className="font-display text-base font-semibold text-[var(--text-primary)]"
          >
            {t("professionalProfile.featuredRepositories")}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {t("projectCollaborators.upTo")} {MAX_FEATURED} {t("professionalProfile.publicRepositoriesShowOnYourProfile")}
          </p>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
          {selected.length}/{MAX_FEATURED}
        </span>
      </div>

      {selected.length > 0 ? (
        <ol className="flex flex-wrap gap-2" aria-label={t("professionalProfile.displayOrder")}>
          {selected.map((fullName, index) => (
            <li key={fullName}>
              <button
                type="button"
                onClick={() => toggle(fullName)}
                aria-label={t("professionalProfile.removeRepoFromFeatured", { repo: fullName })}
                className="inline-flex min-h-8 items-center gap-2 rounded-md border border-[var(--accent-primary)]/50 bg-[var(--accent-soft)] px-2.5 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
              >
                <span className="font-mono tabular-nums text-[var(--text-muted)]">
                  {index + 1}
                </span>
                <span className="max-w-[16rem] truncate">{fullName}</span>
                <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M6 6l12 12M18 6 6 18"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </li>
          ))}
        </ol>
      ) : null}

      {connected ? (
        <div className="space-y-2">
          <label htmlFor="featured-repos-search" className="sr-only">
            {t("githubImport.searchRepository")}
          </label>
          <input
            id="featured-repos-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("professionalProfile.searchPublicRepository")}
            className={INPUT_CLASS}
          />
          {repos === null ? (
            <p role="status" className="py-3 text-xs text-[var(--text-muted)]">
              {t("githubImport.loadingRepositories")}
            </p>
          ) : visible.length === 0 ? (
            <p className="py-3 text-xs text-[var(--text-secondary)]">
              {query
                ? t("professionalProfile.noPublicRepositoryWithThatName")
                : t("professionalProfile.youHaveNoPublicRepositoriesOn")}
            </p>
          ) : (
            <ul className="max-h-72 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-md border border-[var(--border-subtle)]">
              {visible.map((repo) => {
                const checked = selected.includes(repo.fullName);
                const disabled = !checked && selected.length >= MAX_FEATURED;
                return (
                  <li key={repo.fullName}>
                    <label
                      className={`flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors hover:bg-[var(--bg-elevated)] ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggle(repo.fullName)}
                        className="mt-0.5 size-4 accent-[var(--accent-primary)]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-[var(--text-primary)]">
                          {repo.fullName}
                        </span>
                        {repo.description ? (
                          <span className="block truncate text-xs text-[var(--text-secondary)]">
                            {repo.description}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {repo.language ?? ""} {repo.stars > 0 ? `★ ${repo.stars}` : ""}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-xs text-[var(--text-secondary)]">
          {t("professionalProfile.connectGithubToPickOtherRepositories")}
        </p>
      )}

      {error ? (
        <p role="alert" className="text-xs text-[var(--status-error)]">
          {error}
        </p>
      ) : null}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={!dirty || busy || !isOnline}
          className={PRIMARY_BUTTON}
        >
          {busy ? t("demo.import.saving") : t("professionalProfile.saveFeatured")}
        </button>
      </div>
    </section>
  );
}

function AvailabilityAndLinksCard({
  userId,
  isOnline,
  portfolio,
  onSaved,
}: {
  userId: string;
  isOnline: boolean;
  portfolio: ProfilePortfolio;
  onSaved: (next: ProfilePortfolio) => void;
}) {
  const { t } = useI18n();
  const [openToWork, setOpenToWork] = useState(portfolio.openToWork);
  const [links, setLinks] = useState<PortfolioSocialLinks>(portfolio.socialLinks);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<PortfolioSocialNetworkId, string>>
  >({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    const nextErrors: Partial<Record<PortfolioSocialNetworkId, string>> = {};
    for (const network of PORTFOLIO_SOCIAL_NETWORKS) {
      const result = normalizeSocialLink(network.id, links[network.id] ?? "");
      if (result.error) nextErrors[network.id] = result.error;
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setBusy(true);
    setError(null);
    try {
      const saved = await saveProfilePortfolio(userId, {
        openToWork,
        socialLinks: links,
      });
      onSaved(saved);
      emitAppToast({
        tone: "success",
        title: t("professionalProfile.professionalProfileSaved"),
        detail: t("professionalProfile.theChangesAlreadyShowOnYour"),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="availability-title" className={PANEL_CLASS}>
      <div>
        <h2
          id="availability-title"
          className="font-display text-base font-semibold text-[var(--text-primary)]"
        >
          {t("professionalProfile.availabilityAndLinks")}
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          {t("professionalProfile.githubLinkedinAndWebsiteAreUnder")}
        </p>
      </div>

      <div className="flex items-start justify-between gap-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-3">
        <div className="min-w-0">
          <p id="open-to-work-label" className="text-sm font-medium text-[var(--text-primary)]">
            {t("professionalProfile.openToOpportunities")}
          </p>
          <p id="open-to-work-hint" className="text-xs text-[var(--text-secondary)]">
            {t("professionalProfile.showsOnYourProfileThatYou")}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={openToWork}
          aria-labelledby="open-to-work-label"
          aria-describedby="open-to-work-hint"
          onClick={() => setOpenToWork((value) => !value)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${openToWork ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]" : "border-[var(--border-strong)] bg-[var(--bg-elevated)]"}`}
        >
          <span
            aria-hidden="true"
            className={`inline-block size-4 rounded-full bg-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.35)] transition-transform ${openToWork ? "translate-x-6 bg-[var(--accent-primary-fg)]" : "translate-x-1"}`}
          />
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {PORTFOLIO_SOCIAL_NETWORKS.map((network) => {
          const inputId = `portfolio-link-${network.id}`;
          const fieldError = fieldErrors[network.id];
          return (
            <div key={network.id} className="space-y-1">
              <label
                htmlFor={inputId}
                className="text-xs font-medium text-[var(--text-secondary)]"
              >
                {network.label}
              </label>
              <input
                id={inputId}
                type="url"
                inputMode="url"
                autoComplete="url"
                value={links[network.id] ?? ""}
                onChange={(event) =>
                  setLinks((current) => ({
                    ...current,
                    [network.id]: event.target.value,
                  }))
                }
                placeholder={network.placeholder}
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? `${inputId}-error` : undefined}
                className={INPUT_CLASS}
              />
              {fieldError ? (
                <p id={`${inputId}-error`} className="text-xs text-[var(--status-error)]">
                  {fieldError}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      {error ? (
        <p role="alert" className="text-xs text-[var(--status-error)]">
          {error}
        </p>
      ) : null}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={busy || !isOnline}
          className={PRIMARY_BUTTON}
        >
          {busy ? t("demo.import.saving") : t("chat.action.save")}
        </button>
      </div>
    </section>
  );
}
