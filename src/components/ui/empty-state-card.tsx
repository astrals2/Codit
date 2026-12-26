import Link from "next/link";
import type { ReactNode } from "react";

export interface EmptyStateAction {
  label: string;
  href?: string;
  onClick?: () => void;
}

export interface EmptyStateCardProps {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  compact?: boolean;
  className?: string;
  /** Nível do título; padrão h2 para não pular níveis (axe heading-order). Use 1 quando o cartão é a tela inteira. */
  headingLevel?: 1 | 2 | 3;
}

function ActionControl({
  action,
  variant,
}: {
  action: EmptyStateAction;
  variant: "primary" | "secondary";
}) {
  const classes =
    variant === "primary"
      ? "inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
      : "inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]";

  if (action.href) {
    return (
      <Link href={action.href} className={classes}>
        {action.label}
      </Link>
    );
  }

  return (
    <button type="button" onClick={action.onClick} className={classes}>
      {action.label}
    </button>
  );
}

export function EmptyStateCard({
  title,
  description,
  icon,
  action,
  secondaryAction,
  compact = false,
  className = "",
  headingLevel = 2,
}: EmptyStateCardProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      className={`rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center ${
        compact ? "px-4 py-6" : "px-6 py-10"
      } ${className}`.trim()}
    >
      {icon ? (
        <div
          aria-hidden="true"
          className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
        >
          {icon}
        </div>
      ) : null}
      <Heading className="text-sm font-semibold text-[var(--text-primary)]">{title}</Heading>
      <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
        {description}
      </p>
      {action || secondaryAction ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {action ? <ActionControl action={action} variant="primary" /> : null}
          {secondaryAction ? (
            <ActionControl action={secondaryAction} variant="secondary" />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
