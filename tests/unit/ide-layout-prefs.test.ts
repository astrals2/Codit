import { describe, expect, it } from "vitest";
import {
  clampBottomHeight,
  clampSidebarWidth,
  DEFAULT_IDE_LAYOUT_PREFS,
} from "@/components/account/project-studio/ide-layout-prefs";
import { MOBILE_CODE_SHORTCUTS } from "@/components/account/project-studio/mobile-code-toolbar";
import { mapFilePathToEditorLanguage } from "@/components/sandbox/editor-language";

describe("IDE layout prefs & mobile toolbar helpers", () => {
  it("clamps sidebar width and bottom panel height within safe bounds", () => {
    expect(clampSidebarWidth(50)).toBe(176);
    expect(clampSidebarWidth(999)).toBe(420);
    expect(clampSidebarWidth(260)).toBe(260);
    expect(clampSidebarWidth(Number.NaN)).toBe(
      DEFAULT_IDE_LAYOUT_PREFS.sidebarWidth,
    );

    expect(clampBottomHeight(40)).toBe(140);
    expect(clampBottomHeight(900)).toBe(540);
    expect(clampBottomHeight(280)).toBe(280);
  });

  it("maps file extensions to CodeMirror editor languages", () => {
    expect(mapFilePathToEditorLanguage("src/index.html", "python")).toBe("html");
    expect(mapFilePathToEditorLanguage("css/theme.css", "python")).toBe("css");
    expect(mapFilePathToEditorLanguage("utils/app.js", "python")).toBe(
      "javascript",
    );
    expect(mapFilePathToEditorLanguage("types.ts", "javascript")).toBe(
      "typescript",
    );
    expect(mapFilePathToEditorLanguage("App.jsx", "javascript")).toBe("jsx");
    expect(mapFilePathToEditorLanguage("main.py", "python")).toBe("plain");
  });

  it("provides mobile shortcut keys including Tab, brackets, quotes, and cursor arrows", () => {
    const labels = MOBILE_CODE_SHORTCUTS.map((item) => item.label);
    expect(labels).toContain("Tab");
    expect(labels).toContain("( )");
    expect(labels).toContain("[ ]");
    expect(labels).toContain("{ }");
    expect(labels).toContain("←");
    expect(labels).toContain("→");
  });
});
