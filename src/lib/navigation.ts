import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";

export type NavIconKey =
  | "home"
  | "tracks"
  | "projects"
  | "community"
  | "messages"
  | "classroom"
  | "profile"
  | "admin";

export interface PrimaryNavItem {
  href: string;
  label: string;
  shortLabel: string;
  description: string;
  labelKey: TranslationKey;
  shortLabelKey: TranslationKey;
  descriptionKey: TranslationKey;
  icon: NavIconKey;
}

export const PRIMARY_NAV_ITEMS: readonly PrimaryNavItem[] = [
  {
    href: "/",
    label: "Início",
    shortLabel: "Início",
    description: "Visão geral do Codit",
    labelKey: "nav.home",
    shortLabelKey: "nav.homeShort",
    descriptionKey: "nav.homeDesc",
    icon: "home",
  },
  {
    href: "/trilhas",
    label: "Trilhas",
    shortLabel: "Trilhas",
    description: "Trilhas práticas com testes e Octopy",
    labelKey: "nav.tracks",
    shortLabelKey: "nav.tracksShort",
    descriptionKey: "nav.tracksDesc",
    icon: "tracks",
  },
  {
    href: "/projetos",
    label: "Projetos",
    shortLabel: "Projetos",
    description: "Estúdio e Sandbox de código",
    labelKey: "nav.projects",
    shortLabelKey: "nav.projects",
    descriptionKey: "nav.projectsDesc",
    icon: "projects",
  },
  {
    href: "/comunidade",
    label: "Comunidade",
    shortLabel: "Comunidade",
    description: "Feed de projetos e busca por @",
    labelKey: "nav.community",
    shortLabelKey: "nav.community",
    descriptionKey: "nav.communityDesc",
    icon: "community",
  },
  {
    href: "/mensagens",
    label: "Mensagens",
    shortLabel: "Mensagens",
    description: "Mensagens entre amigos, grupos e voz",
    labelKey: "nav.messages",
    shortLabelKey: "nav.messagesShort",
    descriptionKey: "nav.messagesDesc",
    icon: "messages",
  },
  {
    href: "/turmas",
    label: "Turmas",
    shortLabel: "Turmas",
    description: "Turmas com professor, lições com prazo e aula ao vivo",
    labelKey: "nav.classrooms",
    shortLabelKey: "nav.classrooms",
    descriptionKey: "nav.classroomsDesc",
    icon: "classroom",
  },
  {
    href: "/conta#security",
    label: "Configurações",
    shortLabel: "Ajustes",
    description: "Senha, privacidade, voz e aparência",
    labelKey: "nav.profile",
    shortLabelKey: "nav.profileShort",
    descriptionKey: "nav.profileDesc",
    icon: "profile",
  },
];

export const SHELL_NAV_ITEMS: readonly PrimaryNavItem[] = [
  {
    href: "/",
    label: "Início",
    shortLabel: "Início",
    description: "Visão geral do Codit",
    labelKey: "nav.home",
    shortLabelKey: "nav.homeShort",
    descriptionKey: "nav.homeDesc",
    icon: "home",
  },
  {
    href: "/trilhas",
    label: "Trilhas",
    shortLabel: "Trilhas",
    description: "Trilhas práticas com testes e Octopy",
    labelKey: "nav.tracks",
    shortLabelKey: "nav.tracksShort",
    descriptionKey: "nav.tracksDesc",
    icon: "tracks",
  },
  {
    href: "/projetos",
    label: "Projetos",
    shortLabel: "Projetos",
    description: "Estúdio e Sandbox de código",
    labelKey: "nav.projects",
    shortLabelKey: "nav.projectsShort",
    descriptionKey: "nav.projectsDesc",
    icon: "projects",
  },
  {
    href: "/comunidade",
    label: "Comunidade",
    shortLabel: "Comunidade",
    description: "Feed de projetos e busca por @",
    labelKey: "nav.community",
    shortLabelKey: "nav.communityShort",
    descriptionKey: "nav.communityDesc",
    icon: "community",
  },
  {
    href: "/mensagens",
    label: "Mensagens",
    shortLabel: "Mensagens",
    description: "Mensagens entre amigos, grupos e voz",
    labelKey: "nav.messages",
    shortLabelKey: "nav.messagesShort",
    descriptionKey: "nav.messagesDesc",
    icon: "messages",
  },
  {
    href: "/turmas",
    label: "Turmas",
    shortLabel: "Turmas",
    description: "Turmas com professor, lições com prazo e aula ao vivo",
    labelKey: "nav.classrooms",
    shortLabelKey: "nav.classrooms",
    descriptionKey: "nav.classroomsDesc",
    icon: "classroom",
  },
];

export const ADMIN_NAV_ITEM: PrimaryNavItem = {
  href: "/admin",
  label: "Painel Admin",
  shortLabel: "Admin",
  description: "Emblemas e administradores",
  labelKey: "nav.admin",
  shortLabelKey: "nav.adminShort",
  descriptionKey: "nav.adminDesc",
  icon: "admin",
};

export function resolveRouteTitleKey(
  pathname: string | null | undefined,
): TranslationKey {
  const normalizedPath = normalizePathname(pathname);
  if (normalizedPath === "/") return "nav.route.home";
  if (normalizedPath.startsWith("/trilhas/licao")) return "nav.route.lesson";
  if (normalizedPath.startsWith("/trilhas")) return "nav.route.tracks";
  if (normalizedPath.startsWith("/projetos")) return "nav.route.projects";
  if (normalizedPath.startsWith("/comunidade/perfil")) return "nav.route.profile";
  if (normalizedPath.startsWith("/comunidade")) return "nav.route.community";
  if (normalizedPath.startsWith("/mensagens")) return "nav.route.messages";
  if (normalizedPath.startsWith("/conta")) return "nav.route.account";
  if (normalizedPath.startsWith("/privacidade")) return "nav.route.privacy";
  if (normalizedPath.startsWith("/termos")) return "nav.route.terms";
  if (normalizedPath.startsWith("/certificado")) return "nav.route.certificate";
  if (normalizedPath === "/p") return "studioPlus.publicPage.routeTitle";
  if (normalizedPath === "/demo") return "nav.route.demo";
  if (normalizedPath === "/turmas") return "classroom.link";
  if (normalizedPath === "/conectar") return "nav.route.connect";
  if (normalizedPath.startsWith("/admin")) return "nav.route.admin";
  if (normalizedPath.startsWith("/auth")) return "nav.route.auth";
  if (normalizedPath.startsWith("/offline")) return "nav.route.offline";
  return "nav.route.home";
}

export function resolveRouteTitle(pathname: string | null | undefined): string {
  const normalizedPath = normalizePathname(pathname);
  if (normalizedPath === "/") return "Codit";
  if (normalizedPath.startsWith("/trilhas/licao")) return "Lição";
  if (normalizedPath.startsWith("/trilhas")) return "Trilhas";
  if (normalizedPath.startsWith("/projetos")) return "Estúdio";
  if (normalizedPath.startsWith("/comunidade/perfil")) return "Perfil";
  if (normalizedPath.startsWith("/comunidade")) return "Comunidade";
  if (normalizedPath.startsWith("/mensagens")) return "Mensagens";
  if (normalizedPath.startsWith("/conta")) return "Minha conta";
  if (normalizedPath.startsWith("/privacidade")) return "Privacidade";
  if (normalizedPath.startsWith("/termos")) return "Termos de Uso";
  if (normalizedPath.startsWith("/certificado")) return "Certificado";
  if (normalizedPath === "/p") return "Projeto público";
  if (normalizedPath === "/demo") return "Demonstração";
  if (normalizedPath === "/turmas") return "Turmas";
  if (normalizedPath === "/conectar") return "Conectar aparelho";
  if (normalizedPath.startsWith("/admin")) return "Painel Admin";
  if (normalizedPath.startsWith("/auth")) return "Entrar";
  if (normalizedPath.startsWith("/offline")) return "Offline";
  return "Codit";
}

export function normalizePathname(pathname: string | null | undefined): string {
  const trimmed = pathname?.trim();
  if (!trimmed) {
    return "/";
  }

  const withLeadingSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  if (withLeadingSlash === "/") {
    return "/";
  }

  const withoutTrailing = withLeadingSlash.replace(/\/+$/, "");
  return withoutTrailing || "/";
}

export function isNavItemActive(
  pathname: string | null | undefined,
  href: string,
): boolean {
  const normalizedPath = normalizePathname(pathname);
  const normalizedHref = normalizePathname(href);

  if (normalizedHref === "/") {
    return normalizedPath === "/";
  }

  return (
    normalizedPath === normalizedHref ||
    normalizedPath.startsWith(`${normalizedHref}/`)
  );
}

/** Ferramentas locais do desktop (SEC-01) e janela destacada: sem camadas sociais. */
export function isIsolatedToolWindowPath(
  pathname: string | null | undefined,
): boolean {
  const normalizedPath = normalizePathname(pathname);
  return (
    normalizedPath === "/projetos/ferramentas" ||
    normalizedPath === "/projetos/janela"
  );
}

export function shouldShowTopNavbar(
  pathname: string | null | undefined,
): boolean {
  const normalizedPath = normalizePathname(pathname);
  return (
    normalizedPath !== "/auth/callback" &&
    normalizedPath !== "/auth/native-callback" &&
    normalizedPath !== "/projetos/janela" &&
    normalizedPath !== "/projetos/ferramentas"
  );
}
