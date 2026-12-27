"use client";

import { usePagePreview } from "@/components/demo/use-page-preview";
import { SandboxFrame } from "@/components/sandbox/sandbox-frame";
import type { DemoExample } from "@/modules/demo/demo-examples";
import { useI18n } from "@/modules/i18n/i18n-provider";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";

export function HomeStudioPreview({
  example,
  files,
}: {
  example: DemoExample;
  files: SandboxProjectFiles;
}) {
  const { t } = useI18n();
  const { html, isStuck } = usePagePreview(example, files);
  return (
    <>
      {isStuck ? (
        <p
          role="alert"
          className="border-b border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-2.5 text-sm text-[var(--text-primary)]"
        >
          {t("demo.page.stuck")}
        </p>
      ) : null}
      <SandboxFrame
        html={html}
        title={t("demo.page.frameTitle")}
        className="min-h-0 w-full flex-1 border-0 bg-[var(--bg-canvas)]"
      />
    </>
  );
}
