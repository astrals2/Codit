/**
 * O console do código dos alunos (Estúdio, lições e trechos do chat). É um texto
 * ES5 porque roda dentro do iframe isolado e dos Web Workers, onde não há módulos
 * do app. `JSON.stringify` não serve: mostra `NaN` como `null` e some com `undefined`.
 */
export const CONSOLE_FORMAT_SOURCE = String.raw`
function __coditInspect(value, depth, seen) {
  var type = typeof value;
  if (type === "string") return depth === 0 ? value : JSON.stringify(value);
  if (type === "number") return Object.is(value, -0) ? "-0" : String(value);
  if (type === "bigint") return String(value) + "n";
  if (type === "function") {
    var isClass = /^class\b/.test(Function.prototype.toString.call(value));
    return (isClass ? "[class " : "[Function: ") + (value.name || "anônima") + "]";
  }
  if (value === null || type !== "object") return String(value);
  if (seen.indexOf(value) !== -1) return "[Circular]";

  var tag = Object.prototype.toString.call(value).slice(8, -1);
  if (tag === "Error" || value instanceof Error) return value.name + ": " + value.message;
  if (tag === "Date") return isNaN(value) ? "Invalid Date" : value.toISOString();
  if (tag === "RegExp") return String(value);
  if (value.nodeType === 1 && typeof value.cloneNode === "function") {
    return value.cloneNode(false).outerHTML;
  }

  var isList = Array.isArray(value) || ArrayBuffer.isView(value) ||
    tag === "NodeList" || tag === "HTMLCollection" || tag === "Arguments";
  if (depth > 3) return isList ? "[Array]" : "[Object]";
  var inside = seen.concat([value]);
  var max = 100;
  function show(item) { return __coditInspect(item, depth + 1, inside); }
  function rest(total) { return total > max ? ["… mais " + (total - max)] : []; }

  if (isList) {
    var items = Array.prototype.slice.call(value, 0, max).map(show);
    return "[" + items.concat(rest(value.length)).join(", ") + "]";
  }

  var parts = [];
  var name = "";
  if (tag === "Map" || tag === "Set") {
    name = tag + "(" + value.size + ") ";
    value.forEach(function (item, key) {
      if (parts.length < max) parts.push(tag === "Map" ? show(key) + " => " + show(item) : show(item));
    });
    parts = parts.concat(rest(value.size));
  } else {
    var proto = Object.getPrototypeOf(value);
    var constructorName = proto && proto.constructor && proto.constructor.name;
    if (constructorName && constructorName !== "Object") name = constructorName + " ";
    var keys = Object.keys(value);
    parts = keys.slice(0, max).map(function (key) {
      var text;
      try { text = show(value[key]); } catch (_) { text = "[erro ao ler]"; }
      return (/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)) + ": " + text;
    }).concat(rest(keys.length));
  }
  return name + (parts.length ? "{ " + parts.join(", ") + " }" : "{}");
}

function __coditFormat(args) {
  var list = Array.prototype.slice.call(args);
  var out = [];
  if (list.length > 1 && typeof list[0] === "string" && /%[sdifoOc]/.test(list[0])) {
    var next = 1;
    out.push(list[0].replace(/%([sdifoOc%])/g, function (all, kind) {
      if (kind === "%") return "%";
      if (next >= list.length) return all;
      var value = list[next];
      next += 1;
      if (kind === "c") return "";
      if (kind === "d" || kind === "i") return String(Math.trunc(Number(value)));
      if (kind === "f") return String(Number(value));
      return __coditInspect(value, kind === "s" ? 0 : 1, []);
    }));
    list = list.slice(next);
  }
  for (var i = 0; i < list.length; i += 1) out.push(__coditInspect(list[i], 0, []));
  return out.join(" ");
}

function __coditTable(data) {
  if (!data || typeof data !== "object") return __coditFormat([data]);
  var columns = [];
  var rows = Object.keys(data).slice(0, 100).map(function (key) {
    var row = data[key];
    var cells = row && typeof row === "object" ? row : { Valor: row };
    Object.keys(cells).forEach(function (name) {
      if (columns.indexOf(name) === -1) columns.push(name);
    });
    return { key: key, cells: cells };
  });
  var lines = [["(índice)"].concat(columns)].concat(rows.map(function (row) {
    return [row.key].concat(columns.map(function (name) {
      return name in row.cells ? __coditInspect(row.cells[name], 1, []) : "";
    }));
  }));
  var widths = lines[0].map(function (_, index) {
    return Math.max.apply(null, lines.map(function (line) { return line[index].length; }));
  });
  return lines.map(function (line) {
    return line.map(function (cell, index) { return cell.padEnd(widths[index]); }).join(" | ").trimEnd();
  }).join("\n");
}

/** Métodos do console: write(nível, texto) recebe cada linha e clear() esvazia. */
function __coditConsole(write, clear) {
  var counters = {};
  var timers = {};
  function printer(level) {
    return function () { write(level, __coditFormat(arguments)); };
  }
  function nameOf(label) { return label === undefined ? "default" : String(label); }
  return {
    log: printer("log"),
    debug: printer("log"),
    group: printer("log"),
    groupCollapsed: printer("log"),
    dir: function (value) { write("log", __coditFormat([value])); },
    info: printer("info"),
    warn: printer("warn"),
    error: printer("error"),
    table: function (data) { write("log", __coditTable(data)); },
    assert: function (ok) {
      if (ok) return;
      var details = __coditFormat(Array.prototype.slice.call(arguments, 1));
      write("error", "Assertion failed" + (details ? ": " + details : ""));
    },
    count: function (label) {
      var name = nameOf(label);
      counters[name] = (counters[name] || 0) + 1;
      write("log", name + ": " + counters[name]);
    },
    time: function (label) { timers[nameOf(label)] = performance.now(); },
    timeEnd: function (label) {
      var name = nameOf(label);
      if (!(name in timers)) return;
      write("log", name + ": " + (performance.now() - timers[name]).toFixed(1) + " ms");
      delete timers[name];
    },
    clear: clear
  };
}
`;

/**
 * Janelas do navegador num Web Worker, que não tem janela: `alert` imprime e as
 * perguntas respondem como quem cancela. Usa o `console` já preparado acima.
 */
export const WORKER_DIALOGS_SOURCE = String.raw`
function __coditDialogs(console) {
  function question(name, answer) {
    return function () {
      console.warn(name + "() não consegue esperar uma resposta aqui e devolveu " + answer + ". No Estúdio, ele funciona.");
      return answer;
    };
  }
  return {
    alert: function (message) { console.log(message === undefined ? "" : String(message)); },
    prompt: question("prompt", null),
    confirm: question("confirm", false)
  };
}
`;
