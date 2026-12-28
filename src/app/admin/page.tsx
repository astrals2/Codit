import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin/admin-workspace";

export const metadata: Metadata = {
  title: "Painel Administrador · Codit",
  description: "Gerenciamento de emblemas e administradores da plataforma Codit.",
  robots: { index: false },
};

export default function AdminPage() {
  return <AdminWorkspace />;
}
