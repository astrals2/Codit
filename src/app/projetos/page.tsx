import type { Metadata } from "next";
import { ProjectsWorkspace } from "@/components/projects/projects-workspace";

export const metadata: Metadata = {
  title: "Projetos",
  description:
    "Estúdio com vários arquivos, versões, prévia ao lado do código e edição em dupla. Web, Python e SQL rodam no navegador.",
};

export default function ProjetosPage() {
  return <ProjectsWorkspace />;
}
