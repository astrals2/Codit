/**
 * O que o iframe isolado desliga em silêncio e todo exercício usa: evento
 * `submit`, `localStorage`, links para outras páginas e recursos de outros sites.
 */
export const GUEST_PAGE_SOURCE = String.raw`
  function createStorage(initial, onChange) {
    var data = new Map(Object.keys(initial).map(function (key) { return [key, String(initial[key])]; }));
    var methods = {
      getItem: function (key) { return data.has(String(key)) ? data.get(String(key)) : null; },
      setItem: function (key, value) { data.set(String(key), String(value)); onChange(); },
      removeItem: function (key) { data.delete(String(key)); onChange(); },
      clear: function () { data.clear(); onChange(); },
      key: function (index) { var name = Array.from(data.keys())[index]; return name === undefined ? null : name; }
    };
    return { data: data, area: new Proxy(methods, {
      get: function (target, key) {
        if (key === "length") return data.size;
        return key in target ? target[key] : data.get(key);
      },
      set: function (target, key, value) { target.setItem(key, value); return true; },
      deleteProperty: function (target, key) { target.removeItem(key); return true; },
      has: function (target, key) { return key in target || data.has(key); },
      ownKeys: function () { return Array.from(data.keys()); },
      getOwnPropertyDescriptor: function (_, key) {
        return data.has(key) ? { value: data.get(key), writable: true, enumerable: true, configurable: true } : undefined;
      }
    }) };
  }

  var storageDirty = false;
  var localArea = createStorage(REPLAY.storage, function () {
    if (storageDirty) return;
    storageDirty = true;
    afterTask(function () { storageDirty = false; if (!stopping) reportReplay(false); });
  });
  var sessionArea = createStorage({}, function () {});
  Object.defineProperty(window, "localStorage", { configurable: true, value: localArea.area });
  Object.defineProperty(window, "sessionStorage", { configurable: true, value: sessionArea.area });

  function storageSnapshot() {
    var copy = {};
    localArea.data.forEach(function (value, key) { copy[key] = value; });
    return copy;
  }

  // ---- formulários: sem "allow-forms" o navegador nem dispara o evento submit ----
  // O Safari dispara: se o evento dele já saiu, o emulado não sai.
  var nativeSubmit = null;
  window.addEventListener("submit", function (event) {
    if (event.isTrusted) nativeSubmit = event.target;
  }, true);

  function submitForm(form, submitter) {
    var skipCheck = form.noValidate || (submitter && submitter.formNoValidate);
    if (!skipCheck && !form.reportValidity()) return;
    var event = new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitter || null });
    if (form.dispatchEvent(event)) {
      log("info", "Formulário enviado. A prévia não sai da página: trate os dados no evento submit com event.preventDefault().");
    }
  }
  // O navegador envia ao fim do próprio clique: este ouvinte é o último a rodar.
  function submitAfter(event, form, submitter) {
    var done = false;
    nativeSubmit = null;
    function finish() {
      if (done) return;
      done = true;
      window.removeEventListener(event.type, finish);
      if (event.defaultPrevented || nativeSubmit === form) return;
      event.preventDefault();
      // Com uma pergunta aberta, o clique ainda vai se repetir e envia nessa hora.
      if (!stopping) submitForm(form, submitter);
    }
    window.addEventListener(event.type, finish);
    afterTask(finish); // se alguém chamou stopPropagation()
  }
  function closest(event, selector) {
    var node = event.target;
    return node && node.closest ? node.closest(selector) : null;
  }

  window.addEventListener("click", function (event) {
    var button = closest(event, "button, input");
    if (button && button.form && !button.disabled && /^(submit|image)$/.test(button.type)) {
      submitAfter(event, button.form, button);
    }
  }, true);
  window.addEventListener("keypress", function (event) {
    var field = event.target;
    if (event.key !== "Enter" || event.isComposing || !(field instanceof HTMLInputElement) || !field.form) return;
    var fields = Array.from(field.form.elements);
    // Com botão de enviar, o próprio navegador clica nele; sem botão, só um campo de texto envia.
    if (fields.some(function (node) { return /^(submit|image)$/.test(node.type); })) return;
    var texts = fields.filter(function (node) {
      return node instanceof HTMLInputElement && !/^(checkbox|radio|range|color|file|hidden|button|reset)$/.test(node.type);
    });
    if (texts.length === 1 && texts[0] === field) submitAfter(event, field.form, null);
  }, true);
  HTMLFormElement.prototype.requestSubmit = function (submitter) { submitForm(this, submitter); };
  HTMLFormElement.prototype.submit = function () {
    log("info", "form.submit() não sai da prévia.");
  };

  // ---- links e recursos de fora ----
  window.addEventListener("click", function (event) {
    var link = closest(event, "a[href], area[href]");
    var href = link ? link.getAttribute("href").trim() : "";
    if (!href || event.defaultPrevented || /^(#|javascript:|mailto:|tel:|data:|blob:)/i.test(href)) return;
    event.preventDefault();
    dialogQueue.push({ kind: "alert", done: function () {}, message: /^(\w+:)?\/\//.test(href)
      ? "Este link abre outro site, que a prévia não carrega:\n" + href
      : "Este link abre “" + href + "”. A prévia mostra uma página por vez: no Estúdio, marque esse arquivo como principal e execute." });
    showNextDialog();
  });

  var blocked = {};
  document.addEventListener("securitypolicyviolation", function (event) {
    var address = String(event.blockedURI || "");
    if (!/^(https?|wss?):/i.test(address) || blocked[address]) return;
    blocked[address] = true;
    var ownPage = address.indexOf(location.protocol + "//" + location.host + "/") === 0;
    log("warn", ownPage
      ? "Arquivo não encontrado no projeto: " + address.split("/").slice(3).join("/")
      : "Bloqueado: " + address + ". A prévia roda isolada e não acessa outros sites.");
  });
`;
