import { describe, expect, it } from "vitest";
import {
  applyDiffHunk,
  buildFileDiffResult,
  computeLineDiff,
  computeProjectVersionDiff,
  findHunkStarts,
  readDiffBefore,
} from "@/modules/sandbox/sandbox-diff";

describe("sandbox-diff", () => {
  it("computes line-by-line additions, removals, and unchanged lines", () => {
    const before = "const a = 1;\nconst b = 2;\nconsole.log(a + b);";
    const after = "const a = 1;\nconst b = 3;\nconst c = 4;\nconsole.log(a + b);";

    const lines = computeLineDiff(before, after);
    expect(lines.map((l) => `${l.type}:${l.content}`)).toEqual([
      "unchanged:const a = 1;",
      "removed:const b = 2;",
      "added:const b = 3;",
      "added:const c = 4;",
      "unchanged:console.log(a + b);",
    ]);

    const result = buildFileDiffResult("script.js", before, after);
    expect(result.added).toBe(2);
    expect(result.removed).toBe(1);
    expect(result.unchanged).toBe(2);
    expect(result.hasChanges).toBe(true);
  });

  it("reports no changes when contents are identical", () => {
    const result = buildFileDiffResult("main.py", "print(1)\n", "print(1)\n");
    expect(result.hasChanges).toBe(false);
    expect(result.added).toBe(0);
    expect(result.removed).toBe(0);
  });

  it("compares all three files for multi-file web projects", () => {
    const diffs = computeProjectVersionDiff(
      {
        language: "html_css_js",
        sourceCode: "",
        files: {
          "index.html": "<h1>Atual</h1>",
          "styles.css": "h1 { color: red; }",
          "script.js": "console.log(1);",
        },
      },
      {
        primary_language: "html_css_js",
        source_code: "",
        files: {
          "index.html": "<h1>Antigo</h1>",
          "styles.css": "h1 { color: red; }",
          "script.js": "console.log(1);\nconsole.log(2);",
        },
      },
    );

    expect(diffs).toHaveLength(3);
    expect(diffs[0]?.fileName).toBe("index.html");
    expect(diffs[0]?.hasChanges).toBe(true);
    expect(diffs[1]?.fileName).toBe("styles.css");
    expect(diffs[1]?.hasChanges).toBe(false);
    expect(diffs[2]?.fileName).toBe("script.js");
    expect(diffs[2]?.added).toBe(1);
  });

  it("traz só o trecho escolhido e mantém os outros", () => {
    const lines = computeLineDiff("a\nB novo\nc\nd\nE novo", "a\nb\nc\nd\ne");
    const starts = findHunkStarts(lines);
    expect(starts).toHaveLength(2);
    expect(applyDiffHunk(lines, starts[0]!)).toBe("a\nb\nc\nd\nE novo");
    expect(applyDiffHunk(lines, starts[1]!)).toBe("a\nB novo\nc\nd\ne");
  });

  it("trazer todos os trechos, um a um, dá sempre a versão comparada", () => {
    let seed = 7;
    const next = (max: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * max);
    };
    const randomText = () => Array.from({ length: next(12) }, () => ["a", "b", "c", ""][next(4)]).join("\n");
    for (let round = 0; round < 2_000; round += 1) {
      const after = randomText();
      let current = randomText();
      expect(readDiffBefore(computeLineDiff(current, after))).toBe(current);
      for (let guard = 0; guard < 30; guard += 1) {
        const lines = computeLineDiff(current, after);
        const [start] = findHunkStarts(lines);
        if (start === undefined) break;
        current = applyDiffHunk(lines, start);
      }
      expect(current).toBe(after);
    }
  });
});
