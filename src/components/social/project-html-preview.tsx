"use client";

import { useState } from "react";
import { SandboxFrame } from "@/components/sandbox/sandbox-frame";
import { buildSafeHtmlPreviewDoc } from "@/components/social/social-labels";
import { buildSandboxGuestScript } from "@/modules/sandbox/guest";
import { prepareInlineScripts } from "@/modules/sandbox/sandbox-runner";
import { useI18n } from "@/modules/i18n/i18n-provider";

/** Página de outra pessoa rodando isolada, com o mesmo ambiente da prévia do Estúdio. */
export function ProjectHtmlPreview({
  title,
  sourceCode,
}: {
  title: string;
  sourceCode: string;
}) {
  const { t } = useI18n();
  const [html] = useState(() =>
    buildSafeHtmlPreviewDoc(
      prepareInlineScripts(sourceCode),
      buildSandboxGuestScript("community"),
    ),
  );

  return (
    <SandboxFrame
      title={t("projectHtmlPreview.isolatedPreviewOfTitle", { title })}
      referrerPolicy="no-referrer"
      html={html}
      className="h-80 w-full rounded-lg border border-[var(--border-subtle)] bg-white"
    />
  );
}
