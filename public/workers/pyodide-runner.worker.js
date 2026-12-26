/**
 * Codit — Dedicated Pyodide Web Worker (RN-202)
 * Carrega Pyodide sob demanda (nunca na main thread) e roda programas do Estúdio
 * ("exec"), testes de lição ("run") e o passo a passo ("trace").
 */

var PYODIDE_CDN_BASE = "https://cdn.jsdelivr.net/pyodide/v0.27.4/full/";
var LESSON_RUNNER_SOURCE = "codit-lesson-runner";
var SANDBOX_RUNNER_SOURCE = "codit-pyodide-sandbox";

/**
 * Lado Python do executor: entrada, saída, erros e arquivos do projeto. Carrega
 * uma vez por interpretador, num espaço de nomes que o código do aluno não vê.
 */
var PYTHON_RUNTIME = String.raw`
import ast
import asyncio
import builtins
import codecs
import contextlib
import importlib
import io
import json
import linecache
import os
import random
import reprlib
import shutil
import sys
import time
import traceback
import types

ROOT = "/codit_project"
THIS_FILE = "codit_runtime.py"
LESSON_FILE = "<codit-lesson>"
TRACE_FILE = "<codit-trace>"
MAX_BYTES = 16 * 1024
NO_INPUT = (
    "input() não funciona aqui, porque não há onde digitar a resposta. "
    "No Estúdio, ele funciona."
)


class Pause(BaseException):
    """O programa pediu uma resposta que ainda não existe: ele para e recomeça com ela."""


class Output(io.RawIOBase):
    """Saída do programa em bytes, com limite de tamanho e envio ao vivo para a tela."""

    def __init__(self, emit=None):
        super().__init__()
        self.emit = emit
        self.data = bytearray()
        self.truncated = False
        self.frozen = False
        self.decoder = codecs.getincrementaldecoder("utf-8")("ignore")

    def writable(self):
        return True

    def write(self, chunk):
        chunk = bytes(chunk)
        if not self.frozen:
            kept = chunk[: max(MAX_BYTES - len(self.data), 0)]
            self.truncated = self.truncated or len(kept) < len(chunk)
            self.data += kept
            if kept and self.emit:
                self.emit("output", self.decoder.decode(kept))
        return len(chunk)

    def text(self):
        return self.data.decode("utf-8", "ignore")


class Keyboard(io.TextIOBase):
    """sys.stdin: entrega as respostas já digitadas e pausa o programa quando acabam."""

    def __init__(self, terminal, answers):
        super().__init__()
        self.terminal = terminal
        self.answers = answers
        self.lines = []
        self.in_loop = False

    def readable(self):
        return True

    def fill(self):
        if self.lines:
            return
        if self.answers is None:
            raise EOFError(NO_INPUT)
        if not self.answers:
            self.terminal.pause()
        self.lines = self.answers.pop(0).split("\n")

    def echo(self, text):
        self.terminal.stdout.write(text)
        self.terminal.stdout.flush()
        return text

    def readline(self, size=-1):
        self.fill()
        return self.echo(self.lines.pop(0) + "\n")

    def read(self, size=-1):
        self.fill()
        text = "\n".join(self.lines) + "\n"
        self.lines = []
        return self.echo(text)

    def readlines(self, hint=-1):
        return self.read().splitlines(True)

    def __next__(self):
        # "for linha in sys.stdin" termina no fim do que foi digitado de uma vez.
        if self.in_loop and not self.lines:
            self.in_loop = False
            raise StopIteration
        self.in_loop = True
        return self.readline()


class BlockingLoop(asyncio.base_events.BaseEventLoop):
    """O laço do navegador não espera dentro do programa; este espera, como no Python comum."""

    class Clock:
        def select(self, timeout=None):
            if timeout is None:
                raise RuntimeError("O programa ficou esperando algo que nunca vai acontecer.")
            if timeout > 0:
                time.sleep(timeout)
            return []

    def __init__(self):
        super().__init__()
        self._selector = self.Clock()

    def _process_events(self, event_list):
        pass

    def _write_to_self(self):
        pass


def run_async(main, *, debug=None, loop_factory=None):
    outer = asyncio.events._get_running_loop()
    asyncio.events._set_running_loop(None)
    try:
        with asyncio.Runner(debug=debug, loop_factory=BlockingLoop) as runner:
            return runner.run(main)
    finally:
        asyncio.events._set_running_loop(outer)


class Terminal:
    """Entrada, saída e relógio do programa; tudo volta ao lugar quando ele termina."""

    def __init__(self, answers=None, emit=None):
        self.emit = emit
        self.output = Output(emit)
        self.errors = Output()
        self.stdout = self.wrap(self.output)
        self.stderr = self.wrap(self.errors)
        self.keyboard = Keyboard(self, answers)
        self.question = None

    def wrap(self, raw):
        return io.TextIOWrapper(raw, encoding="utf-8", errors="replace", line_buffering=True)

    def pause(self):
        self.stdout.flush()
        self.question = self.output.text().rpartition("\n")[2]
        self.output.frozen = self.errors.frozen = True
        if self.emit:
            self.emit("input", self.question)
        raise Pause()

    def sleep(self, seconds):
        self.stdout.flush()
        if self.keyboard.answers:
            return self.real["sleep"](seconds * 0)
        if self.emit and seconds > 0:
            self.emit("sleep", seconds * 1000)
        return self.real["sleep"](seconds)

    def system(self, command):
        if str(command).strip() not in ("cls", "clear"):
            return self.real["system"](command)
        self.stdout.flush()
        self.output.data.clear()
        if self.emit:
            self.emit("clear", "")
        return 0

    def __enter__(self):
        self.real = {"sleep": time.sleep, "system": os.system, "run": asyncio.run}
        self.streams = sys.stdin, sys.stdout, sys.stderr
        self.limit = sys.getrecursionlimit()
        self.main = sys.modules.get("__main__")
        sys.stdin, sys.stdout, sys.stderr = self.keyboard, self.stdout, self.stderr
        time.sleep, os.system, asyncio.run = self.sleep, self.system, run_async
        return self

    def __exit__(self, *_):
        time.sleep, os.system, asyncio.run = self.real["sleep"], self.real["system"], self.real["run"]
        sys.stdin, sys.stdout, sys.stderr = self.streams
        sys.setrecursionlimit(self.limit)
        sys.modules["__main__"] = self.main
        for stream in (self.stdout, self.stderr):
            with contextlib.suppress(ValueError):
                stream.flush()


def short_error(error, file=None):
    """Última linha do traceback, com a linha do código da pessoa quando houver."""
    line = error.lineno if isinstance(error, SyntaxError) and error.filename == file else None
    step = error.__traceback__
    while step is not None:
        if step.tb_frame.f_code.co_filename == file:
            line = step.tb_lineno
        step = step.tb_next
    text = traceback.format_exception_only(error)[-1].strip()
    return f"{text} (linha {line})" if line else text


def full_error(error):
    """Traceback sem os quadros do executor."""
    report = traceback.TracebackException.from_exception(error)
    pending = [report]
    while pending:
        item = pending.pop()
        item.stack = traceback.StackSummary.from_list(
            [frame for frame in item.stack if frame.filename != THIS_FILE]
        )
        pending += [other for other in (item.__cause__, item.__context__) if other]
    text = "".join(report.format())
    if isinstance(error, ModuleNotFoundError) and error.name:
        text += (
            f'O módulo "{error.name}" não está disponível: o Python do Codit roda no '
            "navegador, com a biblioteca padrão e os arquivos do projeto.\n"
        )
    return text


def is_catch_all(handler):
    kinds = getattr(handler.type, "elts", [handler.type])
    return any(kind is None or getattr(kind, "id", None) == "BaseException" for kind in kinds)


class LetPauseThrough(ast.NodeTransformer):
    """Um except genérico da pessoa não pode engolir a pausa do input()."""

    def visit_Try(self, node):
        self.generic_visit(node)
        if any(is_catch_all(handler) for handler in node.handlers):
            pause = ast.Name(id="__codit_pause__", ctx=ast.Load())
            handler = ast.ExceptHandler(type=pause, name=None, body=[ast.Raise()])
            node.handlers.insert(0, ast.copy_location(handler, node))
        return node


def compile_program(source, path):
    code = compile(source, path, "exec")
    if "except" not in source:
        return code
    tree = LetPauseThrough().visit(ast.parse(source, path))
    return compile(ast.fix_missing_locations(tree), path, "exec")


def write_project(files):
    os.chdir("/")
    shutil.rmtree(ROOT, ignore_errors=True)
    os.makedirs(ROOT)
    for name, module in list(sys.modules.items()):
        places = [getattr(module, "__file__", None), *getattr(module, "__path__", [])]
        if any(str(place).startswith(ROOT) for place in places):
            del sys.modules[name]
    linecache.clearcache()
    importlib.invalidate_caches()
    for path, content in files.items():
        full = os.path.normpath(os.path.join(ROOT, path))
        if "\\" in path or not full.startswith(ROOT + "/"):
            continue
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8") as file:
            file.write(content)
    if ROOT not in sys.path:
        sys.path.insert(0, ROOT)
    os.chdir(ROOT)


def run_program(source, files_json, entry, answers_json, seed, emit):
    write_project({**json.loads(files_json), entry: source})
    path = os.path.join(ROOT, entry)
    main = types.ModuleType("__main__")
    main.__file__ = path
    main.__builtins__ = builtins
    builtins.__codit_pause__ = Pause
    random.seed(seed)
    error = None
    with Terminal(json.loads(answers_json), emit) as terminal:
        sys.modules["__main__"] = main
        sys.argv = [entry]
        try:
            exec(compile_program(source, path), main.__dict__)
        except Pause:
            pass
        except SystemExit as stop:
            if stop.code and not isinstance(stop.code, int):
                terminal.stderr.write(f"{stop.code}\n")
            if stop.code:
                code = int(stop.code) if isinstance(stop.code, int) else 1
                terminal.stderr.write(f"O programa terminou com o código {code}.\n")
        except BaseException as problem:
            error = short_error(problem)
            terminal.stderr.write(full_error(problem))
    asking = terminal.question is not None
    return json.dumps({
        "stdout": terminal.output.text(),
        "stderr": terminal.errors.text().replace(ROOT + "/", ""),
        "truncated": terminal.output.truncated or terminal.errors.truncated,
        "runtimeError": None if asking else error,
        "question": terminal.question,
    })


def show(value):
    text = repr(value)
    return text if len(text) <= 500 else text[:500] + "…"


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def run_lesson(source, cases_json):
    scope = {}
    problem = None
    results = []
    with Terminal() as terminal:
        try:
            exec(compile(source, LESSON_FILE, "exec"), scope)
        except SystemExit:
            pass
        except BaseException as error:
            problem = short_error(error, LESSON_FILE)
        for case in json.loads(cases_json):
            expected = case.get("expected")
            result = {
                "id": case["id"],
                "label": case["label"],
                "expression": case["expression"],
                "passed": False,
                "expectedFormatted": show(expected),
                "actualFormatted": "erro",
            }
            results.append(result)
            if problem is not None:
                result["errorMessage"] = problem
                continue
            try:
                actual = eval(case["expression"], scope)
                if is_number(actual) and is_number(expected):
                    result["passed"] = abs(float(actual) - float(expected)) <= 1e-9
                else:
                    result["passed"] = bool(actual == expected)
                result["actualFormatted"] = show(actual)
            except BaseException as error:
                result["errorMessage"] = short_error(error, LESSON_FILE)
    printed = terminal.output.text() + terminal.errors.text()
    lines = [line for line in printed.splitlines() if line][:40]
    if terminal.output.truncated or terminal.errors.truncated:
        lines.append("[aviso] Saída truncada no limite de 16 KB.")
    return json.dumps({"results": results, "runtimeError": problem, "consoleLines": lines})


class StepLimit(BaseException):
    pass


def run_trace(source, expression, max_steps):
    steps = []
    out = io.StringIO()
    limit = {"hit": False}
    short = reprlib.Repr()
    short.maxstring = short.maxother = 60
    short.maxlist = short.maxtuple = 8
    short.maxdict = short.maxset = 6
    short.maxlevel = 2

    def stack_of(frame):
        names = []
        while frame is not None:
            if frame.f_code.co_filename == TRACE_FILE:
                name = frame.f_code.co_name
                names.append("global" if name == "<module>" else name)
            frame = frame.f_back
        names.reverse()
        if not names or names[0] != "global":
            names.insert(0, "global")
        return names

    def variables_of(frame):
        result = {}
        for name, value in list(frame.f_locals.items()):
            if name.startswith("_") or callable(value) or isinstance(value, types.ModuleType):
                continue
            try:
                text = short.repr(value)
            except Exception:
                text = "?"
            result[name] = text[:140]
            if len(result) >= 20:
                break
        return result

    def tracer(frame, event, arg):
        if frame.f_code.co_filename != TRACE_FILE:
            return None
        if event == "line":
            if len(steps) >= max_steps:
                limit["hit"] = True
                raise StepLimit()
            steps.append({
                "line": frame.f_lineno,
                "stack": stack_of(frame),
                "vars": variables_of(frame),
                "outLength": len(out.getvalue()),
            })
        return tracer

    scope = {"__name__": "__main__"}
    result = None
    message = None
    line = None
    with Terminal(), contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
        try:
            code = compile(source, TRACE_FILE, "exec")
            sys.settrace(tracer)
            try:
                with contextlib.suppress(SystemExit):
                    exec(code, scope)
                if expression.strip():
                    value = eval(compile(expression.strip(), "<codit-expr>", "eval"), scope)
                    result = short.repr(value)[:140]
            finally:
                sys.settrace(None)
        except StepLimit:
            pass
        except SyntaxError as error:
            message = f"SyntaxError: {error.msg}"
            line = error.lineno
        except BaseException as error:
            message = f"{type(error).__name__}: {error}"
            step = error.__traceback__
            while step is not None:
                if step.tb_frame.f_code.co_filename == TRACE_FILE:
                    line = step.tb_lineno
                step = step.tb_next
    return json.dumps({
        "steps": steps,
        "output": out.getvalue()[:16000],
        "result": None if message or limit["hit"] else result,
        "error": {"message": message[:400], "line": line} if message else None,
        "limitReached": limit["hit"],
    })
`;

// Bloqueia acesso a CacheStorage e IndexedDB da origem antes de executar código Python.
["caches", "indexedDB"].forEach(function (apiName) {
  try {
    Object.defineProperty(self, apiName, {
      value: undefined,
      writable: false,
      configurable: false,
    });
  } catch {
    // noop
  }
});

var pyodideInstance = null;

function postProgress(runId, stage, percent, label) {
  self.postMessage({
    type: "progress",
    runId: runId,
    stage: stage,
    percent: percent,
    label: label,
  });
}

// Só aceita a cópia própria da mesma versão (build web) além do CDN fixo.
var PYODIDE_SELF_HOSTED_BASE_PATTERN = /^https?:\/\/[^/?#]+\/pyodide\/v0\.27\.4\/full\/$/;

async function loadPyodideFrom(runId, base) {
  postProgress(runId, "downloading", 25, "Baixando runtime Python (Pyodide)...");
  importScripts(base + "pyodide.js");
  postProgress(runId, "initializing", 65, "Inicializando interpretador Python (WASM)...");
  return await loadPyodide({ indexURL: base });
}

function isAllowedPyodideBase(base) {
  return (
    typeof base === "string" &&
    (base === PYODIDE_CDN_BASE || PYODIDE_SELF_HOSTED_BASE_PATTERN.test(base))
  );
}

var ASSET_TYPES = {
  "pyodide.asm.wasm": "application/wasm",
  "python_stdlib.zip": "application/zip",
  "pyodide-lock.json": "application/json",
};

/**
 * Boot a partir dos bytes que o app já baixou (e guardou no cache dele): sem
 * rede. `pyodide.js` e `pyodide.asm.js` entram por blob; wasm, stdlib e lock
 * são servidos por um `fetch` interceptado só durante o boot.
 */
async function loadPyodideFromAssets(runId, assets) {
  var base = assets.base;
  var files = assets.files;
  if (!isAllowedPyodideBase(base) || !files || typeof files !== "object") {
    throw new Error("Pacote do Pyodide inválido.");
  }
  postProgress(runId, "initializing", 65, "Inicializando interpretador Python (WASM)...");
  var blobUrls = [];
  function scriptUrl(name) {
    var url = URL.createObjectURL(new Blob([files[name]], { type: "text/javascript" }));
    blobUrls.push(url);
    return url;
  }
  var originalFetch = self.fetch;
  try {
    if (typeof loadPyodide !== "function") {
      importScripts(scriptUrl("pyodide.js"));
    }
    if (typeof _createPyodideModule !== "function") {
      importScripts(scriptUrl("pyodide.asm.js"));
    }
    self.fetch = function (input, init) {
      // O Pyodide passa um objeto URL; aceita também string e Request.
      var url =
        typeof input === "string" ? input : input && (input.url || input.href);
      if (typeof url === "string" && url.indexOf(base) === 0) {
        var name = url.slice(base.length);
        if (ASSET_TYPES[name] && files[name]) {
          return Promise.resolve(
            new Response(files[name], { status: 200, headers: { "Content-Type": ASSET_TYPES[name] } }),
          );
        }
      }
      return originalFetch.call(self, input, init);
    };
    return await loadPyodide({ indexURL: base });
  } finally {
    // Pacotes extras e o código do aluno usam o `fetch` original.
    self.fetch = originalFetch;
    blobUrls.forEach(function (url) {
      URL.revokeObjectURL(url);
    });
  }
}

async function bootPyodide(runId, requestedBase, assets) {
  if (assets && typeof assets === "object") {
    try {
      return await loadPyodideFromAssets(runId, assets);
    } catch {
      // Cai para a rede, como antes.
    }
  }
  var base = isAllowedPyodideBase(requestedBase) ? requestedBase : PYODIDE_CDN_BASE;
  try {
    return await loadPyodideFrom(runId, base);
  } catch (error) {
    if (base === PYODIDE_CDN_BASE) {
      throw error;
    }
    return await loadPyodideFrom(runId, PYODIDE_CDN_BASE);
  }
}

// Um carregamento só: o aquecimento e a primeira execução esperam o mesmo boot.
var pyodidePromise = null;

function ensurePyodide(runId, requestedBase, assets) {
  if (pyodideInstance) {
    return Promise.resolve(pyodideInstance);
  }
  if (!pyodidePromise) {
    pyodidePromise = bootPyodide(runId, requestedBase, assets).then(
      function (instance) {
        pyodideInstance = instance;
        postProgress(runId, "ready", 100, "Python pronto.");
        return instance;
      },
      function (error) {
        pyodidePromise = null;
        throw error;
      },
    );
  }
  return pyodidePromise;
}

async function handleWarmMessage(msg) {
  try {
    await ensurePyodide(msg.runId, msg.cdnBase, msg.assets);
  } catch (err) {
    postProgress(
      msg.runId,
      "error",
      0,
      err && err.message ? String(err.message) : "Falha ao preparar o Python.",
    );
  }
}

var pythonRuntime = null;

function getPythonRuntime(pyodide) {
  if (!pythonRuntime) {
    var scope = pyodide.runPython("{'__name__': 'codit_runtime'}");
    pyodide.runPython(PYTHON_RUNTIME, { globals: scope, filename: "codit_runtime.py" });
    pythonRuntime = {
      runProgram: scope.get("run_program"),
      runLesson: scope.get("run_lesson"),
      runTrace: scope.get("run_trace"),
    };
  }
  return pythonRuntime;
}

async function handleExecMessage(msg) {
  var runId = msg.runId;
  var code = typeof msg.code === "string" ? msg.code : "";
  var projectFiles = msg.files && typeof msg.files === "object" ? msg.files : {};
  var entryFile = typeof msg.entryFile === "string" ? msg.entryFile : "main.py";
  var startedAt = Date.now();

  // Uma aba aberta antes da atualização espera só a mensagem final.
  function emit(type, value) {
    if (!msg.live) return;
    self.postMessage({ source: SANDBOX_RUNNER_SOURCE, runId: runId, type: type, value: value });
  }

  try {
    var pyodide = await ensurePyodide(runId, msg.cdnBase);
    postProgress(runId, "running", 100, "Executando código Python...");
    var parsed = JSON.parse(
      getPythonRuntime(pyodide).runProgram(
        code,
        JSON.stringify(projectFiles),
        entryFile,
        JSON.stringify(Array.isArray(msg.answers) ? msg.answers : null),
        typeof msg.seed === "number" ? msg.seed : Date.now(),
        emit,
      ),
    );
    self.postMessage({
      source: SANDBOX_RUNNER_SOURCE,
      runId: runId,
      stdout: parsed.stdout,
      stderr: parsed.stderr,
      truncated: parsed.truncated,
      executionMs: Math.max(1, Date.now() - startedAt),
      timedOut: false,
      runtimeError: parsed.runtimeError,
      question: parsed.question,
    });
  } catch (err) {
    var message =
      err && err.message
        ? String(err.message)
        : "Falha ao executar código Python no Pyodide.";
    postProgress(runId, "error", 0, message);
    self.postMessage({
      source: SANDBOX_RUNNER_SOURCE,
      runId: runId,
      stdout: "",
      stderr: message,
      truncated: false,
      executionMs: Math.max(1, Date.now() - startedAt),
      timedOut: false,
      runtimeError: message,
      crashed: true,
    });
  }
}

async function handleLessonRunMessage(msg) {
  var runId = msg.runId;
  var userCode = typeof msg.userCode === "string" ? msg.userCode : "";
  var testCases = Array.isArray(msg.testCases) ? msg.testCases : [];
  var startedAt = Date.now();

  try {
    var pyodide = await ensurePyodide(runId, msg.cdnBase);
    postProgress(runId, "running", 100, "Executando testes em Python...");

    var parsed = JSON.parse(
      getPythonRuntime(pyodide).runLesson(userCode, JSON.stringify(testCases)),
    );
    self.postMessage({
      source: LESSON_RUNNER_SOURCE,
      runId: runId,
      executionMs: Math.max(1, Date.now() - startedAt),
      timedOut: false,
      runtimeError: parsed.runtimeError || null,
      consoleLines: Array.isArray(parsed.consoleLines) ? parsed.consoleLines : [],
      results: Array.isArray(parsed.results) ? parsed.results : [],
    });
  } catch (err) {
    var message =
      err && err.message
        ? String(err.message)
        : "Falha ao executar Python no Pyodide.";
    postProgress(runId, "error", 0, message);
    self.postMessage({
      source: LESSON_RUNNER_SOURCE,
      runId: runId,
      executionMs: Math.max(1, Date.now() - startedAt),
      timedOut: false,
      runtimeError: message,
      consoleLines: [],
      results: testCases.map(function (tc) {
        return {
          id: tc.id,
          label: tc.label,
          expression: tc.expression,
          passed: false,
          expectedFormatted: JSON.stringify(tc.expected),
          actualFormatted: "erro",
          errorMessage: message,
        };
      }),
    });
  }
}

var TRACE_SOURCE = "codit-pyodide-trace";
var TRACE_MAX_STEPS = 1000;

// Execução passo a passo: sys.settrace só nos frames do código do aluno.
async function handleTraceMessage(msg) {
  var runId = msg.runId;
  var code = typeof msg.code === "string" ? msg.code : "";
  var expression = typeof msg.expression === "string" ? msg.expression : "";
  var startedAt = Date.now();

  try {
    var pyodide = await ensurePyodide(runId, msg.cdnBase);
    postProgress(runId, "running", 100, "Executando passo a passo...");

    var parsed = JSON.parse(
      getPythonRuntime(pyodide).runTrace(code, expression, TRACE_MAX_STEPS),
    );
    parsed.source = TRACE_SOURCE;
    parsed.runId = runId;
    parsed.executionMs = Math.max(1, Date.now() - startedAt);
    self.postMessage(parsed);
  } catch (err) {
    var message =
      err && err.message ? String(err.message) : "Falha ao executar Python passo a passo.";
    postProgress(runId, "error", 0, message);
    self.postMessage({
      source: TRACE_SOURCE,
      runId: runId,
      failure: message,
      executionMs: Math.max(1, Date.now() - startedAt),
    });
  }
}

self.onmessage = function (event) {
  var msg = event && event.data;
  if (!msg || typeof msg !== "object") {
    return;
  }
  if (msg.type === "warm") {
    void handleWarmMessage(msg);
    return;
  }
  if (msg.type === "exec") {
    void handleExecMessage(msg);
    return;
  }
  if (msg.type === "trace") {
    void handleTraceMessage(msg);
    return;
  }
  if (msg.type === "run") {
    void handleLessonRunMessage(msg);
  }
};
