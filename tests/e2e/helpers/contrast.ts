import type { Locator, Page } from "@playwright/test";

export interface LowContrastText {
  ratio: number;
  text: string;
}

interface TextBox {
  text: string;
  color: string;
  opacity: number;
  minimum: number;
  box: [number, number, number, number];
}

const HIDE_TEXT =
  "*,*::before,*::after{-webkit-text-fill-color:transparent!important;text-shadow:none!important;transition:none!important;animation:none!important;caret-color:transparent!important}";

/**
 * Contraste do que a pessoa vê: a cor do texto contra os pixels desenhados
 * atrás dele. O axe não sabe medir vidro, gradiente nem fundo escurecido.
 */
export async function findLowContrastText(page: Page, scope: Locator): Promise<LowContrastText[]> {
  const items = await scope.evaluate((root): TextBox[] => {
    const found: TextBox[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const element = walker.currentNode.parentElement;
      const text = walker.currentNode.textContent?.trim() ?? "";
      if (!element || !text || element.closest("[aria-hidden=true],[inert],option,:disabled")) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const rect = [...range.getClientRects()].find((item) => item.width > 3 && item.height > 5);
      if (!rect) continue;
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      if (!top || !(top === element || element.contains(top) || top.contains(element))) continue;
      let opacity = 1;
      for (let node: Element | null = element; node; node = node.parentElement) {
        opacity *= Number(getComputedStyle(node).opacity);
      }
      const style = getComputedStyle(element);
      if (style.visibility !== "visible" || opacity < 0.1) continue;
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700);
      found.push({
        text: text.slice(0, 60),
        color: style.color,
        opacity,
        minimum: large ? 3 : 4.5,
        box: [rect.left, rect.top, rect.width, rect.height],
      });
    }
    return found;
  });

  const hidden = await page.addStyleTag({ content: HIDE_TEXT });
  const png = (await page.screenshot({ scale: "css" })).toString("base64");
  await hidden.evaluate((node) => (node as HTMLElement).remove());

  // Página em branco à parte: a CSP do app não deixa abrir a imagem em `data:`.
  const canvasPage = await page.context().newPage();
  try {
    return await canvasPage.evaluate(
      async ({ source, texts }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${source}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        context.drawImage(image, 0, 0);
        const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
        const parse = (css: string) => {
          probe.clearRect(0, 0, 1, 1);
          probe.fillStyle = css;
          probe.fillRect(0, 0, 1, 1);
          return [...probe.getImageData(0, 0, 1, 1).data];
        };
        const luminance = (rgb: number[]) => {
          const [r = 0, g = 0, b = 0] = rgb.map((value) => {
            const channel = value / 255;
            return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const low: { ratio: number; text: string }[] = [];
        for (const item of texts) {
          const [x, y, width, height] = item.box.map(Math.round) as [number, number, number, number];
          const pixels = context.getImageData(Math.max(0, x), Math.max(0, y), Math.max(1, width), Math.max(1, height)).data;
          const sum = [0, 0, 0];
          for (let i = 0; i < pixels.length; i += 4) {
            for (let c = 0; c < 3; c += 1) sum[c]! += pixels[i + c]!;
          }
          const background = sum.map((value) => value / (pixels.length / 4));
          const [r = 0, g = 0, b = 0, a = 255] = parse(item.color);
          const alpha = (a / 255) * item.opacity;
          const text = [r, g, b].map((value, c) => value * alpha + background[c]! * (1 - alpha));
          const [light, dark] = [luminance(text), luminance(background)].sort((p, q) => q - p) as [number, number];
          const ratio = (light + 0.05) / (dark + 0.05);
          if (ratio < item.minimum) low.push({ ratio: Number(ratio.toFixed(2)), text: item.text });
        }
        return low;
      },
      { source: png, texts: items },
    );
  } finally {
    await canvasPage.close();
  }
}
