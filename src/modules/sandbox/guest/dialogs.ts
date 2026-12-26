/**
 * `alert`, `confirm` e `prompt` da prévia. O iframe isolado não pode abrir as
 * janelas do navegador, e nada em JavaScript consegue pausar o código à espera
 * de uma resposta. Por isso `confirm`/`prompt` interrompem a execução, mostram a
 * pergunta aqui dentro e, com a resposta, rodam de novo: o documento inteiro
 * quando a pergunta veio durante o carregamento, ou só o evento quando veio de um
 * clique. As respostas já dadas são reaproveitadas na mesma ordem.
 */
export const GUEST_DIALOGS_SOURCE = String.raw`
  var dialogQueue = [];
  var dialogOpen = null;
  var pageSession = { list: REPLAY.answers.slice(), used: 0 };
  var eventSession = { event: null, target: null, list: [], used: 0 };

  /** O aluno pode ter uma variável global chamada "event". */
  function activeEvent() {
    return window.event instanceof Event ? window.event : null;
  }

  /**
   * Quem está perguntando: o carregamento da página (que se repete inteiro) ou um
   * evento da pessoa (que se repete sozinho). Um clique vale como evento mesmo com
   * a página ainda carregando; um clique feito pelo próprio código, não. Nem o
   * "message" do window, dentro do qual a página isolada escreve o documento.
   */
  function currentSession() {
    var event = activeEvent();
    if (event && eventSession.event === event) return eventSession;
    var byPerson = event && event.isTrusted && event.target instanceof Node;
    var loading = document.readyState !== "complete" && !byPerson;
    if (loading || (event && /^(load|DOMContentLoaded|readystatechange|pageshow)$/.test(event.type))) return pageSession;
    if (!event) return null;
    eventSession = { event: event, target: event.target, list: [], used: 0 };
    return eventSession;
  }

  /** Resposta guardada para esta mesma pergunta; se o código mudou, descarta o resto. */
  function takeAnswer(session, kind, message) {
    var saved = session.list[session.used];
    if (!saved) return null;
    if (saved.kind !== kind || saved.message !== message) {
      session.list.length = session.used;
      return null;
    }
    session.used += 1;
    return saved;
  }

  function reportReplay(restart) {
    send({ type: "replay", restart: restart, seed: REPLAY.seed, answers: pageSession.list, storage: storageSnapshot() });
  }

  function replayEvent(session) {
    var event = session.event;
    var target = session.target;
    var copy = new event.constructor(event.type, event);
    eventSession = { event: copy, target: target, list: session.list, used: 0 };
    // Repetir o clique inverteria de novo a caixa que o primeiro já marcou.
    if (event.type === "click" && target instanceof HTMLInputElement && target.type === "checkbox") {
      target.checked = !target.checked;
    }
    target.dispatchEvent(copy);
  }

  function ask(kind, message, initial) {
    var session = currentSession();
    if (!session) {
      log("warn", kind + "() fora de um clique não consegue esperar a resposta na prévia; o código recebeu o valor de quem cancela.");
      return kind === "confirm" ? false : null;
    }
    var saved = takeAnswer(session, kind, message);
    if (saved) return saved.value;
    if (stopping) throw STOP;

    stopping = true;
    if (session !== pageSession) afterTask(function () { stopping = false; });
    dialogQueue.push({ kind: kind, message: message, initial: initial, done: function (value) {
      session.list.push({ kind: kind, message: message, value: value });
      if (session === pageSession) reportReplay(true);
      else replayEvent(session);
    } });
    showNextDialog();
    throw STOP;
  }

  window.alert = function (message) {
    message = arguments.length ? String(message) : "";
    var session = currentSession();
    if (stopping || (session && takeAnswer(session, "alert", message))) return;
    if (dialogQueue.length > 20) return;
    if (session) {
      session.list.push({ kind: "alert", message: message, value: null });
      session.used += 1;
    }
    dialogQueue.push({ kind: "alert", message: message, done: function () {
      if (session === pageSession) reportReplay(false);
    } });
    showNextDialog();
  };
  window.confirm = function (message) {
    return ask("confirm", arguments.length ? String(message) : "", null);
  };
  window.prompt = function (message, initial) {
    return ask("prompt", arguments.length ? String(message) : "", initial === undefined ? "" : String(initial));
  };

  function showNextDialog() {
    if (dialogOpen || !dialogQueue.length) return;
    var item = dialogQueue.shift();
    var host = document.createElement("codit-dialog");
    var root = host.attachShadow({ mode: "open" });
    root.innerHTML = DIALOG_HTML;
    var overlay = root.querySelector(".fundo");
    var field = root.querySelector("input");
    var ok = root.querySelector(".ok");
    var cancel = root.querySelector(".cancelar");
    root.querySelector("p").textContent = item.message;
    if (item.kind === "prompt") field.value = item.initial;
    else field.remove();
    if (item.kind === "alert") cancel.remove();

    function focusDialog() {
      var target = item.kind === "prompt" ? field : ok;
      target.focus();
      if (target === field) field.select();
    }
    function close(confirmed) {
      window.removeEventListener("focus", focusDialog);
      host.remove();
      dialogOpen = null;
      item.done(item.kind === "prompt" ? (confirmed ? field.value : null) : confirmed);
      showNextDialog();
    }
    ok.addEventListener("click", function () { close(true); });
    cancel.addEventListener("click", function () { close(false); });
    overlay.addEventListener("keydown", function (event) {
      if (event.key === "Escape") close(false);
      else if (event.key === "Enter" && !event.isComposing && root.activeElement !== cancel) {
        event.preventDefault();
        // Tecla ainda segurada da pergunta anterior não responde esta.
        if (!event.repeat) close(true);
      } else if (event.key === "Tab") {
        var stops = [field, cancel, ok].filter(function (node) { return node.isConnected; });
        var step = event.shiftKey ? stops.length - 1 : 1;
        event.preventDefault();
        stops[(stops.indexOf(root.activeElement) + step) % stops.length].focus();
      }
    });
    ["keydown", "keyup", "keypress", "input", "change", "click", "pointerdown", "mousedown"].forEach(function (type) {
      overlay.addEventListener(type, function (event) { event.stopPropagation(); });
    });

    dialogOpen = host;
    document.documentElement.appendChild(host);
    // Nunca tira o foco do editor: a prévia roda sozinha enquanto o aluno digita.
    if (document.hasFocus()) focusDialog();
    window.addEventListener("focus", focusDialog);
  }

  var DIALOG_HTML =
    "<style>" +
    ".fundo{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:flex-start;justify-content:center;" +
    "padding:12px;background:rgba(15,14,28,.45);font:14px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    ".caixa{box-sizing:border-box;width:min(100%,360px);max-height:100%;overflow:auto;padding:16px;border-radius:12px;" +
    "background:#fff;color:#1b1a26;box-shadow:0 12px 32px rgba(0,0,0,.35)}" +
    "strong{display:block;font-size:12px;font-weight:600;color:#5b5870}" +
    "p{margin:4px 0 12px;white-space:pre-wrap;overflow-wrap:anywhere}" +
    "input{box-sizing:border-box;width:100%;margin:0 0 12px;padding:8px 10px;border:1px solid #8a86a3;border-radius:8px;" +
    "background:#fff;color:inherit;font:inherit;font-size:16px}" +
    "div div div{display:flex;justify-content:flex-end;gap:8px}" +
    "button{min-height:36px;padding:0 16px;border:1px solid #8a86a3;border-radius:8px;background:#fff;color:#1b1a26;font:inherit;font-weight:600;cursor:pointer}" +
    ".ok{border-color:#1b1a26;background:#1b1a26;color:#fff}" +
    ":focus-visible{outline:2px solid #6d4aff;outline-offset:2px}" +
    "</style>" +
    "<div class='fundo'><div class='caixa' role='alertdialog' aria-modal='true' aria-labelledby='t' aria-describedby='m'>" +
    "<strong id='t'>Esta página diz</strong><p id='m'></p><input type='text' aria-labelledby='m' autocomplete='off' />" +
    "<div><button type='button' class='cancelar'>Cancelar</button><button type='button' class='ok'>OK</button></div></div></div>";
`;
