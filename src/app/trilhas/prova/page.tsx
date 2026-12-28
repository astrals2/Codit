import type { Metadata } from "next";
import { Suspense } from "react";
import { TrackExam } from "@/components/learning/track-exam";
import { SkeletonList } from "@/components/ui/skeleton";

export const metadata: Metadata = {
  title: "Mini prova da trilha",
  description: "Cinco questões sobre a trilha. Acerte quatro para concluí-la e liberar o próximo nível.",
  robots: { index: false },
};

export default function ProvaPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
          <SkeletonList count={3} label="Carregando mini prova..." />
        </main>
      }
    >
      <TrackExam />
    </Suspense>
  );
}
