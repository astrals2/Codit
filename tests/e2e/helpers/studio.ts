import {
  expect,
  type FrameLocator,
  type Locator,
  type Page,
} from "@playwright/test";

type StudioLanguage = "javascript" | "html_css_js" | "react" | "python";

const ENTRY_FILES: Record<StudioLanguage, RegExp> = {
  javascript: /^script\.js(\s|$)/,
  html_css_js: /^index\.html(\s|$)/,
  react: /^App\.jsx(\s|$)/,
  python: /^main\.py(\s|$)/,
};

/** O Estúdio com um projeto novo, pronto para trocar de linguagem e executar. */
export class StudioDriver {
  readonly preview: FrameLocator;
  readonly console: Locator;

  private constructor(private readonly page: Page) {
    this.preview = page.frameLocator(
      'iframe[title^="Pré-visualização isolada"]',
    );
    this.console = page.getByRole("log");
  }

  static async open(page: Page): Promise<StudioDriver> {
    await page.goto("/projetos");
    await page.getByRole("button", { name: "Novo projeto" }).first().click();
    await page
      .getByRole("dialog", { name: "Em qual linguagem você quer programar?" })
      .getByRole("button", { name: "HTML / CSS / JS" })
      .click();
    await page.getByRole("button", { name: "Detalhes", exact: true }).click();
    return new StudioDriver(page);
  }

  async run(language: StudioLanguage, code: string): Promise<void> {
    await this.write(language, code);
    await this.page
      .getByRole("button", {
        name: language === "python" ? "Executar Python" : "Executar",
        exact: true,
      })
      .first()
      .click();
  }

  async write(language: StudioLanguage, code: string): Promise<void> {
    await this.page.locator("#codit-studio-language").selectOption(language);
    await this.page.getByRole("button", { name: /Restaurar modelo/ }).click();
    const confirm = this.page.getByRole("button", { name: "Sim", exact: true });
    if (await confirm.isVisible()) await confirm.click();
    await this.page
      .getByRole("dialog", { name: "Novo mini-projeto" })
      .getByRole("button", { name: ENTRY_FILES[language] })
      .first()
      .click();

    const editor = this.page.locator(".cm-content:visible").first();
    await editor.click();
    await this.page.keyboard.press("Control+A");
    await this.page.keyboard.press("Backspace");
    await this.page.keyboard.insertText(code);
    await expect(editor).toHaveText(code.replace(/\n/g, ""));
  }
}
