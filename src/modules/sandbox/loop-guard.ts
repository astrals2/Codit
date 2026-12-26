import { javascriptLanguage } from "@codemirror/lang-javascript";

/** Nome da função que a prévia define e cada volta de laço chama. */
export const LOOP_TICK_NAME = "__coditTick";

/**
 * `__coditCreateTick(limite, depoisDaTarefa, antesDeCadaVolta)`: o tempo conta por
 * tarefa, então animações e timers que devolvem o controle nunca são interrompidos.
 */
export const LOOP_TICK_SOURCE = String.raw`
function __coditCreateTick(limitMs, afterTask, check) {
  var ticks = 0;
  var taskStart = 0;
  return function (line) {
    check();
    ticks += 1;
    if (ticks % 16 !== 0) return;
    var now = performance.now();
    if (!taskStart) {
      taskStart = now;
      afterTask(function () { taskStart = 0; });
    } else if (now - taskStart > limitMs) {
      throw new Error("O laço da linha " + line + " foi interrompido: rodou por mais de " +
        String(limitMs / 1000).replace(".", ",") + " segundos sem terminar. Confira a condição de parada.");
    }
  };
}
`;

const LOOP_NODES = new Set(["ForStatement", "WhileStatement", "DoStatement"]);

/**
 * Põe uma chamada a `__coditTick(linha)` no começo de cada volta de laço. Sem
 * isso, `while (true) {}` congela o app inteiro onde o iframe isolado divide o
 * processo com a página (Android, Firefox, Safari). O código mantém as linhas,
 * então os erros continuam apontando para o lugar certo.
 */
export function guardLoops(source: string): string {
  if (!/\b(?:for|while)\b/.test(source)) return source;

  const inserts: { at: number; text: string }[] = [];
  let hasSyntaxError = false;

  javascriptLanguage.parser.parse(source).iterate({
    enter(ref) {
      if (ref.type.isError) hasSyntaxError = true;
      if (hasSyntaxError || !LOOP_NODES.has(ref.name)) return;

      const node = ref.node;
      const body =
        node.name === "DoStatement"
          ? node.firstChild?.nextSibling
          : node.lastChild;
      if (!body) return;

      const line = source.slice(0, node.from).split("\n").length;
      const tick = `${LOOP_TICK_NAME}(${line});`;
      if (body.name === "Block") {
        inserts.push({ at: body.from + 1, text: tick });
      } else {
        inserts.push(
          { at: body.from, text: `{${tick}` },
          { at: body.to, text: "}" },
        );
      }
    },
  });

  if (hasSyntaxError) return source;

  // Inserções na mesma posição (laços aninhados sem chaves) mantêm a ordem de fora para dentro.
  let guarded = "";
  let last = 0;
  for (const { at, text } of inserts.sort((a, b) => a.at - b.at)) {
    guarded += source.slice(last, at) + text;
    last = at;
  }
  return guarded + source.slice(last);
}
