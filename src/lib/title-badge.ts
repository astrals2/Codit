// Aviso no título da aba: aparece com o Codit em segundo plano e não depende de
// permissão. Cada troca de tela reescreve o título, então ele é reposto.

let badge = "";
let observer: MutationObserver | null = null;

function restore(): void {
  if (!document.title.startsWith(badge)) {
    document.title = `${badge} ${document.title}`;
  }
}

export function setTitleBadge(next: string | null): void {
  const title = document.title;
  const base =
    badge && title.startsWith(badge)
      ? title.slice(badge.length).trimStart()
      : title;
  badge = next ?? "";
  document.title = badge ? `${badge} ${base}` : base;

  if (!badge) {
    observer?.disconnect();
    observer = null;
  } else if (!observer) {
    observer = new MutationObserver(restore);
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }
}
