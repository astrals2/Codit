import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatDownloadSize, PUBLIC_RELEASE } from "@/lib/release-downloads";
import { CODIT_PUBLIC_WEB_ORIGIN } from "@/modules/social/public-project-link";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const sitemapPaths = [...read("public/sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map(
  (match) => match[1]!.replace(CODIT_PUBLIC_WEB_ORIGIN, ""),
);
const disallowed = [...read("public/robots.txt").matchAll(/^Disallow: (\S+)$/gm)].map(
  (match) => match[1]!,
);

describe("páginas públicas", () => {
  it("o sitemap só lista rotas que existem, liberadas para busca", () => {
    expect(sitemapPaths).toContain("/demo");
    for (const route of sitemapPaths) {
      const page = path.join(root, "src/app", route, "page.tsx");
      expect(existsSync(page), route).toBe(true);
      expect(readFileSync(page, "utf8"), route).not.toContain("index: false");
      expect(disallowed.some((prefix) => route.startsWith(prefix)), route).toBe(false);
    }
  });

  it("fica fora do sitemap o que pede login", () => {
    for (const route of ["/projetos", "/comunidade", "/mensagens", "/conta", "/admin", "/auth"]) {
      expect(sitemapPaths).not.toContain(route);
    }
  });

  it("os downloads apontam para a versão anunciada", () => {
    for (const asset of [PUBLIC_RELEASE.windows, PUBLIC_RELEASE.android]) {
      expect(asset.href).toContain(`/astrals2/Codit/releases/download/v${PUBLIC_RELEASE.version}/`);
    }
    expect(formatDownloadSize(PUBLIC_RELEASE.android.bytes, "pt-BR")).toBe("12,2 MB");
    expect(formatDownloadSize(PUBLIC_RELEASE.windows.bytes, "en")).toBe("24.7 MB");
  });
});
