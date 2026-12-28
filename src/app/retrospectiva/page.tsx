import type { Metadata } from "next";
import { WrappedExperience } from "@/components/wrapped/wrapped-experience";

export const metadata: Metadata = {
  title: "Seu ano no Codit",
  description: "Sua retrospectiva de estudos no Codit: lições, sequência, linguagens e conquistas do ano.",
  robots: { index: false },
};

export default function RetrospectivaPage() {
  return <WrappedExperience />;
}
