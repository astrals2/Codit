import type { LiveBoardState } from "@/modules/classroom/classroom-live-service";

export const LIVE_STATE_TONE: Record<LiveBoardState, string> = {
  help: "border-[var(--status-warning)]/50 bg-[var(--status-warning)]/10 text-[var(--status-warning)]",
  failing: "border-[var(--status-error)]/40 bg-[var(--status-error)]/10 text-[var(--status-error)]",
  working: "border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]",
  idle: "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]",
  passed: "border-[var(--status-success)]/40 bg-[var(--status-success)]/10 text-[var(--status-success)]",
  away: "border-[var(--border-subtle)] bg-transparent text-[var(--text-muted)]",
};
