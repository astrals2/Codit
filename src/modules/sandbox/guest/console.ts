/**
 * Console da prévia: formata o que o aluno imprime, traduz erros para
 * "arquivo, linha" e manda tudo ao app em lotes.
 */
export const GUEST_CONSOLE_SOURCE = String.raw`
  var pendingLogs = [];
  var logCount = 0;
  var logChars = 0;
  var logCapped = false;

  function flushLogs() {
    if (!pendingLogs.length) return;
    var entries = pendingLogs;
    pendingLogs = [];
    send({ type: "logs", entries: entries });
    var box = document.getElementById("codit-js-lines");
    if (!box) return;
    var marks = { log: "> ", info: "[info] ", warn: "[aviso] ", error: "[erro] " };
    box.appendChild(document.createTextNode(entries.map(function (entry) {
      return marks[entry.level] + entry.text + "\n";
    }).join("")));
  }

  function log(level, text) {
    if (stopping || logCapped) return;
    if (text.length > CONFIG.maxText) text = text.slice(0, CONFIG.maxText) + "…";
    logCount += 1;
    logChars += text.length;
    if (logCount > CONFIG.maxMessages || logChars > CONFIG.maxChars) {
      logCapped = true;
      level = "warn";
      text = logCount > CONFIG.maxMessages
        ? "Console limitado a " + CONFIG.maxMessages + " mensagens por execução."
        : "Saída cortada no limite de " + Math.round(CONFIG.maxChars / 1024) + " KB.";
    }
    pendingLogs.push({ level: level, text: text });
    // As primeiras saem na hora: se o código travar depois, o aluno já viu até onde chegou.
    if (logCount <= 20 || logCapped || pendingLogs.length >= 50) flushLogs();
    else if (pendingLogs.length === 1) afterTask(flushLogs);
  }

  var methods = __coditConsole(log, function () {
    pendingLogs = [];
    var box = document.getElementById("codit-js-lines");
    if (box) box.textContent = "";
    send({ type: "clear" });
  });
  Object.keys(methods).forEach(function (name) {
    var original = typeof console[name] === "function" ? console[name].bind(console) : function () {};
    console[name] = function () {
      try { methods[name].apply(null, arguments); } catch (_) {}
      original.apply(null, arguments);
    };
  });

  function reasonText(reason) {
    var frame = reason && /(?:^|[\s(@])([^\s(@]+):(\d+):\d+\)?$/m.exec(String(reason.stack || ""));
    return __coditFormat([reason]) + (frame ? __coditWhere(frame[1], Number(frame[2])) : "");
  }

  window.addEventListener("error", function (event) {
    var target = event.target;
    if (target && target !== window && target.tagName) {
      var address = target.getAttribute("src") || target.getAttribute("href");
      if (address && target.tagName !== "SCRIPT" && target.tagName !== "LINK") {
        log("warn", "Não foi possível carregar " + address + ".");
      }
      return;
    }
    if (!__coditReadProbe(event)) log("error", __coditErrorText(event));
  }, true);

  window.addEventListener("unhandledrejection", function (event) {
    log("error", "Promise rejeitada sem tratamento: " + reasonText(event.reason));
  });
`;
