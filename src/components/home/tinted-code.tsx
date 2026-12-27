import { tintCode, type TintKind } from "@/modules/demo/tint-code";

const TINT: Record<TintKind, string | undefined> = {
  keyword: "text-[var(--accent-primary)]",
  string: "text-[var(--status-success)]",
  comment: "text-[var(--text-secondary)]",
  tag: "text-[var(--status-error)]",
  name: "text-[var(--status-warning)]",
  number: "text-[var(--status-voice)]",
  plain: undefined,
};

export function TintedCode({ code, path }: { code: string; path: string }) {
  return tintCode(code, path).map((token, index) => (
    <span key={index} className={TINT[token.kind]}>
      {token.text}
    </span>
  ));
}
