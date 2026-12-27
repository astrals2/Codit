import type { Metadata } from "next";
import { DemoStudio } from "@/components/demo/demo-studio";

export const metadata: Metadata = {
  title: "Demonstração",
  description:
    "Edite e rode HTML, JavaScript, Python e SQL no navegador, sem criar conta. O código roda no seu aparelho.",
  alternates: { canonical: "/demo" },
};

export default function DemoPage() {
  return <DemoStudio />;
}
