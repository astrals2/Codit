import type { Metadata } from "next";
import { CompanionScreen } from "@/components/messaging/companion/companion-screen";

export const metadata: Metadata = {
  title: "Conectar aparelho",
  description: "Use o celular como câmera ou microfone da chamada aberta no computador.",
  robots: { index: false, follow: false },
};

export default function ConectarPage() {
  return <CompanionScreen />;
}
