export const TS_TRANSPILE_MAX_SOURCE_BYTES = 128 * 1024;

export interface TranspileResult {
  ok: true;
  code: string;
}

export interface TranspileFailure {
  ok: false;
  error: string;
  line?: number;
  column?: number;
}

export type TypeScriptTranspileOutput = TranspileResult | TranspileFailure;

interface SucraseErrorShape {
  message?: string;
  loc?: {
    line?: number;
    column?: number;
  };
}

function formatTranspileError(err: unknown, languageLabel: string): TranspileFailure {
  const shape = err as SucraseErrorShape | null;
  const rawMessage =
    shape && typeof shape.message === "string" && shape.message.trim()
      ? shape.message.trim()
      : `Erro de sintaxe ao transpilar ${languageLabel}.`;
  const line =
    typeof shape?.loc?.line === "number" && Number.isFinite(shape.loc.line)
      ? shape.loc.line
      : undefined;
  const column =
    typeof shape?.loc?.column === "number" && Number.isFinite(shape.loc.column)
      ? shape.loc.column
      : undefined;

  return {
    ok: false,
    error: line === undefined ? rawMessage : rawMessage.replace(/\s*\(\d+:\d+\)$/, ""),
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
  };
}

function checkSourceSize(sourceCode: string): TranspileFailure | null {
  const size =
    typeof TextEncoder !== "undefined"
      ? new TextEncoder().encode(sourceCode).byteLength
      : sourceCode.length;
  if (size > TS_TRANSPILE_MAX_SOURCE_BYTES) {
    return {
      ok: false,
      error: `Código excede o limite de ${Math.round(TS_TRANSPILE_MAX_SOURCE_BYTES / 1024)} KB para transpilação no navegador.`,
    };
  }
  return null;
}

/**
 * Transpila TypeScript puro para JavaScript sob demanda usando Sucrase (import() dinâmico).
 */
export async function transpileTypeScript(
  sourceCode: string,
): Promise<TypeScriptTranspileOutput> {
  const sizeErr = checkSourceSize(sourceCode);
  if (sizeErr) return sizeErr;

  try {
    const { transform } = await import("sucrase");
    const result = transform(sourceCode, {
      transforms: ["typescript"],
      disableESTransforms: true,
    });
    return { ok: true, code: result.code };
  } catch (err) {
    return formatTranspileError(err, "TypeScript");
  }
}

/**
 * Transpila um arquivo de projeto React (JSX/TSX) para um módulo CommonJS: a
 * prévia resolve cada `require` (React de verdade ou outro arquivo do projeto).
 */
export async function transpileReactModule(
  sourceCode: string,
): Promise<TypeScriptTranspileOutput> {
  const sizeErr = checkSourceSize(sourceCode);
  if (sizeErr) return sizeErr;

  try {
    const { transform } = await import("sucrase");
    const result = transform(sourceCode, {
      transforms: ["typescript", "jsx", "imports"],
      jsxRuntime: "classic",
      production: true,
      // Sem isto, um import não usado some em silêncio, mesmo de arquivo que não existe.
      keepUnusedImports: true,
      disableESTransforms: true,
    });
    return { ok: true, code: result.code };
  } catch (err) {
    return formatTranspileError(err, "React JSX");
  }
}
