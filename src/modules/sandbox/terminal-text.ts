const TERMINAL_CODES = new RegExp(
  "\\u001b(?:\\[[0-9;?]*[ -/]*[@-~]|[()][A-Z0-9]|c)",
  "g",
);

/** Tira os códigos de cor e de cursor do terminal (`\033[31m`), que aqui virariam sujeira. */
export function stripTerminalCodes(text: string): string {
  return text.replace(TERMINAL_CODES, "");
}
