"use client";

import type { ReactNode } from "react";
import { LanguageIcon } from "@/components/sandbox/language-icon";
import { UserAvatar } from "@/components/social/user-avatar";
import type { ProfileAvatarFrame } from "@/lib/supabase/database.types";
import {
  findLanguageForSkill,
  getAvatarFrameMeta,
} from "@/modules/profiles/profile-themes";
import { useI18n } from "@/modules/i18n/i18n-provider";

const ICON_PATHS = {
  github:
    "M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.800-.3 5.500-1.400 5.500-6a4.600 4.600 0 0 0-1.300-3.200 4.200 4.200 0 0 0-.1-3.200s-1.100-.3-3.500 1.3a12.300 12.300 0 0 0-6.200 0C6.500 2.800 5.400 3.100 5.400 3.100a4.200 4.200 0 0 0-.1 3.200A4.600 4.600 0 0 0 4 9.500c0 4.600 2.700 5.700 5.500 6-.6.600-.6 1.200-.5 2V21",
  linkedin:
    "M4 9h4v11H4zM6 6.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3ZM11 9h3.8v1.600c.600-1 1.900-1.900 3.600-1.900 2.700 0 3.600 1.800 3.600 4.600V20h-4v-6c0-1.300-.3-2.300-1.600-2.300-1.500 0-1.900 1.100-1.900 2.500V20h-4z",
  globe:
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c2.500 2.400 3.700 5.400 3.700 9S14.500 18.600 12 21c-2.500-2.400-3.700-5.400-3.700-9S9.500 5.400 12 3Z",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z",
  book: "M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2Zm0 15a2 2 0 0 0 2 1h13v-3",
  eye: "M2 12s3.500-6 10-6 10 6 10 6-3.500 6-10 6S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  pin: "M12 21s-6-5.350-6-10.500a6 6 0 1 1 12 0C18 15.650 12 21 12 21Zm0-8.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  camera:
    "M4 8h3l2-3h6l2 3h3v11H4Zm8 8.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7Z",
  link: "M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1",
  star: "M12 3.500l2.600 5.300 5.900.9-4.250 4.150 1 5.850L12 16.950 6.750 19.700l1-5.850L3.500 9.700l5.900-.9Z",
  smile:
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.500 14s1.200 1.800 3.500 1.800 3.500-1.800 3.500-1.800M9 9.500h.01M15 9.500h.01",
} as const;

export function ProfileIcon({
  name,
  size = 16,
}: {
  name: keyof typeof ICON_PATHS;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

export function ProfileAvatar({
  name,
  username,
  avatarUrl,
  avatarPath,
  frame,
  dot,
}: {
  name: string;
  username?: string | null;
  avatarUrl?: string | null;
  avatarPath?: string | null;
  frame: ProfileAvatarFrame;
  /** Indicador de presença sobreposto no canto inferior direito. */
  dot?: ReactNode;
}) {
  const animated = frame === "glow" || frame === "gradient";
  const frameClass = animated
    ? "codit-avatar-ring p-[3px]"
    : getAvatarFrameMeta(frame).wrapperClass;

  return (
    <div className="relative inline-flex shrink-0">
      <div className={`rounded-full ${frameClass}`}>
        <div className="flex rounded-full bg-[var(--bg-surface)] p-[3px]">
          <UserAvatar
            name={name}
            username={username}
            avatarUrl={avatarUrl}
            avatarPath={avatarPath}
            size="xl"
            className="!rounded-full border-0"
          />
        </div>
      </div>
      {dot ? <span className="absolute bottom-0.5 right-0.5">{dot}</span> : null}
    </div>
  );
}

const LINK_CLASS =
  "inline-flex min-h-10 max-w-full items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-[border-color,transform] hover:border-[var(--profile-accent,var(--accent-primary))] active:scale-[0.97]";

export function ProfileSocialLinks({
  githubUsername,
  linkedinUrl,
  websiteUrl,
  extraLinks = [],
}: {
  githubUsername?: string | null;
  linkedinUrl?: string | null;
  websiteUrl?: string | null;
  /** Redes do perfil profissional (já validadas em `portfolio-service`). */
  extraLinks?: ReadonlyArray<{ id: string; label: string; href: string }>;
}) {
  const { t } = useI18n();
  const links = [
    githubUsername
      ? {
          icon: "github" as const,
          label: githubUsername,
          name: `GitHub: @${githubUsername}`,
          href: `https://github.com/${encodeURIComponent(githubUsername)}`,
        }
      : null,
    linkedinUrl
      ? { icon: "linkedin" as const, label: "LinkedIn", name: "LinkedIn", href: linkedinUrl }
      : null,
    websiteUrl
      ? { icon: "globe" as const, label: t("profileIdentity.websitePortfolio"), name: t("profileIdentity.websitePortfolio"), href: websiteUrl }
      : null,
    ...extraLinks.map((link) => ({
      icon: "link" as const,
      key: link.id,
      label: link.label,
      name: link.label,
      href: link.href,
    })),
  ].filter((link) => link !== null);

  if (links.length === 0) {
    return null;
  }

  return (
    <ul className="flex flex-wrap gap-2">
      {links.map((link) => (
        <li
          key={"key" in link ? link.key : link.icon}
          className="min-w-0 max-w-full"
        >
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={link.name}
            className={LINK_CLASS}
          >
            <ProfileIcon name={link.icon} />
            <span className="truncate">{link.label}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ProfileSkillChips({ skills }: { skills: readonly string[] }) {
  const { t } = useI18n();
  if (skills.length === 0) {
    return null;
  }

  return (
    <ul aria-label={t("profileCustomizer.skills")} className="flex flex-wrap gap-2">
      {skills.map((skill) => {
        const language = findLanguageForSkill(skill);
        return (
          <li
            key={skill}
            className="inline-flex min-h-8 items-center gap-2 rounded-full border border-[color-mix(in_srgb,var(--profile-accent,var(--accent-primary))_40%,transparent)] bg-[var(--profile-accent-soft,var(--accent-soft))] px-3 text-xs font-medium text-[var(--text-primary)]"
          >
            {language ? <LanguageIcon language={language} size={14} /> : null}
            {skill}
          </li>
        );
      })}
    </ul>
  );
}
