/**
 * Transforma o evento "error" do iframe isolado em "mensagem (arquivo, linha N)".
 * Vem antes do código do aluno, cujos `<script>` levam o nome do arquivo em `sourceURL`.
 */
export const ERROR_LOCATION_SOURCE = String.raw`
var __coditLineProbe = (window.__coditLineProbe = {});
var __coditLinesAreRelative = false;

/** Lê o bloco de teste: true quando o evento era ele, e não um erro do aluno. */
function __coditReadProbe(event) {
  if (event.error !== __coditLineProbe) return false;
  __coditLinesAreRelative = event.lineno === 4;
  event.preventDefault();
  event.stopImmediatePropagation();
  return true;
}

function __coditWhere(fileName, line) {
  if (!fileName || /^\w+:\/\//.test(fileName) || fileName.indexOf("about:") === 0) return "";
  try { fileName = decodeURIComponent(fileName); } catch (_) {}
  return " (" + fileName + (__coditLinesAreRelative && line > 0 ? ", linha " + line : "") + ")";
}

function __coditErrorText(event) {
  var error = event.error;
  var text = error && error.name && error.message
    ? error.name + ": " + error.message
    : String(event.message || "Erro de execução no código.");
  // A página isolada recebe o documento por document.write e o Chrome conta isso no erro.
  return text.replace("Failed to execute 'write' on 'Document': ", "") +
    __coditWhere(event.filename, event.lineno);
}
`;

/**
 * Bloco de teste, logo depois do script acima. O erro sai na quarta linha: se o
 * navegador disser outro número (caso do `srcdoc`), ele conta desde o começo do
 * documento e a linha não serve para o aluno.
 */
export const LINE_PROBE_SCRIPT = `<script>


throw window.__coditLineProbe;
</script>`;
