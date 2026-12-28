import type { Metadata } from "next";
import { Suspense } from "react";
import { PublicProjectPage } from "@/components/social/public-project-page";
import { SkeletonList } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Projeto no Codit",
  description:
    "Veja o código e rode um projeto público feito no Codit, sem precisar de conta.",
  // O conteúdo depende da busca da URL: um canonical único juntaria tudo.
  alternates: {},
};

export default function PublicProjectRoute() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
          <SkeletonList count={3} label="Carregando projeto..." />
        </main>
      }
    >
      <PublicProjectPage />
    </Suspense>
  );
}
