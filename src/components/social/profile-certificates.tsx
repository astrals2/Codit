"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { UserCertificateRpcRow } from "@/lib/supabase/database.types";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  buildCertificatePath,
  listUserCertificates,
} from "@/modules/learning/certificate-service";

/** Certificados verificáveis de trilhas concluídas, no perfil público. */
export function ProfileCertificates({ userId }: { userId: string }) {
  const { t, formatDate } = useI18n();
  const [items, setItems] = useState<UserCertificateRpcRow[]>([]);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    listUserCertificates(userId, client)
      .then((rows) => {
        if (!cancelled) setItems(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (items.length === 0) return null;

  return (
    <section aria-labelledby="public-profile-certificates-title" className="space-y-3">
      <h2
        id="public-profile-certificates-title"
        className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
      >
        {t("wrapped.slide.certificates.title")}{" "}
        <span className="font-mono text-xs font-normal text-[var(--text-muted)]">
          ({items.length})
        </span>
      </h2>
      <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {items.map((item) => (
          <li key={item.code}>
            <Link
              href={buildCertificatePath(item.code)}
              className="group flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-elevated)]/40"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)]">
                  {item.track_title}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {item.lessons_completed} {t("share.certificate.lessons")} ·{" "}
                  {formatDate(new Date(item.issued_at), {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </p>
              </div>
              <span className="font-mono text-[11px] tracking-[0.06em] text-[var(--text-muted)]">
                {item.code}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
