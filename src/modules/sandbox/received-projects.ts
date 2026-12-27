/** Projetos que nasceram do código de outra pessoa: abrem com a execução parada. */
const STORAGE_KEY = "codit:received-projects:v1";
const MAX_REMEMBERED = 200;

function readIds(): string[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function markProjectAsReceived(projectId: string): void {
  try {
    const ids = [projectId, ...readIds().filter((id) => id !== projectId)].slice(0, MAX_REMEMBERED);
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Sem armazenamento, o projeto abre como os outros, ainda no ambiente isolado.
  }
}

export function isReceivedProject(projectId: string | null | undefined): boolean {
  return Boolean(projectId) && readIds().includes(projectId!);
}
