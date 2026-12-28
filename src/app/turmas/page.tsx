import type { Metadata } from "next";
import { ClassroomsWorkspace } from "@/components/classroom/classrooms-workspace";

export const metadata: Metadata = {
  title: "Turmas de programação ao vivo",
  description:
    "Acompanhe a turma enquanto ela programa: quem pediu ajuda, quais testes falham e o código de cada aluno. Veja um exemplo sem criar conta.",
};

export default function TurmasPage() {
  return <ClassroomsWorkspace />;
}
