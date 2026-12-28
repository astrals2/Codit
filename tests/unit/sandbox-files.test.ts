import { describe, expect, it } from "vitest";
import {
  buildProjectZipFileName,
  compileProjectFilesToSource,
  exportProjectToZipBytes,
  extractFilesFromLegacySource,
  importProjectFromEntries,
  importProjectFromZipBytes,
  resolveEntryFile,
  resolveProjectFiles,
  SANDBOX_FILE_LIMITS,
  SandboxFileImportError,
} from "@/modules/sandbox/sandbox-files";
import {
  validateProjectFilePath,
  validateProjectFilesMap,
  validateProjectFolderPath,
} from "@/modules/sandbox/sandbox-files-config";

describe("sandbox-files", () => {
  it("extracts inline style, script, and body markup from legacy html_css_js source", () => {
    const legacy = `<!doctype html>
<html>
  <head>
    <style>
      body { color: red; }
    </style>
  </head>
  <body>
    <h1>Olá Codit</h1>
    <script>
      console.log("ok");
    </script>
  </body>
</html>`;

    const files = extractFilesFromLegacySource("html_css_js", legacy);
    expect(files["index.html"]).toContain("<h1>Olá Codit</h1>");
    expect(files["styles.css"]).toContain("body { color: red; }");
    expect(files["script.js"]).toContain('console.log("ok");');
  });

  it("compiles 3 files into standalone HTML while escaping closing style/script tags", () => {
    const compiled = compileProjectFilesToSource("html_css_js", {
      "index.html": "<main>Teste</main>",
      "styles.css": "main { color: blue; }</style>",
      "script.js": 'console.log("</script>");',
    });

    expect(compiled).toContain("<main>Teste</main>");
    expect(compiled).toContain("\\3c/style>");
    expect(compiled).toContain("<\\/script>");
  });

  it("inlines relative stylesheet and script references in multi-file HTML projects", () => {
    const compiled = compileProjectFilesToSource(
      "html_css_js",
      {
        "index.html":
          '<!doctype html><html><head><link rel="stylesheet" href="css/theme.css" /></head><body><script src="js/app.js"></script></body></html>',
        "css/theme.css": "body { background: #111; }",
        "js/app.js": 'console.log("modular");',
      },
      "index.html",
    );

    expect(compiled).toContain('data-codit-file="css/theme.css"');
    expect(compiled).toContain("background: #111");
    expect(compiled).toContain('data-codit-file="js/app.js"');
    expect(compiled).toContain('console.log("modular")');
  });

  it("preserves persisted files when available and falls back to legacy source otherwise", () => {
    const persisted = resolveProjectFiles("html_css_js", "<p>old</p>", {
      "index.html": "<p>new</p>",
      "styles.css": "p { margin: 0; }",
      "script.js": "console.log(1);",
    });
    expect(persisted["index.html"]).toBe("<p>new</p>");

    const legacyJs = resolveProjectFiles("javascript", "console.log(42);", null);
    expect(legacyJs["script.js"]).toBe("console.log(42);");
    expect(compileProjectFilesToSource("javascript", legacyJs)).toBe(
      "console.log(42);",
    );

    const legacyPy = resolveProjectFiles("python", "print(1)", null);
    expect(legacyPy).toEqual({ "main.py": "print(1)" });
    expect(resolveEntryFile("python", legacyPy, null)).toBe("main.py");
  });

  it("round-trips multi-file web and python projects with folders via zip export and reimport", () => {
    const originalFiles = {
      "index.html": "<section><h1>Olá Zip</h1></section>",
      "styles.css": "h1 { color: #f59e0b; }",
      "src/script.js": 'console.log("roundtrip");',
    };

    const zipBytes = exportProjectToZipBytes({
      language: "html_css_js",
      sourceCode: compileProjectFilesToSource("html_css_js", originalFiles),
      files: originalFiles,
    });
    const reimported = importProjectFromZipBytes(zipBytes, {
      currentLanguage: "html_css_js",
    });

    expect(reimported.language).toBe("html_css_js");
    expect(reimported.files).toEqual(originalFiles);
    expect(reimported.skippedFiles).toEqual([]);
    expect(buildProjectZipFileName("Calculadora de IMC!")).toBe(
      "calculadora-de-imc.zip",
    );

    const pyFiles = {
      "main.py": "from utils.math_ops import soma\nprint(soma(2, 3))\n",
      "utils/math_ops.py": "def soma(a, b):\n    return a + b\n",
    };
    const pyZip = exportProjectToZipBytes({
      language: "python",
      sourceCode: pyFiles["main.py"],
      files: pyFiles,
    });
    const pyReimported = importProjectFromZipBytes(pyZip);
    expect(pyReimported.language).toBe("python");
    expect(pyReimported.files).toEqual(pyFiles);
    expect(pyReimported.entryFile).toBe("main.py");
  });

  it("validates path traversal, depth, name length, extension allowlist, and project limits", () => {
    expect(validateProjectFilePath("../secret.py").valid).toBe(false);
    expect(validateProjectFilePath("/etc/passwd.txt").valid).toBe(false);
    expect(validateProjectFilePath("src\\app.js").valid).toBe(false);
    expect(validateProjectFilePath("a/b/c/d/too_deep.py").valid).toBe(false);
    expect(validateProjectFilePath("a/b/c/ok_depth.py").valid).toBe(true);
    expect(validateProjectFilePath(`${"a".repeat(61)}.py`).valid).toBe(false);
    expect(validateProjectFilePath("malware.exe").valid).toBe(false);
    expect(validateProjectFilePath("notes.txt").valid).toBe(true);
    expect(validateProjectFolderPath("a/b/c").valid).toBe(true);
    expect(validateProjectFolderPath("a/b/c/d").valid).toBe(false);

    const twentyOneFiles: Record<string, string> = {};
    for (let i = 1; i <= SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT + 1; i += 1) {
      twentyOneFiles[`file_${i}.py`] = `x = ${i}`;
    }
    const overLimit = validateProjectFilesMap(twentyOneFiles);
    expect(overLimit.valid).toBe(false);
    expect(overLimit.error).toContain("20 arquivos");

    const overFileChars = validateProjectFilesMap({
      "main.py": "a".repeat(SANDBOX_FILE_LIMITS.MAX_CHARS_PER_FILE + 1),
    });
    expect(overFileChars.valid).toBe(false);

    const overTotalChars: Record<string, string> = {};
    for (let i = 1; i <= 6; i += 1) {
      overTotalChars[`f${i}.txt`] = "x".repeat(180_000);
    }
    expect(validateProjectFilesMap(overTotalChars).valid).toBe(false);
  });

  it("reports skipped files on import instead of failing when valid files exist", () => {
    const result = importProjectFromEntries([
      { name: "main.py", content: "print(1)" },
      { name: "binary.exe", content: "bad" },
      { name: "../escape.py", content: "bad" },
    ]);

    expect(result.importedFileNames).toEqual(["main.py"]);
    expect(result.skippedFiles).toHaveLength(2);
    expect(result.skippedFiles[0]?.name).toBe("binary.exe");
    expect(result.skippedFiles[1]?.name).toBe("../escape.py");

    expect(() =>
      importProjectFromEntries([
        {
          name: "main.py",
          content: "a".repeat(SANDBOX_FILE_LIMITS.MAX_CHARS_PER_FILE + 1),
        },
      ]),
    ).toThrow(SandboxFileImportError);
  });

  it("executa o arquivo principal de projeto sem index.html, em vez de mostrá-lo como página", () => {
    const js = 'console.log("oi");';
    expect(compileProjectFilesToSource("javascript", { "main.js": js }, "main.js")).toBe(js);
    expect(compileProjectFilesToSource("css", { "tema.css": "p{color:red}" }, "tema.css")).toBe("p{color:red}");
    const web = compileProjectFilesToSource("html_css_js", { "main.js": js, "styles.css": "p{}" }, "main.js");
    expect(web).toContain(`<script data-codit-file="main.js">\n${js}`);
    expect(web).toContain("p{}");
    // Com página própria, só roda o que ela pede, uma vez.
    const page = compileProjectFilesToSource(
      "html_css_js",
      { "index.html": '<script src="main.js"></script>', "main.js": js },
      "main.js",
    );
    expect(page.split(js)).toHaveLength(2);
  });
});
