export type ProfileRole = "student" | "admin" | "founder";

export type ProfileNameplateType = "none" | "preset" | "image";

export type ProfileNameplatePreset =
  | "none"
  | "nebula_glow"
  | "cyber_grid"
  | "aurora_wave"
  | "sunset_synth"
  | "emerald_circuit"
  | "royal_gold";

export type BadgeIconKey =
  | "crown"
  | "shield"
  | "verified"
  | "sparkles"
  | "code"
  | "bug_hunter"
  | "terminal"
  | "rocket"
  | "trophy"
  | "heart";

export type PublicDiscordBadge = {
  id: string;
  slug: string;
  name: string;
  description: string;
  color: string;
  icon_key: BadgeIconKey;
  icon_url: string | null;
  is_system: boolean;
  is_founder_exclusive: boolean;
};

export type BadgeRow = {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon_url: string | null;
  color: string;
  is_system: boolean;
  icon_key: BadgeIconKey;
  is_founder_exclusive: boolean;
  sort_order: number;
  auto_rule?: { kind: string; threshold: number } | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type BadgeInsert = {
  id?: string;
  slug: string;
  name: string;
  description: string;
  icon_url?: string | null;
  color?: string;
  is_system?: boolean;
  icon_key?: BadgeIconKey;
  is_founder_exclusive?: boolean;
  sort_order?: number;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type BadgeUpdate = {
  slug?: string;
  name?: string;
  description?: string;
  icon_url?: string | null;
  color?: string;
  is_system?: boolean;
  icon_key?: BadgeIconKey;
  is_founder_exclusive?: boolean;
  sort_order?: number;
  updated_at?: string;
};

export type UserBadgeRow = {
  user_id: string;
  badge_id: string;
  assigned_by: string | null;
  created_at: string;
};

export type StreakPairRow = {
  id: string;
  user_a: string;
  user_b: string;
  status: "pending" | "active";
  invited_by: string;
  current_streak: number;
  best_streak: number;
  last_both_date: string | null;
  created_at: string;
  accepted_at: string | null;
};

export type LeagueGroupRow = {
  id: string;
  tier: "bronze" | "silver" | "gold" | "sapphire" | "diamond";
  week_start: string;
  created_at: string;
};

export type LeagueMemberRow = {
  group_id: string;
  user_id: string;
  week_start: string;
  tier: LeagueGroupRow["tier"];
  entry_outcome: "new" | "promoted" | "demoted" | "stayed";
  joined_at: string;
};

export type UserBadgeInsert = {
  user_id: string;
  badge_id: string;
  assigned_by?: string | null;
  created_at?: string;
};

export type SetUserAdminRoleResult = {
  id: string;
  username: string;
  full_name: string;
  role: ProfileRole;
};

export type AdminListedUserRow = {
  id: string;
  username: string;
  full_name: string;
  email: string | null;
  avatar_url: string | null;
  avatar_path: string | null;
  role: ProfileRole;
  discord_badges: PublicDiscordBadge[];
  created_at: string;
};

export type AppColorMode = "system" | "light" | "dark";

export type AppLocale = "pt-BR" | "en";

export type AppLocalePreference = "system" | AppLocale;

export type AppThemeId =
  | "original"
  | "ocean_circuit"
  | "amber_terminal"
  | "forest_syntax"
  | "nordic_frost"
  | "mono_graphite";

export type WallpaperPresetId =
  | "original"
  | "blueprint_grid"
  | "circuit_traces"
  | "topographic_flow"
  | "constellation_nodes"
  | "isometric_matrix"
  | "aurora_mesh"
  | "minimal_paper";

export type WallpaperIntensity = "subtle" | "balanced" | "vivid";

export type ProfileBannerPreset =
  | "nebula"
  | "aurora"
  | "midnight_grid"
  | "sunset_code"
  | "emerald_matrix"
  | "cyber_ocean";

export type ProfileAccentTheme =
  "violet" | "cyan" | "emerald" | "amber" | "rose" | "indigo";

export type ProfileAvatarFrame =
  "none" | "glow" | "pixel" | "gradient" | "emerald";

export type OctopyCompanionMood = "default" | "coding" | "headphones" | "happy";

export type ProfileBackgroundPreset = "none" | WallpaperPresetId;

export type ProfileFontId =
  | "default"
  | "inter"
  | "outfit"
  | "space_grotesk"
  | "lora"
  | "merriweather"
  | "jetbrains_mono"
  | "fira_code"
  | "caveat"
  | "patrick_hand"
  | "nunito"
  | "montserrat"
  | "comfortaa"
  | "orbitron"
  | "playfair_display"
  | "source_code_pro"
  | "press_start_2p"
  | "dancing_script"
  | "pacifico";

export type SandboxLanguage =
  | "html_css_js"
  | "html"
  | "css"
  | "javascript"
  | "typescript"
  | "python"
  | "react"
  | "nodejs"
  | "java"
  | "csharp"
  | "cpp"
  | "go"
  | "rust"
  | "sql"
  | "php";

export type SandboxRuntimeTarget =
  | "client_iframe"
  | "client_pyodide"
  | "client_sql_wasm"
  | "remote_judge0"
  | "remote_piston";

export type SandboxVisibility =
  "private" | "friends" | "unlisted" | "public_portfolio";

export type FriendshipStatus = "pending" | "accepted";

export type ChatConversationKind = "direct" | "group";

export type ChatMemberRole = "owner" | "member";

export type ChatMessageType =
  "text" | "system" | "code" | "image" | "file" | "audio" | "project_share";

export type ChatReactionEmoji = "👍" | "❤️" | "🔥" | "😂" | "🚀" | "👀";

export type ModerationTargetType = "user" | "project" | "message";

export type ModerationReportReason =
  | "spam"
  | "harassment"
  | "inappropriate_content"
  | "impersonation"
  | "copyright"
  | "other";

export type ModerationReportStatus =
  "open" | "reviewing" | "resolved" | "dismissed";

export type PrivacyConsentDocumentType =
  "privacy_and_terms" | "privacy" | "terms";

export type PrivacyConsentChannel =
  | "email_signup"
  | "google_oauth"
  | "reacceptance"
  | "native_app"
  | "legacy_migration";

export type PrivacyConsentRow = {
  id: string;
  user_id: string;
  document_type: PrivacyConsentDocumentType;
  document_version: string;
  channel: PrivacyConsentChannel;
  app_version: string;
  accepted_at: string;
};

export type PrivacyConsentInsert = {
  id?: string;
  user_id: string;
  document_type?: PrivacyConsentDocumentType;
  document_version: string;
  channel: PrivacyConsentChannel;
  app_version?: string;
  accepted_at?: string;
};

export type ChatMessageMetadataJson = {
  language?: string;
  filename?: string;
  storage_path?: string;
  mime_type?: string;
  file_size?: number;
  duration_ms?: number;
  waveform?: number[];
  project_id?: string;
  project_title?: string;
  project_language?: SandboxLanguage;
  project_visibility?: SandboxVisibility;
  project_author_username?: string;
  project_description?: string | null;
  /** Pedido de ajuda da lição (`lessonHelpMetadataSchema`). */
  kind?: "lesson_help";
  lessonSlug?: string;
  lessonTitle?: string;
  passed?: number;
  total?: number;
  /** `project_share` do "Programar junto": convite de colaboração. */
  collab_invite?: boolean;
  /** Mensagem `system` de convite para "Estudar junto". */
  study_session_id?: string;
  lesson_slug?: string;
  lesson_title?: string;
};

export type NotificationCategory =
  | "message"
  | "voice_call"
  | "project_like"
  | "project_comment"
  | "friend_request"
  | "friend_accepted"
  | "group_invite"
  | "classroom"
  | "achievement"
  | "duel"
  | "applause"
  | "streak";

export type NotificationPreferencesJson = {
  mute_all?: boolean;
  toast_enabled?: boolean;
  sound_enabled?: boolean;
  browser_push_enabled?: boolean;
  hide_push_preview?: boolean;
  daily_reminder_enabled?: boolean;
  daily_reminder_time?: string;
  quiet_hours_enabled?: boolean;
  quiet_hours_start?: string;
  quiet_hours_end?: string;
  quiet_hours_timezone?: string;
  categories?: {
    messages?: boolean;
    voice_calls?: boolean;
    project_likes?: boolean;
    project_comments?: boolean;
    friend_requests?: boolean;
    friend_accepted?: boolean;
    group_invites?: boolean;
    classrooms?: boolean;
    achievements?: boolean;
    duels?: boolean;
    streaks?: boolean;
  };
  muted_conversation_ids?: string[];
};

export type TitleRarity = "common" | "rare" | "epic" | "legendary";

export type TitleMetric =
  | "projects_created"
  | "projects_published"
  | "lessons_completed"
  | "tracks_completed"
  | "streak_days"
  | "friends_count";

export type TitleRow = {
  id: string;
  name: string;
  description: string;
  rarity: TitleRarity;
  color: string;
  icon: string;
  metric: TitleMetric;
  threshold: number;
  sort_order: number;
};

export type UserTitleRow = {
  user_id: string;
  title_id: string;
  unlocked_at: string;
};

export type ProfilePresenceRow = {
  user_id: string;
  presence: "online" | "idle" | "dnd" | "offline";
  status_emoji: string | null;
  status_text: string | null;
  expires_at: string | null;
  last_seen_at: string | null;
  activity_name?: string | null;
  activity_seen_at?: string | null;
  activity_kind?: "game" | "study" | null;
  updated_at?: string;
};

export type ProfileRow = {
  presence_pref?: "online" | "idle" | "dnd" | "invisible";
  status_expires_at?: string | null;
  active_title_id?: string | null;
  id: string;
  email: string;
  full_name: string;
  username: string;
  username_changed_at: string | null;
  avatar_url: string | null;
  avatar_path?: string | null;
  banner_path?: string | null;
  background_path?: string | null;
  background_preset?: ProfileBackgroundPreset;
  background_opacity?: number;
  profile_font?: ProfileFontId;
  nameplate_type?: ProfileNameplateType;
  nameplate_preset?: ProfileNameplatePreset;
  nameplate_image_url?: string | null;
  nameplate_path?: string | null;
  role: ProfileRole;
  bio: string | null;
  github_username: string | null;
  headline: string | null;
  location: string | null;
  website_url: string | null;
  linkedin_url: string | null;
  banner_preset: ProfileBannerPreset;
  accent_theme: ProfileAccentTheme;
  avatar_frame: ProfileAvatarFrame;
  octopy_companion: OctopyCompanionMood;
  octopy_status_text?: string | null;
  octopy_status_emoji?: string | null;
  octopy_status_gif_url?: string | null;
  skills: string[];
  show_email: boolean;
  color_mode?: AppColorMode;
  app_theme?: AppThemeId;
  wallpaper_preset?: WallpaperPresetId;
  wallpaper_intensity?: WallpaperIntensity;
  preferred_locale?: AppLocalePreference;
  notification_prefs?: NotificationPreferencesJson;
  xp_total?: number;
  current_streak?: number;
  last_activity_date?: string | null;
  badges?: string[];
  discord_badges?: PublicDiscordBadge[];
  onboarding_completed_at?: string | null;
  terms_accepted_at?: string | null;
  privacy_version?: string | null;
  last_seen_at?: string | null;
  send_read_receipts?: boolean;
  created_at: string;
  updated_at: string;
};

export type ProfileInsert = {
  id: string;
  email: string;
  full_name?: string;
  username?: string;
  username_changed_at?: string | null;
  avatar_url?: string | null;
  avatar_path?: string | null;
  banner_path?: string | null;
  background_path?: string | null;
  background_preset?: ProfileBackgroundPreset;
  background_opacity?: number;
  profile_font?: ProfileFontId;
  nameplate_type?: ProfileNameplateType;
  nameplate_preset?: ProfileNameplatePreset;
  nameplate_image_url?: string | null;
  nameplate_path?: string | null;
  role?: ProfileRole;
  bio?: string | null;
  github_username?: string | null;
  headline?: string | null;
  location?: string | null;
  website_url?: string | null;
  linkedin_url?: string | null;
  banner_preset?: ProfileBannerPreset;
  accent_theme?: ProfileAccentTheme;
  avatar_frame?: ProfileAvatarFrame;
  octopy_companion?: OctopyCompanionMood;
  octopy_status_text?: string | null;
  octopy_status_emoji?: string | null;
  octopy_status_gif_url?: string | null;
  skills?: string[];
  show_email?: boolean;
  color_mode?: AppColorMode;
  app_theme?: AppThemeId;
  wallpaper_preset?: WallpaperPresetId;
  wallpaper_intensity?: WallpaperIntensity;
  preferred_locale?: AppLocalePreference;
  notification_prefs?: NotificationPreferencesJson;
  xp_total?: number;
  current_streak?: number;
  last_activity_date?: string | null;
  badges?: string[];
  discord_badges?: PublicDiscordBadge[];
  onboarding_completed_at?: string | null;
  terms_accepted_at?: string | null;
  privacy_version?: string | null;
  last_seen_at?: string | null;
  send_read_receipts?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type ProfileUpdate = {
  email?: string;
  full_name?: string;
  username?: string;
  avatar_url?: string | null;
  avatar_path?: string | null;
  banner_path?: string | null;
  background_path?: string | null;
  background_preset?: ProfileBackgroundPreset;
  background_opacity?: number;
  profile_font?: ProfileFontId;
  nameplate_type?: ProfileNameplateType;
  nameplate_preset?: ProfileNameplatePreset;
  nameplate_image_url?: string | null;
  nameplate_path?: string | null;
  role?: ProfileRole;
  bio?: string | null;
  github_username?: string | null;
  headline?: string | null;
  location?: string | null;
  website_url?: string | null;
  linkedin_url?: string | null;
  banner_preset?: ProfileBannerPreset;
  accent_theme?: ProfileAccentTheme;
  avatar_frame?: ProfileAvatarFrame;
  octopy_companion?: OctopyCompanionMood;
  octopy_status_text?: string | null;
  octopy_status_emoji?: string | null;
  octopy_status_gif_url?: string | null;
  skills?: string[];
  show_email?: boolean;
  color_mode?: AppColorMode;
  app_theme?: AppThemeId;
  wallpaper_preset?: WallpaperPresetId;
  wallpaper_intensity?: WallpaperIntensity;
  preferred_locale?: AppLocalePreference;
  notification_prefs?: NotificationPreferencesJson;
  xp_total?: number;
  current_streak?: number;
  last_activity_date?: string | null;
  badges?: string[];
  discord_badges?: PublicDiscordBadge[];
  onboarding_completed_at?: string | null;
  terms_accepted_at?: string | null;
  privacy_version?: string | null;
  last_seen_at?: string | null;
  send_read_receipts?: boolean;
  updated_at?: string;
};

export type PublicProfileRow = {
  active_title_id?: string | null;
  id: string;
  username: string;
  full_name: string;
  role?: ProfileRole;
  avatar_url: string | null;
  avatar_path?: string | null;
  banner_path?: string | null;
  background_path?: string | null;
  background_preset?: ProfileBackgroundPreset;
  background_opacity?: number;
  profile_font?: ProfileFontId;
  nameplate_type?: ProfileNameplateType;
  nameplate_preset?: ProfileNameplatePreset;
  nameplate_image_url?: string | null;
  nameplate_path?: string | null;
  bio: string | null;
  github_username: string | null;
  headline: string | null;
  location: string | null;
  website_url: string | null;
  linkedin_url: string | null;
  banner_preset: ProfileBannerPreset;
  accent_theme: ProfileAccentTheme;
  avatar_frame: ProfileAvatarFrame;
  octopy_companion: OctopyCompanionMood;
  octopy_status_text?: string | null;
  octopy_status_emoji?: string | null;
  octopy_status_gif_url?: string | null;
  skills: string[];
  xp_total?: number;
  current_streak?: number;
  badges?: string[];
  discord_badges?: PublicDiscordBadge[];
  last_seen_at?: string | null;
  send_read_receipts?: boolean;
  created_at: string;
  updated_at: string;
};

export type PublicProfileInsert = {
  id: string;
  username: string;
  full_name?: string;
  avatar_url?: string | null;
  bio?: string | null;
  github_username?: string | null;
  headline?: string | null;
  location?: string | null;
  website_url?: string | null;
  linkedin_url?: string | null;
  banner_preset?: ProfileBannerPreset;
  accent_theme?: ProfileAccentTheme;
  avatar_frame?: ProfileAvatarFrame;
  octopy_companion?: OctopyCompanionMood;
  skills?: string[];
  created_at?: string;
  updated_at?: string;
};

export type PublicProfileUpdate = {
  username?: string;
  full_name?: string;
  avatar_url?: string | null;
  bio?: string | null;
  github_username?: string | null;
  headline?: string | null;
  location?: string | null;
  website_url?: string | null;
  linkedin_url?: string | null;
  banner_preset?: ProfileBannerPreset;
  accent_theme?: ProfileAccentTheme;
  avatar_frame?: ProfileAvatarFrame;
  octopy_companion?: OctopyCompanionMood;
  skills?: string[];
  updated_at?: string;
};

export type FriendshipRow = {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  created_at: string;
  updated_at: string;
  accepted_at: string | null;
};

export type FriendshipInsert = {
  id?: string;
  requester_id: string;
  addressee_id: string;
  status?: FriendshipStatus;
  created_at?: string;
  updated_at?: string;
  accepted_at?: string | null;
};

export type FriendshipUpdate = {
  status?: FriendshipStatus;
  updated_at?: string;
  accepted_at?: string | null;
};

export type ProjectLikeRow = {
  project_id: string;
  user_id: string;
  created_at: string;
};

export type ProjectLikeInsert = {
  project_id: string;
  user_id: string;
  created_at?: string;
};

export type ProjectLikeUpdate = {
  created_at?: string;
};

export type ProjectCommentRow = {
  id: string;
  project_id: string;
  user_id: string;
  content: string;
  created_at: string;
  updated_at: string;
};

export type ProjectCommentInsert = {
  id?: string;
  project_id: string;
  user_id: string;
  content: string;
  created_at?: string;
  updated_at?: string;
};

export type ProjectCommentUpdate = {
  content?: string;
  updated_at?: string;
};

export type SandboxProjectFilesJson = Record<string, string>;

export type SandboxProjectRow = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  primary_language: SandboxLanguage;
  runtime_target: SandboxRuntimeTarget;
  source_code: string;
  files?: SandboxProjectFilesJson | null;
  entry_file?: string | null;
  visibility: SandboxVisibility;
  share_slug: string | null;
  is_pinned: boolean;
  likes_count?: number;
  tags: string[];
  repository_url: string | null;
  live_url: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

/** Linha de `get_public_project` (rota `/p`): só colunas públicas, sem PII. */
export type PublicProjectRpcRow = {
  id: string;
  title: string;
  description: string | null;
  primary_language: string;
  files: SandboxProjectFilesJson | null;
  entry_file: string | null;
  source_code: string;
  tags: string[] | null;
  visibility: string;
  updated_at: string;
  author_id: string | null;
  author_username: string | null;
  author_full_name: string | null;
  author_avatar_url: string | null;
  author_avatar_path: string | null;
};

export type SandboxProjectInsert = {
  id?: string;
  user_id: string;
  title: string;
  description?: string | null;
  primary_language?: SandboxLanguage;
  runtime_target?: SandboxRuntimeTarget;
  source_code?: string;
  files?: SandboxProjectFilesJson | null;
  entry_file?: string | null;
  visibility?: SandboxVisibility;
  share_slug?: string | null;
  is_pinned?: boolean;
  tags?: string[];
  repository_url?: string | null;
  live_url?: string | null;
  version?: number;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
  /** Colunas legadas NOT NULL em schemas pré-Fase 3 (fallback de inserção). */
  language?: SandboxLanguage;
  code?: string;
};

export type SandboxProjectUpdate = {
  title?: string;
  description?: string | null;
  primary_language?: SandboxLanguage;
  runtime_target?: SandboxRuntimeTarget;
  source_code?: string;
  files?: SandboxProjectFilesJson | null;
  entry_file?: string | null;
  visibility?: SandboxVisibility;
  share_slug?: string | null;
  is_pinned?: boolean;
  tags?: string[];
  repository_url?: string | null;
  live_url?: string | null;
  version?: number;
  updated_at?: string;
  deleted_at?: string | null;
};

export type SandboxProjectVersionRow = {
  id: string;
  project_id: string;
  user_id: string;
  version: number;
  title: string;
  primary_language: SandboxLanguage;
  source_code: string;
  files: SandboxProjectFilesJson | null;
  entry_file?: string | null;
  summary: string | null;
  created_at: string;
};

export type SandboxProjectVersionInsert = {
  id?: string;
  project_id: string;
  user_id: string;
  version: number;
  title: string;
  primary_language: SandboxLanguage;
  source_code: string;
  files?: SandboxProjectFilesJson | null;
  entry_file?: string | null;
  summary?: string | null;
  created_at?: string;
};

export type SandboxProjectVersionUpdate = {
  summary?: string | null;
};

export type ProjectCollaboratorStatus =
  "pending" | "accepted" | "declined" | "revoked";

export type ProjectCollaboratorRole = "editor";

export type SandboxProjectCollaboratorRow = {
  id: string;
  project_id: string;
  owner_id: string;
  collaborator_id: string;
  status: ProjectCollaboratorStatus;
  role: ProjectCollaboratorRole;
  invited_at: string;
  responded_at: string | null;
  revoked_at: string | null;
  updated_at: string;
};

export type SandboxProjectCollaboratorInsert = {
  id?: string;
  project_id: string;
  owner_id: string;
  collaborator_id: string;
  status?: ProjectCollaboratorStatus;
  role?: ProjectCollaboratorRole;
  invited_at?: string;
  responded_at?: string | null;
  revoked_at?: string | null;
  updated_at?: string;
};

export type SandboxProjectCollaboratorUpdate = {
  status?: ProjectCollaboratorStatus;
  responded_at?: string | null;
  revoked_at?: string | null;
  updated_at?: string;
};

export type ChatConversationRow = {
  id: string;
  kind: ChatConversationKind;
  title: string | null;
  created_by: string;
  direct_pair_key: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  pinned_message_id: string | null;
  pinned_preview: string | null;
  pinned_by: string | null;
  pinned_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ChatConversationInsert = {
  id?: string;
  kind: ChatConversationKind;
  title?: string | null;
  created_by: string;
  direct_pair_key?: string | null;
  last_message_at?: string | null;
  last_message_preview?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type ChatConversationUpdate = {
  title?: string | null;
  last_message_at?: string | null;
  last_message_preview?: string | null;
  updated_at?: string;
};

export type ChatConversationMemberRow = {
  conversation_id: string;
  user_id: string;
  role: ChatMemberRole;
  added_by: string | null;
  joined_at: string;
  left_at: string | null;
  last_read_at: string;
  updated_at: string;
};

export type ChatConversationMemberInsert = {
  conversation_id: string;
  user_id: string;
  role?: ChatMemberRole;
  added_by?: string | null;
  joined_at?: string;
  left_at?: string | null;
  last_read_at?: string;
  updated_at?: string;
};

export type ChatConversationMemberUpdate = {
  role?: ChatMemberRole;
  added_by?: string | null;
  left_at?: string | null;
  last_read_at?: string;
  updated_at?: string;
};

export type ChatMessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  message_type: ChatMessageType;
  content: string;
  metadata_json?: ChatMessageMetadataJson;
  reply_to_message_id?: string | null;
  edited_at?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type ChatMessageInsert = {
  id?: string;
  conversation_id: string;
  sender_id: string;
  message_type?: ChatMessageType;
  content: string;
  metadata_json?: ChatMessageMetadataJson;
  reply_to_message_id?: string | null;
  edited_at?: string | null;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
};

export type ChatMessageUpdate = {
  deleted_at?: string | null;
  updated_at?: string;
};

export type ChatMessageReactionRow = {
  message_id: string;
  user_id: string;
  emoji: ChatReactionEmoji;
  created_at: string;
};

export type ChatMessageReactionInsert = {
  message_id: string;
  user_id: string;
  emoji: ChatReactionEmoji;
  created_at?: string;
};

export type UserBlockRow = {
  blocker_id: string;
  blocked_id: string;
  reason: string | null;
  created_at: string;
};

export type UserBlockInsert = {
  blocker_id: string;
  blocked_id: string;
  reason?: string | null;
  created_at?: string;
};

export type ModerationReportRow = {
  id: string;
  reporter_id: string;
  target_type: ModerationTargetType;
  target_id: string;
  reason: ModerationReportReason;
  details: string | null;
  status: ModerationReportStatus;
  created_at: string;
  updated_at: string;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
};

export type AdminModerationReportRow = {
  id: string;
  reporter_id: string;
  reporter_username: string | null;
  target_type: ModerationTargetType;
  target_id: string;
  reason: ModerationReportReason;
  details: string | null;
  status: ModerationReportStatus;
  created_at: string;
  resolved_at: string | null;
  resolved_by_username: string | null;
  resolution_note: string | null;
};

export type ModerationReportInsert = {
  id?: string;
  reporter_id: string;
  target_type: ModerationTargetType;
  target_id: string;
  reason: ModerationReportReason;
  details?: string | null;
  status?: ModerationReportStatus;
  created_at?: string;
  updated_at?: string;
};

export type NotificationRow = {
  id: string;
  recipient_id: string;
  actor_id: string | null;
  category: NotificationCategory;
  title: string;
  body: string | null;
  link_href: string | null;
  entity_key: string | null;
  read_at: string | null;
  created_at: string;
};

export type NotificationInsert = {
  id?: string;
  recipient_id: string;
  actor_id?: string | null;
  category: NotificationCategory;
  title: string;
  body?: string | null;
  link_href?: string | null;
  entity_key?: string | null;
  read_at?: string | null;
  created_at?: string;
};

export type NotificationUpdate = {
  read_at?: string | null;
};

export type PushDevicePlatform = "android" | "web";

export type PushDeviceRow = {
  id: string;
  user_id: string;
  platform: PushDevicePlatform;
  token: string;
  p256dh: string | null;
  auth_secret: string | null;
  created_at: string;
  updated_at: string;
  last_seen_at: string;
};

export type PushDeviceInsert = {
  id?: string;
  user_id: string;
  platform?: PushDevicePlatform;
  token: string;
  p256dh?: string | null;
  auth_secret?: string | null;
  created_at?: string;
  updated_at?: string;
  last_seen_at?: string;
};

export type PushDeviceUpdate = {
  user_id?: string;
  platform?: PushDevicePlatform;
  token?: string;
  p256dh?: string | null;
  auth_secret?: string | null;
  updated_at?: string;
  last_seen_at?: string;
};

export type CallSessionStatus =
  "ringing" | "active" | "ended" | "missed" | "cancelled";

export type CallSessionRow = {
  id: string;
  conversation_id: string;
  caller_id: string;
  answered_by: string | null;
  status: CallSessionStatus;
  has_video: boolean;
  ringing_timeout_seconds: number;
  started_at: string;
  expires_at: string;
  answered_at: string | null;
  ended_at: string | null;
  end_reason: string | null;
};

export type CallSessionInsert = {
  id?: string;
  conversation_id: string;
  caller_id: string;
  answered_by?: string | null;
  status?: CallSessionStatus;
  has_video?: boolean;
  ringing_timeout_seconds?: number;
  started_at?: string;
  expires_at?: string;
  answered_at?: string | null;
  ended_at?: string | null;
  end_reason?: string | null;
};

export type CallSessionUpdate = {
  answered_by?: string | null;
  status?: CallSessionStatus;
  answered_at?: string | null;
  ended_at?: string | null;
  end_reason?: string | null;
};

export type TrackDifficulty = "beginner" | "intermediate" | "advanced";

export type LessonProgressStatus = "not_started" | "in_progress" | "completed";

export type LessonHintJson = {
  level: 1 | 2 | 3;
  title: string;
  content: string;
};

export type LessonTestCaseJson = {
  id: string;
  label: string;
  expression: string;
  expected: unknown;
};

export type TrackRow = {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  level: string;
  difficulty: TrackDifficulty;
  language: string;
  estimated_minutes: number;
  order_index: number;
  is_published: boolean;
  classroom_id?: string | null;
  created_at: string;
  updated_at: string;
};

export type TrackInsert = {
  id?: string;
  slug: string;
  title: string;
  description?: string | null;
  category?: string;
  level?: string;
  difficulty?: TrackDifficulty;
  language?: string;
  estimated_minutes?: number;
  order_index?: number;
  is_published?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type TrackUpdate = {
  slug?: string;
  title?: string;
  description?: string | null;
  category?: string;
  level?: string;
  difficulty?: TrackDifficulty;
  language?: string;
  estimated_minutes?: number;
  order_index?: number;
  is_published?: boolean;
  updated_at?: string;
};

export type LessonRow = {
  id: string;
  track_id: string;
  slug: string;
  title: string;
  summary: string;
  content_md: string;
  starter_code: string;
  solution_code: string;
  language: string;
  difficulty?: TrackDifficulty;
  assertions_json: unknown;
  estimated_minutes: number;
  order_index: number;
  xp_reward: number;
  hints: LessonHintJson[];
  test_cases: LessonTestCaseJson[];
  concepts?: string[];
  is_published: boolean;
  created_at: string;
  updated_at: string;
};

export type LessonInsert = Partial<LessonRow> &
  Pick<LessonRow, "slug" | "title"> & {
    track_id?: string | null;
  };

export type LessonUpdate = Partial<LessonRow> & {
  track_id?: string | null;
};

export type ClientErrorLogRow = {
  id: string;
  user_id: string | null;
  trace_id: string;
  source:
    | "window_error"
    | "unhandled_rejection"
    | "problem_details"
    | "pyodide_worker"
    | "manual";
  error_type: string;
  message: string;
  status_code: number | null;
  route: string;
  app_version: string;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type ClientErrorLogInsert = {
  id?: string;
  user_id?: string | null;
  trace_id: string;
  source:
    | "window_error"
    | "unhandled_rejection"
    | "problem_details"
    | "pyodide_worker"
    | "manual";
  error_type: string;
  message: string;
  status_code?: number | null;
  route?: string;
  app_version?: string;
  metadata?: Record<string, unknown>;
  created_at?: string;
};

export type ClientErrorLogUpdate = {
  metadata?: Record<string, unknown>;
};

export type LearningLessonAttemptRow = {
  id: string;
  user_id: string;
  lesson_id: string;
  passed: boolean;
  duration_seconds: number;
  hint_level_used: number;
  failed_assertion_id: string | null;
  failed_assertion_label: string | null;
  runtime_target: SandboxRuntimeTarget;
  created_at: string;
};

export type LearningLessonAttemptInsert = {
  id?: string;
  user_id: string;
  lesson_id: string;
  passed: boolean;
  duration_seconds?: number;
  hint_level_used?: number;
  failed_assertion_id?: string | null;
  failed_assertion_label?: string | null;
  runtime_target?: SandboxRuntimeTarget;
  created_at?: string;
};

export type LearningLessonAttemptUpdate = {
  passed?: boolean;
};

export type LearningRetentionAnalyticsRow = {
  track_slug: string;
  track_title: string;
  lesson_id: string;
  lesson_slug: string;
  lesson_title: string;
  order_index: number;
  total_learners: number;
  completed_learners: number;
  completion_rate: number;
  total_attempts: number;
  avg_attempts_to_pass: number;
  avg_duration_seconds: number;
  avg_hint_level: number;
  max_hint_level_used: number;
  top_failed_assertion_id: string | null;
  top_failed_assertion_label: string | null;
  top_failed_assertion_count: number;
  review_total_count?: number;
  review_passed_count?: number;
  retention_rate?: number;
  due_reviews_count?: number;
};

export type LessonReviewRow = {
  user_id: string;
  lesson_id: string;
  next_review_at: string;
  interval_days: number;
  ease_factor: number;
  repetitions: number;
  lapses: number;
  reviews_total: number;
  reviews_passed: number;
  last_quality: number;
  last_reviewed_at: string;
  created_at: string;
  updated_at: string;
};

export type DailyChallengeCompletionRow = {
  user_id: string;
  challenge_date: string;
  lesson_id: string;
  xp_bonus: number;
  hint_level_used: number;
  completed_at: string;
};

export type LessonReviewScheduleResult = {
  lesson_id: string;
  next_review_at: string;
  interval_days: number;
  ease_factor: number;
  repetitions: number;
  lapses: number;
  reviews_total: number;
  reviews_passed: number;
  last_quality: number;
  last_reviewed_at: string;
  newly_unlocked_badges?: string[];
};

export type DailyChallengeRpcResult = {
  challenge_date: string;
  user_level: TrackDifficulty;
  xp_bonus: number;
  completed_today: boolean;
  completed_at: string | null;
  xp_awarded_today: number;
  track_title: string;
  track_slug: string;
  lesson: Omit<LessonRow, "solution_code" | "hints">;
};

export type CompleteDailyChallengeRpcResult = {
  passed: boolean;
  challenge_date: string;
  already_claimed: boolean;
  xp_earned: number;
  xp_total: number;
  current_streak: number;
  badges: string[];
  newly_unlocked_badges: string[];
  review: LessonReviewScheduleResult | null;
};

export type UserLessonProgressRow = {
  user_id: string;
  lesson_id: string;
  status: LessonProgressStatus;
  best_code: string | null;
  attempts_count: number;
  max_hint_level_used: number;
  hints_opened: number;
  xp_awarded: number;
  completed_at: string | null;
  last_attempt_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ExerciseSubmissionRow = {
  id: string;
  user_id: string;
  lesson_id: string;
  code: string;
  passed: boolean;
  passed_cases: number;
  total_cases: number;
  execution_ms: number;
  hint_level_used: number;
  xp_earned: number;
  failed_case_ids: string[];
  created_at: string;
};

export type ErrorEventRow = {
  id: string;
  user_id: string | null;
  trace_id: string;
  source: "frontend" | "api" | "worker";
  severity: "warning" | "error" | "fatal";
  title: string;
  message: string;
  stack: string | null;
  route: string | null;
  problem_type: string | null;
  status_code: number | null;
  context_json: Record<string, unknown>;
  created_at: string;
};

export type ErrorEventInsert = {
  id?: string;
  user_id?: string | null;
  trace_id: string;
  source?: "frontend" | "api" | "worker";
  severity?: "warning" | "error" | "fatal";
  title: string;
  message: string;
  stack?: string | null;
  route?: string | null;
  problem_type?: string | null;
  status_code?: number | null;
  context_json?: Record<string, unknown>;
  created_at?: string;
};

export type LearningAnalyticsLessonBreakdown = {
  lesson_id: string;
  slug: string;
  title: string;
  status: LessonProgressStatus;
  attempts_count: number;
  max_hint_level_used: number;
  total_execution_ms: number;
};

export type LearningAnalyticsSummaryRpcResult = {
  total_attempts: number;
  passed_attempts: number;
  total_execution_ms: number;
  avg_execution_ms: number;
  max_hint_level_used: number;
  total_lessons: number;
  completed_lessons: number;
  completion_rate_percent: number;
  lessons: LearningAnalyticsLessonBreakdown[];
};

export type FriendsWeeklyXpRankingRow = {
  rank_position: number;
  user_id: string;
  username: string;
  full_name: string;
  avatar_url: string | null;
  weekly_xp: number;
  xp_total: number;
  current_streak: number;
  is_self: boolean;
};

export type RecordLessonAttemptRpcResult = {
  status: LessonProgressStatus;
  already_completed: boolean;
  xp_earned: number;
  xp_total: number;
  current_streak: number;
  badges: string[];
  newly_unlocked_badges: string[];
  attempts_count: number;
  completed_at: string | null;
  review?: LessonReviewScheduleResult | null;
};

export type ConceptMasteryRpcRow = {
  concept: string;
  lessons_total: number;
  lessons_completed: number;
  submissions: number;
  failed_submissions: number;
  reviews_total: number;
  reviews_passed: number;
  reviews_due: number;
  next_lesson_slug: string | null;
  next_lesson_title: string | null;
};

export type LessonAttemptTimelineRow = {
  id: string;
  user_id: string;
  lesson_id: string;
  events: unknown;
  duration_ms: number;
  event_count: number;
  run_count: number;
  pasted_chars: number;
  passed: boolean;
  final_passed_cases: number;
  total_cases: number;
  created_at: string;
};

export type AttemptTimelineSummaryRpcRow = {
  id: string;
  lesson_id: string;
  lesson_slug: string;
  lesson_title: string;
  duration_ms: number;
  event_count: number;
  run_count: number;
  pasted_chars: number;
  passed: boolean;
  final_passed_cases: number;
  total_cases: number;
  created_at: string;
};

export type ClassroomLiveActivity =
  | "idle"
  | "typing"
  | "running"
  | "passed"
  | "failing";

export type ClassroomLiveSessionRow = {
  id: string;
  classroom_id: string;
  lesson_id: string | null;
  started_by: string;
  started_at: string;
  ended_at: string | null;
};

export type ClassroomLiveStatusRow = {
  session_id: string;
  user_id: string;
  classroom_id: string;
  lesson_id: string | null;
  activity: ClassroomLiveActivity;
  passed_cases: number;
  total_cases: number;
  code_snapshot: string | null;
  help_requested: boolean;
  help_message: string | null;
  teacher_note: string | null;
  teacher_note_at: string | null;
  updated_at: string;
};

export type ActiveLiveSessionRpcRow = {
  session_id: string;
  classroom_id: string;
  classroom_name: string;
  role: "owner" | "member";
  lesson_id: string | null;
  lesson_slug: string | null;
  lesson_title: string | null;
  started_at: string;
};

export type ClassroomLessonRpcRow = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  content_md: string;
  language: string;
  difficulty: string;
  starter_code: string;
  solution_code: string;
  test_cases: LessonTestCaseJson[];
  hints: LessonHintJson[];
  concepts: string[];
  order_index: number;
  created_at: string;
};

export type CodeDuelStatus =
  | "pending"
  | "active"
  | "finished"
  | "declined"
  | "expired"
  | "cancelled";

export type CodeDuelRow = {
  id: string;
  challenger_id: string;
  opponent_id: string;
  lesson_id: string;
  status: CodeDuelStatus;
  total_cases: number;
  challenger_passed: number;
  opponent_passed: number;
  challenger_finished_ms: number | null;
  opponent_finished_ms: number | null;
  winner_id: string | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
};

export type StudySessionStatus = "invited" | "active" | "ended";

export type StudySessionRow = {
  id: string;
  host_id: string;
  guest_id: string;
  lesson_id: string;
  conversation_id: string;
  status: StudySessionStatus;
  created_at: string;
  accepted_at: string | null;
  ended_at: string | null;
  ended_by: string | null;
};

export type StudySessionRpcResult = {
  id: string;
  status: StudySessionStatus;
  role: "host" | "guest";
  host_id: string;
  guest_id: string;
  lesson_id: string;
  lesson_slug: string;
  lesson_title: string;
  conversation_id: string;
  created_at: string;
  accepted_at: string | null;
  ended_at: string | null;
  partner: {
    id: string;
    username: string;
    full_name: string | null;
    avatar_url: string | null;
    avatar_path?: string | null;
  } | null;
};

export type CodeDuelListRpcRow = {
  id: string;
  role: "challenger" | "opponent";
  status: CodeDuelStatus;
  other_user_id: string;
  other_username: string;
  other_full_name: string | null;
  lesson_id: string;
  lesson_slug: string;
  lesson_title: string;
  total_cases: number;
  my_passed: number;
  other_passed: number;
  my_finished_ms: number | null;
  other_finished_ms: number | null;
  winner_id: string | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
};

export type TrackCertificateRow = {
  id: string;
  user_id: string;
  track_id: string;
  code: string;
  lessons_completed: number;
  issued_at: string;
};

/** Motivo da trava: falta o tutorial ou a trilha do nível anterior (mesma linguagem). */
export type TrackLockReason = "tutorial" | "previous_level";

export type TrackUnlockStateRow = {
  track_id: string;
  is_unlocked: boolean;
  lock_reason: TrackLockReason | null;
  lessons_total: number;
  lessons_completed: number;
  exam_question_count: number;
  exam_passed: boolean;
  exam_best_score: number | null;
  is_completed: boolean;
};

export type TrackExamAttemptRow = {
  id: string;
  user_id: string;
  track_id: string;
  score: number;
  total: number;
  passed: boolean;
  answers: number[];
  created_at: string;
};

/** Nivelamento (20261230000003): abre níveis, não conclui a trilha. */
export type TrackPlacementAttemptRow = Omit<TrackExamAttemptRow, "answers">;

export type TrackExamQuestionPublic = {
  position: number;
  prompt: string;
  code: string | null;
  code_language: string | null;
  options: string[];
};

export type GetTrackExamRpcResult = {
  track_id: string;
  is_unlocked: boolean;
  lessons_total: number;
  lessons_completed: number;
  question_count: number;
  pass_score: number;
  passed: boolean;
  best_score: number | null;
  attempts: number;
  retry_after: string | null;
  questions: TrackExamQuestionPublic[];
};

export type TrackExamReviewItem = {
  position: number;
  chosen: number;
  /** Só quando aprovado (20261218000001): reprovado não vê o acerto por questão. */
  correct?: boolean;
  correct_index?: number;
  explanation?: string;
};

export type SubmitTrackExamRpcResult = {
  score: number;
  total: number;
  pass_score: number;
  passed: boolean;
  review: TrackExamReviewItem[];
  unlocked_tracks: { id: string; slug: string; title: string; difficulty: TrackDifficulty }[];
  retry_after: string | null;
};

export type LiveQuizStatus = "lobby" | "question" | "reveal" | "finished";

export type LiveQuizRow = {
  id: string;
  host_id: string;
  classroom_id: string | null;
  join_code: string;
  title: string;
  status: LiveQuizStatus;
  current_index: number;
  question_ids: string[];
  question_started_at: string | null;
  created_at: string;
  ended_at: string | null;
};

export type LiveQuizPlayerRow = {
  quiz_id: string;
  user_id: string;
  display_name: string;
  score: number;
  joined_at: string;
};

export type LiveQuizLanguageRpcRow = {
  language: string;
  question_count: number;
};

export type LiveQuizRevealRpcResult = {
  question_index: number;
  correct_index: number;
  explanation: string;
  distribution: number[];
};

/** jsonb de get_live_quiz_state; `reveal` e o acerto em `my_answer` só existem no estado `reveal`. */
export type LiveQuizStateRpcResult = {
  id: string;
  title: string;
  status: LiveQuizStatus;
  is_host: boolean;
  join_code: string;
  classroom_id: string | null;
  current_index: number;
  question_count: number;
  question_started_at: string | null;
  server_now: string;
  time_limit_seconds: number;
  player_count: number;
  answered_count: number;
  question: {
    prompt: string;
    code: string | null;
    code_language: string | null;
    options: string[];
  } | null;
  reveal: Omit<LiveQuizRevealRpcResult, "question_index"> | null;
  my_answer: { choice: number; correct?: boolean; points?: number } | null;
  my_score: number | null;
  my_rank: number | null;
  players: string[] | null;
};

export type LiveQuizScoreboardRpcRow = {
  rank: number;
  display_name: string;
  score: number;
  is_me: boolean;
};

export type ClassroomWeeklySummaryRpcResult = {
  classroom_id: string;
  classroom_name: string;
  window_start: string;
  window_end: string;
  has_scope: boolean;
  total_students: number;
  active_students: number;
  active_students_prev: number;
  lessons_completed: number;
  lessons_completed_prev: number;
  inactive_students: {
    user_id: string;
    username: string;
    full_name: string | null;
    last_activity: string | null;
  }[];
  hardest_lessons: {
    lesson_id: string;
    title: string;
    failed_attempts: number;
    students: number;
    top_case_label: string | null;
    top_case_failures: number;
  }[];
  highlights: {
    user_id: string;
    username: string;
    full_name: string | null;
    completed: number;
    completed_prev: number;
  }[];
};

export type VerifiedCertificateRpcRow = {
  code: string;
  issued_at: string;
  lessons_completed: number;
  track_title: string;
  track_language: string;
  track_estimated_minutes: number;
  holder_username: string;
  holder_full_name: string | null;
};

export type UserCertificateRpcRow = {
  code: string;
  issued_at: string;
  lessons_completed: number;
  track_id: string;
  track_title: string;
};

// --- Roadmap 2026-12 (migração 20261211000002) ---

export type SavedMessageRow = {
  user_id: string;
  message_id: string;
  conversation_id: string;
  note: string | null;
  created_at: string;
};

export type SavedMessageInsert = {
  user_id?: string;
  message_id: string;
  conversation_id: string;
  note?: string | null;
};

export type StaffAuditLogRow = {
  id: number;
  actor_id: string | null;
  action: string;
  target_table: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

export type ModerationTimeoutRow = {
  user_id: string;
  until: string;
  reason: string;
  created_by: string | null;
  created_at: string;
};

export type AppAnnouncementTone = "info" | "warning" | "maintenance" | "success";
export type AppAnnouncementPlatform = "web" | "desktop" | "android";

export type AppAnnouncementRow = {
  id: string;
  title: string;
  body: string;
  tone: AppAnnouncementTone;
  platforms: AppAnnouncementPlatform[];
  link_href: string | null;
  starts_at: string;
  ends_at: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type AppAnnouncementInsert = {
  title: string;
  body?: string;
  tone?: AppAnnouncementTone;
  platforms?: AppAnnouncementPlatform[];
  link_href?: string | null;
  starts_at?: string;
  ends_at?: string | null;
  is_active?: boolean;
  created_by?: string | null;
};

export type StreakFreezeRow = {
  user_id: string;
  available: number;
  used_total: number;
  last_used_on: string | null;
  updated_at: string;
};

export type LessonDiscussionRow = {
  id: string;
  lesson_id: string;
  user_id: string;
  content: string;
  is_spoiler: boolean;
  created_at: string;
};

export type LessonDiscussionInsert = {
  lesson_id: string;
  user_id?: string;
  content: string;
  is_spoiler?: boolean;
};

export type LessonDiscussionVoteRow = {
  discussion_id: string;
  user_id: string;
  created_at: string;
};

export type HeatmapVisibility = "private" | "friends" | "public";

export type ProfileSharingPrefsRow = {
  user_id: string;
  friend_feed_enabled: boolean;
  heatmap_visibility: HeatmapVisibility;
  league_enabled: boolean;
  updated_at: string;
};

export type StudyHeatmapRow = {
  activity_date: string;
  lessons_count: number;
};

export type ActivityEventKind =
  | "certificate"
  | "track_completed"
  | "exam_passed"
  | "streak_milestone"
  | "badge";

export type FriendActivityFeedRow = {
  event_id: string;
  user_id: string;
  kind: ActivityEventKind;
  payload: Record<string, unknown>;
  created_at: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  avatar_path: string | null;
  applause_count: number;
  applauded_by_me: boolean;
};

export type YearInReviewRpcResult = {
  year: number;
  lessons_passed: number;
  submissions: number;
  xp: number;
  active_days: number;
  longest_streak: number;
  top_language: { language: string; lessons: number } | null;
  busiest_day: { date: string; submissions: number } | null;
  busiest_hour: number | null;
  busiest_weekday: number | null;
  toughest_case: {
    lesson_title: string | null;
    lesson_slug: string | null;
    case_label: string | null;
    failures: number;
  } | null;
  certificates: { count: number; titles: string[] } | null;
  exams_passed: number;
  duels_won: number;
  new_friends: number;
};

export type Database = {
  public: {
    Tables: {
      profile_sharing_prefs: {
        Row: ProfileSharingPrefsRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      saved_messages: {
        Row: SavedMessageRow;
        Insert: SavedMessageInsert;
        Update: never;
        Relationships: [];
      };
      staff_audit_log: {
        Row: StaffAuditLogRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      moderation_timeouts: {
        Row: ModerationTimeoutRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      app_announcements: {
        Row: AppAnnouncementRow;
        Insert: AppAnnouncementInsert;
        Update: Partial<AppAnnouncementInsert>;
        Relationships: [];
      };
      streak_freezes: {
        Row: StreakFreezeRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      lesson_discussions: {
        Row: LessonDiscussionRow;
        Insert: LessonDiscussionInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "lesson_discussions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      lesson_discussion_votes: {
        Row: LessonDiscussionVoteRow;
        Insert: { discussion_id: string; user_id?: string };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "lesson_discussion_votes_discussion_id_fkey";
            columns: ["discussion_id"];
            isOneToOne: false;
            referencedRelation: "lesson_discussions";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_provider_assessments: {
        Row: {
          id: string;
          provider: string;
          plan: string;
          training_use: string;
          retention: string;
          regions: string;
          intl_transfer: string;
          saas_terms: string;
          sources: string[];
          status: string;
          reviewed_by: string | null;
          reviewed_at: string | null;
        };
        Insert: {
          id?: string;
          provider?: string;
          plan?: string;
          training_use?: string;
          retention?: string;
          regions?: string;
          intl_transfer?: string;
          saas_terms?: string;
          sources?: string[];
          status?: string;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
        };
        Update: {
          id?: string;
          provider?: string;
          plan?: string;
          training_use?: string;
          retention?: string;
          regions?: string;
          intl_transfer?: string;
          saas_terms?: string;
          sources?: string[];
          status?: string;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
        };
        Relationships: [];
      };
      ai_model_catalog: {
        Row: {
          id: string;
          provider: string;
          model_id: string;
          display_name: string;
          tier: string;
          categories: string[];
          context_window: number | null;
          max_output_tokens: number;
          supports_tools: boolean;
          input_cost_per_million: number;
          output_cost_per_million: number;
          health: string;
          enabled: boolean;
          assessment_id: string;
        };
        Insert: {
          id?: string;
          provider?: string;
          model_id?: string;
          display_name?: string;
          tier?: string;
          categories?: string[];
          context_window?: number | null;
          max_output_tokens?: number;
          supports_tools?: boolean;
          input_cost_per_million?: number;
          output_cost_per_million?: number;
          health?: string;
          enabled?: boolean;
          assessment_id?: string;
        };
        Update: {
          id?: string;
          provider?: string;
          model_id?: string;
          display_name?: string;
          tier?: string;
          categories?: string[];
          context_window?: number | null;
          max_output_tokens?: number;
          supports_tools?: boolean;
          input_cost_per_million?: number;
          output_cost_per_million?: number;
          health?: string;
          enabled?: boolean;
          assessment_id?: string;
        };
        Relationships: [];
      };
      ai_provider_credentials: {
        Row: {
          user_id: string;
          provider: string;
          last4: string;
          created_at: string;
        };
        Insert: {
          user_id?: string;
          provider?: string;
          last4?: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          provider?: string;
          last4?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      ai_usage_events: {
        Row: {
          id: string;
          user_id: string;
          provider: string;
          model_id: string;
          billing_source: string;
          status: string;
          error_code: string | null;
          input_tokens: number;
          output_tokens: number;
          estimated_cost_usd: number;
          latency_ms: number;
          tool_calls: number;
          fallback_from: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          provider?: string;
          model_id?: string;
          billing_source?: string;
          status?: string;
          error_code?: string | null;
          input_tokens?: number;
          output_tokens?: number;
          estimated_cost_usd?: number;
          latency_ms?: number;
          tool_calls?: number;
          fallback_from?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          provider?: string;
          model_id?: string;
          billing_source?: string;
          status?: string;
          error_code?: string | null;
          input_tokens?: number;
          output_tokens?: number;
          estimated_cost_usd?: number;
          latency_ms?: number;
          tool_calls?: number;
          fallback_from?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: ProfileRow;
        Insert: ProfileInsert;
        Update: ProfileUpdate;
        Relationships: [];
      };
      public_profiles: {
        Row: PublicProfileRow;
        Insert: PublicProfileInsert;
        Update: PublicProfileUpdate;
        Relationships: [
          {
            foreignKeyName: "public_profiles_id_fkey";
            columns: ["id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      friendships: {
        Row: FriendshipRow;
        Insert: FriendshipInsert;
        Update: FriendshipUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_friendships_requester_id";
            columns: ["requester_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_friendships_addressee_id";
            columns: ["addressee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      project_likes: {
        Row: ProjectLikeRow;
        Insert: ProjectLikeInsert;
        Update: ProjectLikeUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_project_likes_project_id";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "sandbox_projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_project_likes_user_id";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      project_comments: {
        Row: ProjectCommentRow;
        Insert: ProjectCommentInsert;
        Update: ProjectCommentUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_project_comments_project_id";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "sandbox_projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_project_comments_user_id";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      sandbox_projects: {
        Row: SandboxProjectRow;
        Insert: SandboxProjectInsert;
        Update: SandboxProjectUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_sandbox_projects_user_id";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      sandbox_project_versions: {
        Row: SandboxProjectVersionRow;
        Insert: SandboxProjectVersionInsert;
        Update: SandboxProjectVersionUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_sandbox_project_versions_project_id";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "sandbox_projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_sandbox_project_versions_user_id";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      sandbox_project_collaborators: {
        Row: SandboxProjectCollaboratorRow;
        Insert: SandboxProjectCollaboratorInsert;
        Update: SandboxProjectCollaboratorUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_sandbox_project_collaborators_project_id";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "sandbox_projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_sandbox_project_collaborators_owner_id";
            columns: ["owner_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_sandbox_project_collaborators_collaborator_id";
            columns: ["collaborator_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_conversations: {
        Row: ChatConversationRow;
        Insert: ChatConversationInsert;
        Update: ChatConversationUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_chat_conversations_created_by";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_conversation_members: {
        Row: ChatConversationMemberRow;
        Insert: ChatConversationMemberInsert;
        Update: ChatConversationMemberUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_chat_members_conversation_id";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "chat_conversations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_chat_members_user_id";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_messages: {
        Row: ChatMessageRow;
        Insert: ChatMessageInsert;
        Update: ChatMessageUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_chat_messages_conversation_id";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "chat_conversations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_chat_messages_sender_id";
            columns: ["sender_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_message_reactions: {
        Row: ChatMessageReactionRow;
        Insert: ChatMessageReactionInsert;
        Update: Partial<ChatMessageReactionRow>;
        Relationships: [
          {
            foreignKeyName: "fk_chat_message_reactions_message_id";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "chat_messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_chat_message_reactions_user_id";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      titles: {
        Row: TitleRow;
        Insert: TitleRow;
        Update: Partial<TitleRow>;
        Relationships: [];
      };
      user_titles: {
        Row: UserTitleRow;
        Insert: UserTitleRow;
        Update: Partial<UserTitleRow>;
        Relationships: [];
      };
      profile_presence: {
        Row: ProfilePresenceRow;
        Insert: ProfilePresenceRow;
        Update: Partial<ProfilePresenceRow>;
        Relationships: [];
      };
      user_blocks: {
        Row: UserBlockRow;
        Insert: UserBlockInsert;
        Update: Partial<UserBlockRow>;
        Relationships: [
          {
            foreignKeyName: "fk_user_blocks_blocker_id";
            columns: ["blocker_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_user_blocks_blocked_id";
            columns: ["blocked_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      classroom_assignments: {
        Row: {
          id: string;
          classroom_id: string;
          track_id: string;
          due_date: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      classroom_members: {
        Row: {
          classroom_id: string;
          user_id: string;
          joined_at: string;
          replay_consent: boolean;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      lesson_attempt_timelines: {
        Row: LessonAttemptTimelineRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      classroom_live_sessions: {
        Row: ClassroomLiveSessionRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      classroom_live_status: {
        Row: ClassroomLiveStatusRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      code_duels: {
        Row: CodeDuelRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      study_sessions: {
        Row: StudySessionRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      track_certificates: {
        Row: TrackCertificateRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      track_exam_attempts: {
        Row: TrackExamAttemptRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      track_placement_attempts: {
        Row: TrackPlacementAttemptRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      live_quizzes: {
        Row: LiveQuizRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      live_quiz_players: {
        Row: LiveQuizPlayerRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      moderation_reports: {
        Row: ModerationReportRow;
        Insert: ModerationReportInsert;
        Update: Partial<ModerationReportRow>;
        Relationships: [
          {
            foreignKeyName: "fk_moderation_reports_reporter_id";
            columns: ["reporter_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      error_events: {
        Row: ErrorEventRow;
        Insert: ErrorEventInsert;
        Update: Partial<ErrorEventRow>;
        Relationships: [];
      };
      notifications: {
        Row: NotificationRow;
        Insert: NotificationInsert;
        Update: NotificationUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_notifications_recipient_id";
            columns: ["recipient_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_notifications_actor_id";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      push_devices: {
        Row: PushDeviceRow;
        Insert: PushDeviceInsert;
        Update: PushDeviceUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_push_devices_user_id";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      call_sessions: {
        Row: CallSessionRow;
        Insert: CallSessionInsert;
        Update: CallSessionUpdate;
        Relationships: [
          {
            foreignKeyName: "fk_call_sessions_conversation_id";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "chat_conversations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_call_sessions_caller_id";
            columns: ["caller_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fk_call_sessions_answered_by";
            columns: ["answered_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      tracks: {
        Row: TrackRow;
        Insert: TrackInsert;
        Update: TrackUpdate;
        Relationships: [];
      };
      lessons: {
        Row: LessonRow;
        Insert: LessonInsert;
        Update: LessonUpdate;
        Relationships: [
          {
            foreignKeyName: "lessons_track_id_fkey";
            columns: ["track_id"];
            isOneToOne: false;
            referencedRelation: "tracks";
            referencedColumns: ["id"];
          },
        ];
      };
      client_error_logs: {
        Row: ClientErrorLogRow;
        Insert: ClientErrorLogInsert;
        Update: ClientErrorLogUpdate;
        Relationships: [
          {
            foreignKeyName: "client_error_logs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      learning_lesson_attempts: {
        Row: LearningLessonAttemptRow;
        Insert: LearningLessonAttemptInsert;
        Update: LearningLessonAttemptUpdate;
        Relationships: [
          {
            foreignKeyName: "learning_lesson_attempts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "learning_lesson_attempts_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      user_lesson_progress: {
        Row: UserLessonProgressRow;
        Insert: Partial<UserLessonProgressRow> &
          Pick<UserLessonProgressRow, "user_id" | "lesson_id">;
        Update: Partial<UserLessonProgressRow>;
        Relationships: [
          {
            foreignKeyName: "user_lesson_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_lesson_progress_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      exercise_submissions: {
        Row: ExerciseSubmissionRow;
        Insert: Partial<ExerciseSubmissionRow> &
          Pick<ExerciseSubmissionRow, "user_id" | "lesson_id" | "code">;
        Update: Partial<ExerciseSubmissionRow>;
        Relationships: [
          {
            foreignKeyName: "exercise_submissions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exercise_submissions_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      code_runner_rate_limits: {
        Row: {
          user_id: string;
          window_started_at: string;
          request_count: number;
          last_request_at: string;
        };
        Insert: {
          user_id: string;
          window_started_at?: string;
          request_count?: number;
          last_request_at?: string;
        };
        Update: {
          user_id?: string;
          window_started_at?: string;
          request_count?: number;
          last_request_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "code_runner_rate_limits_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profile_portfolios: {
        Row: {
          user_id: string;
          open_to_work: boolean;
          social_links: Record<string, string>;
          featured_repos: unknown[];
          featured_repos_synced_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          open_to_work?: boolean;
          social_links?: Record<string, string>;
          featured_repos?: unknown[];
          featured_repos_synced_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          open_to_work?: boolean;
          social_links?: Record<string, string>;
          featured_repos?: unknown[];
          featured_repos_synced_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      sandbox_project_github_links: {
        Row: {
          project_id: string;
          owner_id: string;
          repo_full_name: string;
          branch: string;
          root_path: string;
          base_commit_sha: string;
          tracked_paths: string[];
          imported_at: string;
          last_pushed_at: string | null;
        };
        Insert: {
          project_id: string;
          owner_id: string;
          repo_full_name: string;
          branch: string;
          root_path?: string;
          base_commit_sha: string;
          tracked_paths?: string[];
          imported_at?: string;
          last_pushed_at?: string | null;
        };
        Update: {
          project_id?: string;
          owner_id?: string;
          repo_full_name?: string;
          branch?: string;
          root_path?: string;
          base_commit_sha?: string;
          tracked_paths?: string[];
          imported_at?: string;
          last_pushed_at?: string | null;
        };
        Relationships: [];
      };
      voice_call_push_rate_limits: {
        Row: {
          user_id: string;
          conversation_id: string;
          last_sent_at: string;
        };
        Insert: {
          user_id: string;
          conversation_id: string;
          last_sent_at?: string;
        };
        Update: {
          user_id?: string;
          conversation_id?: string;
          last_sent_at?: string;
        };
        Relationships: [];
      };
      lesson_reviews: {
        Row: LessonReviewRow;
        Insert: {
          user_id: string;
          lesson_id: string;
          next_review_at: string;
          interval_days?: number;
          ease_factor?: number;
          repetitions?: number;
          lapses?: number;
          reviews_total?: number;
          reviews_passed?: number;
          last_quality?: number;
          last_reviewed_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          next_review_at?: string;
          interval_days?: number;
          ease_factor?: number;
          repetitions?: number;
          lapses?: number;
          reviews_total?: number;
          reviews_passed?: number;
          last_quality?: number;
          last_reviewed_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lesson_reviews_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_reviews_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      daily_challenge_completions: {
        Row: DailyChallengeCompletionRow;
        Insert: {
          user_id: string;
          challenge_date: string;
          lesson_id: string;
          xp_bonus?: number;
          hint_level_used?: number;
          completed_at?: string;
        };
        Update: {
          xp_bonus?: number;
          hint_level_used?: number;
        };
        Relationships: [
          {
            foreignKeyName: "daily_challenge_completions_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "daily_challenge_completions_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      privacy_consents: {
        Row: PrivacyConsentRow;
        Insert: PrivacyConsentInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "fk_privacy_consents_user_id";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      badges: {
        Row: BadgeRow;
        Insert: BadgeInsert;
        Update: BadgeUpdate;
        Relationships: [
          {
            foreignKeyName: "badges_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      user_badges: {
        Row: UserBadgeRow;
        Insert: UserBadgeInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "user_badges_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_badges_badge_id_fkey";
            columns: ["badge_id"];
            isOneToOne: false;
            referencedRelation: "badges";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_badges_assigned_by_fkey";
            columns: ["assigned_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      // Só leitura dos dois membros; escrita via RPC (20261226000001).
      streak_pairs: {
        Row: StreakPairRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      league_groups: {
        Row: LeagueGroupRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      league_members: {
        Row: LeagueMemberRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      get_public_project: {
        Args: { p_id: string };
        Returns: PublicProjectRpcRow[];
      };
      staff_set_user_timeout: {
        Args: { p_user_id: string; p_minutes: number; p_reason: string };
        Returns: string | null;
      };
      upsert_ai_credential: {
        Args: { p_provider: string; p_secret: string };
        Returns: { provider: string; last4: string };
      };
      revoke_ai_credential: {
        Args: { p_provider: string };
        Returns: boolean;
      };
      record_ai_patch_decision: {
        Args: { p_project_id: string; p_target: string; p_applied: boolean };
        Returns: undefined;
      };
      export_my_ai_data: {
        Args: Record<PropertyKey, never>;
        Returns: Record<string, unknown>;
      };
      review_ai_provider_assessment: {
        Args: { p_id: string; p_status: string };
        Returns: undefined;
      };
      admin_ai_usage_summary: {
        Args: { p_days?: number };
        Returns: {
          provider: string;
          model_id: string;
          billing_source: string;
          requests: number;
          errors: number;
          users: number;
          input_tokens: number;
          output_tokens: number;
          estimated_cost_usd: number;
          avg_latency_ms: number;
          fallbacks: number;
          tool_calls: number;
        }[];
      };
      get_profile_friend_count: {
        Args: {
          p_user_id: string;
        };
        Returns: number;
      };
      is_friend_with_current_user: {
        Args: {
          target_user_id: string;
        };
        Returns: boolean;
      };
      can_view_sandbox_project: {
        Args: {
          p_project_id: string;
        };
        Returns: boolean;
      };
      is_reserved_or_impersonation_username: {
        Args: {
          p_username: string;
        };
        Returns: boolean;
      };
      are_users_friends: {
        Args: {
          p_user_a: string;
          p_user_b: string;
        };
        Returns: boolean;
      };
      is_active_chat_member: {
        Args: {
          p_conversation_id: string;
          p_user_id?: string;
        };
        Returns: boolean;
      };
      create_companion_session: {
        Args: { p_conversation_id: string };
        Returns: {
          id: string;
          token: string;
          code: string;
          primary_key: string;
          expires_at: string;
        }[];
      };
      claim_companion_session: {
        Args: { p_secret: string; p_device_label: string };
        Returns: {
          result: "ok" | "invalid" | "blocked";
          id: string | null;
          call_title: string | null;
          expires_at: string | null;
        }[];
      };
      get_companion_session: {
        Args: { p_session_id: string };
        Returns: {
          status: "waiting" | "requested" | "approved" | "ended";
          device_label: string | null;
          expires_at: string;
        }[];
      };
      approve_companion_session: {
        Args: { p_session_id: string; p_primary_key: string };
        Returns: boolean;
      };
      end_companion_session: {
        Args: { p_session_id: string };
        Returns: boolean;
      };
      try_parse_uuid: {
        Args: {
          p_raw: string;
        };
        Returns: string | null;
      };
      can_send_chat_message: {
        Args: {
          p_conversation_id: string;
        };
        Returns: boolean;
      };
      get_or_create_direct_conversation: {
        Args: {
          p_friend_id: string;
        };
        Returns: string;
      };
      create_group_conversation: {
        Args: {
          p_title: string;
          p_member_ids: string[];
        };
        Returns: string;
      };
      add_group_conversation_members: {
        Args: {
          p_conversation_id: string;
          p_member_ids: string[];
        };
        Returns: number;
      };
      remove_or_leave_group_member: {
        Args: {
          p_conversation_id: string;
          p_target_user_id?: string;
        };
        Returns: boolean;
      };
      rename_group_conversation: {
        Args: {
          p_conversation_id: string;
          p_title: string;
        };
        Returns: boolean;
      };
      mark_conversation_read: {
        Args: {
          p_conversation_id: string;
        };
        Returns: boolean;
      };
      notify_incoming_call: {
        Args: {
          p_conversation_id: string;
          p_call_id?: string | null;
          p_has_video?: boolean;
        };
        Returns: string;
      };
      mark_all_notifications_read: {
        Args: Record<string, never>;
        Returns: number;
      };
      clear_read_notifications: {
        Args: Record<string, never>;
        Returns: number;
      };
      register_push_device: {
        Args: {
          p_token: string;
        };
        Returns: undefined;
      };
      register_web_push_device: {
        Args: {
          p_endpoint: string;
          p_p256dh: string;
          p_auth: string;
        };
        Returns: undefined;
      };
      unregister_push_device: {
        Args: {
          p_token: string;
        };
        Returns: undefined;
      };
      get_learning_retention_analytics: {
        Args: {
          p_track_slug?: string | null;
        };
        Returns: LearningRetentionAnalyticsRow[];
      };
      record_lesson_attempt: {
        Args: {
          p_lesson_id: string;
          p_code: string;
          p_passed: boolean;
          p_passed_cases: number;
          p_total_cases: number;
          p_execution_ms?: number;
          p_hint_level_used?: number;
          p_failed_case_ids?: string[];
        };
        Returns: RecordLessonAttemptRpcResult;
      };
      schedule_lesson_review: {
        Args: {
          p_lesson_id: string;
          p_passed: boolean;
          p_hint_level_used?: number;
          p_reviewed_at?: string;
        };
        Returns: LessonReviewScheduleResult;
      };
      study_day: {
        Args: Record<string, never>;
        Returns: string;
      };
      get_daily_challenge: {
        Args: {
          p_date?: string;
        };
        Returns: DailyChallengeRpcResult | null;
      };
      complete_daily_challenge: {
        Args: {
          p_lesson_id: string;
          p_code: string;
          p_passed: boolean;
          p_passed_cases: number;
          p_total_cases: number;
          p_execution_ms?: number;
          p_hint_level_used?: number;
          p_failed_case_ids?: string[];
        };
        Returns: CompleteDailyChallengeRpcResult;
      };
      are_users_blocked: {
        Args: {
          p_user_a: string;
          p_user_b: string;
        };
        Returns: boolean;
      };
      set_profile_presence: {
        Args: {
          p_presence: "online" | "idle" | "dnd" | "invisible";
          p_status_text?: string | null;
          p_status_emoji?: string | null;
          p_expires_at?: string | null;
        };
        Returns: boolean;
      };
      set_profile_activity: {
        Args: { p_name?: string | null; p_kind?: "game" | "study" };
        Returns: boolean;
      };
      touch_profile_presence: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      get_my_title_progress: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      equip_title: {
        Args: { p_title_id?: string | null };
        Returns: boolean;
      };
      touch_last_seen: {
        Args: Record<string, never>;
        Returns: string | null;
      };
      search_conversation_messages: {
        Args: {
          p_conversation_id: string;
          p_query: string;
          p_limit?: number;
        };
        Returns: ChatMessageRow[];
      };
      set_chat_pinned_message: {
        Args: {
          p_conversation_id: string;
          p_message_id?: string | null;
        };
        Returns: undefined;
      };
      edit_chat_message: {
        Args: {
          p_message_id: string;
          p_content: string;
        };
        Returns: ChatMessageRow;
      };
      is_valid_reply_target: {
        Args: {
          p_conversation_id: string;
          p_reply_to_message_id: string | null;
        };
        Returns: boolean;
      };
      record_privacy_consent: {
        Args: {
          p_version?: string;
          p_channel?: Exclude<PrivacyConsentChannel, "legacy_migration">;
          p_document_type?: PrivacyConsentDocumentType;
          p_app_version?: string;
        };
        Returns: PrivacyConsentRow;
      };
      update_profile_customization: {
        Args: {
          p_avatar_path?: string | null;
          p_banner_path?: string | null;
          p_background_path?: string | null;
          p_background_preset?: ProfileBackgroundPreset;
          p_background_opacity?: number;
          p_profile_font?: ProfileFontId;
          p_banner_preset?: ProfileBannerPreset | null;
          p_accent_theme?: ProfileAccentTheme | null;
          p_avatar_frame?: ProfileAvatarFrame | null;
          p_octopy_companion?: OctopyCompanionMood | null;
          p_avatar_url?: string | null;
          p_update_avatar_url?: boolean;
          p_nameplate_type?: ProfileNameplateType | null;
          p_nameplate_preset?: ProfileNameplatePreset | null;
          p_nameplate_path?: string | null;
          p_nameplate_image_url?: string | null;
          p_update_nameplate?: boolean;
        };
        Returns: ProfileRow;
      };
      is_founder: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_staff: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      admin_health_summary: {
        Args: { p_hours?: number };
        Returns: unknown;
      };
      admin_lesson_dropoff: {
        Args: { p_days?: number };
        Returns: unknown;
      };
      admin_product_funnel: {
        Args: { p_days?: number };
        Returns: unknown;
      };
      // Sequência em dupla (20261226000001); retornos JSONB validados por Zod.
      invite_streak_pair: {
        Args: { p_friend_id: string };
        Returns: unknown;
      };
      accept_streak_pair: {
        Args: { p_pair_id: string };
        Returns: unknown;
      };
      leave_streak_pair: {
        Args: { p_pair_id: string };
        Returns: undefined;
      };
      list_my_streak_pairs: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      set_study_reminder_prefs: {
        Args: { p_enabled: boolean; p_local_time: string; p_tz_offset_minutes: number };
        Returns: undefined;
      };
      get_my_league: {
        Args: Record<string, never>;
        Returns: unknown;
      };
      admin_set_badge_rule: {
        Args: { p_badge_id: string; p_rule: { kind: string; threshold: number } | null };
        Returns: undefined;
      };
      admin_preview_badge_rule: {
        Args: { p_kind: string; p_threshold: number };
        Returns: number;
      };
      admin_apply_badge_rule: {
        Args: { p_badge_id: string };
        Returns: number;
      };
      // Somente service_role (ai-gateway e pg_cron); sem EXECUTE para clientes.
      acquire_ai_gateway_slot: {
        Args: {
          p_user_id: string;
          p_max_concurrent?: number;
          p_ttl_seconds?: number;
        };
        Returns: string | null;
      };
      release_ai_gateway_slot: {
        Args: { p_slot_id: string };
        Returns: undefined;
      };
      purge_expired_operational_data: {
        Args: Record<string, never>;
        Returns: Record<string, number>;
      };
      set_user_admin_role: {
        Args: {
          p_target_user_id: string;
          p_is_admin: boolean;
        };
        Returns: SetUserAdminRoleResult[];
      };
      /** Só `service_role` (Edge Function `storage-cleanup`). */
      list_orphan_profile_media: {
        Args: { p_min_age_hours?: number; p_limit?: number };
        Returns: Array<{ name: string; size_bytes: number }>;
      };
      /** Só o pg_cron (`codit-profile-media-cleanup`); sem GRANT a clientes. */
      invoke_profile_media_cleanup: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      list_my_classrooms: {
        Args: Record<string, never>;
        Returns: Array<{
          id: string;
          name: string;
          role: "owner" | "member";
          invite_code: string | null;
          owner_username: string;
          member_count: number;
          created_at: string;
        }>;
      };
      create_classroom: { Args: { p_name: string }; Returns: string };
      join_classroom: { Args: { p_code: string }; Returns: string | null };
      leave_classroom: { Args: { p_classroom_id: string }; Returns: undefined };
      delete_classroom: { Args: { p_classroom_id: string }; Returns: undefined };
      remove_classroom_member: {
        Args: { p_classroom_id: string; p_user_id: string };
        Returns: undefined;
      };
      assign_track_to_classroom: {
        Args: { p_classroom_id: string; p_track_id: string; p_due_date?: string | null };
        Returns: undefined;
      };
      unassign_track_from_classroom: {
        Args: { p_classroom_id: string; p_track_id: string };
        Returns: undefined;
      };
      get_classroom_progress: {
        Args: { p_classroom_id: string };
        Returns: Array<{
          user_id: string;
          username: string;
          full_name: string | null;
          completed_lessons: number;
          total_lessons: number;
          last_activity: string | null;
        }>;
      };
      get_concept_mastery: {
        Args: Record<string, never>;
        Returns: ConceptMasteryRpcRow[];
      };
      save_lesson_attempt_timeline: {
        Args: {
          p_lesson_id: string;
          p_events: unknown;
          p_duration_ms: number;
          p_run_count: number;
          p_pasted_chars: number;
          p_passed: boolean;
          p_passed_cases: number;
          p_total_cases: number;
        };
        Returns: string;
      };
      set_classroom_replay_consent: {
        Args: { p_classroom_id: string; p_consent: boolean };
        Returns: undefined;
      };
      list_attempt_timelines: {
        Args: { p_user_id: string; p_lesson_id?: string | null };
        Returns: AttemptTimelineSummaryRpcRow[];
      };
      get_attempt_timeline: {
        Args: { p_timeline_id: string };
        Returns: LessonAttemptTimelineRow;
      };
      start_classroom_live_session: {
        Args: { p_classroom_id: string; p_lesson_id?: string | null };
        Returns: string;
      };
      end_classroom_live_session: {
        Args: { p_session_id: string };
        Returns: undefined;
      };
      get_my_active_live_sessions: {
        Args: Record<string, never>;
        Returns: ActiveLiveSessionRpcRow[];
      };
      report_classroom_live_status: {
        Args: {
          p_session_id: string;
          p_lesson_id: string | null;
          p_activity: ClassroomLiveActivity;
          p_passed_cases: number;
          p_total_cases: number;
          p_code_snapshot: string | null;
          p_help_requested: boolean;
          p_help_message?: string | null;
        };
        Returns: undefined;
      };
      send_classroom_live_note: {
        Args: { p_session_id: string; p_user_id: string; p_note: string };
        Returns: undefined;
      };
      upsert_classroom_lesson: {
        Args: {
          p_classroom_id: string;
          p_lesson_id: string | null;
          p_title: string;
          p_summary: string;
          p_content_md: string;
          p_language: string;
          p_starter_code: string;
          p_solution_code: string;
          p_test_cases: unknown;
          p_hints: unknown;
          p_concepts: string[];
          p_difficulty: string;
        };
        Returns: { lesson_id: string; slug: string; track_id: string };
      };
      archive_classroom_lesson: {
        Args: { p_lesson_id: string };
        Returns: undefined;
      };
      list_classroom_lessons: {
        Args: { p_classroom_id: string };
        Returns: ClassroomLessonRpcRow[];
      };
      create_code_duel: {
        Args: { p_opponent_id: string; p_lesson_id?: string | null };
        Returns: string;
      };
      respond_code_duel: {
        Args: { p_duel_id: string; p_accept: boolean };
        Returns: undefined;
      };
      report_code_duel_progress: {
        Args: { p_duel_id: string; p_passed_cases: number };
        Returns: {
          status: CodeDuelStatus;
          winner_id: string | null;
          elapsed_ms?: number;
        };
      };
      cancel_code_duel: {
        Args: { p_duel_id: string };
        Returns: undefined;
      };
      list_my_code_duels: {
        Args: Record<string, never>;
        Returns: CodeDuelListRpcRow[];
      };
      create_study_session: {
        Args: { p_conversation_id: string; p_lesson_id: string };
        Returns: StudySessionRpcResult;
      };
      accept_study_session: {
        Args: { p_session_id: string };
        Returns: StudySessionRpcResult;
      };
      end_study_session: {
        Args: { p_session_id: string };
        Returns: undefined;
      };
      get_study_session: {
        Args: { p_session_id: string };
        Returns: StudySessionRpcResult;
      };
      is_study_session_participant: {
        Args: { p_session_id: string };
        Returns: boolean;
      };
      issue_track_certificate: {
        Args: { p_track_id: string };
        Returns: string;
      };
      get_lesson_hints: {
        Args: { p_lesson_id: string; p_open_level?: number };
        Returns: {
          hint_level: number;
          title: string;
          content: string | null;
          attempts_needed: number | null;
        }[];
      };
      get_track_unlock_states: {
        Args: Record<string, never>;
        Returns: TrackUnlockStateRow[];
      };
      get_track_exam: {
        Args: { p_track_id: string };
        Returns: GetTrackExamRpcResult;
      };
      submit_track_exam: {
        Args: { p_track_id: string; p_answers: number[] };
        Returns: SubmitTrackExamRpcResult;
      };
      get_track_placement: {
        Args: { p_track_id: string };
        Returns: GetTrackExamRpcResult;
      };
      submit_track_placement: {
        Args: { p_track_id: string; p_answers: number[] };
        Returns: SubmitTrackExamRpcResult;
      };
      list_live_quiz_languages: {
        Args: Record<string, never>;
        Returns: LiveQuizLanguageRpcRow[];
      };
      create_live_quiz: {
        Args: {
          p_title: string;
          p_languages: string[];
          p_question_count?: number;
          p_classroom_id?: string | null;
        };
        Returns: string;
      };
      join_live_quiz: {
        Args: { p_code: string };
        Returns: string | null;
      };
      start_live_quiz: {
        Args: { p_quiz_id: string };
        Returns: LiveQuizStatus;
      };
      next_live_quiz_question: {
        Args: { p_quiz_id: string };
        Returns: LiveQuizStatus;
      };
      reveal_live_quiz: {
        Args: { p_quiz_id: string };
        Returns: LiveQuizRevealRpcResult;
      };
      end_live_quiz: {
        Args: { p_quiz_id: string };
        Returns: LiveQuizStatus;
      };
      answer_live_quiz: {
        Args: { p_quiz_id: string; p_question_index: number; p_choice: number };
        Returns: { accepted: boolean; question_index: number; choice: number };
      };
      get_live_quiz_state: {
        Args: { p_quiz_id: string };
        Returns: LiveQuizStateRpcResult;
      };
      get_live_quiz_scoreboard: {
        Args: { p_quiz_id: string; p_limit?: number };
        Returns: LiveQuizScoreboardRpcRow[];
      };
      is_live_quiz_host: {
        Args: { p_quiz_id: string };
        Returns: boolean;
      };
      is_live_quiz_participant: {
        Args: { p_quiz_id: string };
        Returns: boolean;
      };
      live_quiz_points: {
        Args: { p_correct: boolean; p_elapsed_seconds: number };
        Returns: number;
      };
      get_classroom_weekly_summary: {
        Args: { p_classroom_id: string };
        Returns: ClassroomWeeklySummaryRpcResult;
      };
      verify_track_certificate: {
        Args: { p_code: string };
        Returns: VerifiedCertificateRpcRow[];
      };
      list_user_certificates: {
        Args: { p_user_id: string };
        Returns: UserCertificateRpcRow[];
      };
      admin_list_lessons: {
        Args: { p_track_id?: string | null };
        Returns: LessonRow[];
      };
      admin_list_tracks: {
        Args: Record<string, never>;
        Returns: TrackRow[];
      };
      admin_upsert_lesson: {
        Args: {
          p_id: string | null;
          p_track_id: string;
          p_slug: string;
          p_title: string;
          p_summary: string;
          p_content_md: string;
          p_starter_code: string;
          p_solution_code: string;
          p_language: string;
          p_order_index: number;
          p_xp_reward: number;
          p_estimated_minutes: number;
          p_hints: LessonHintJson[];
          p_test_cases: LessonTestCaseJson[];
          p_assertions: unknown[];
          p_is_published: boolean;
        };
        Returns: string;
      };
      admin_list_moderation_reports: {
        Args: {
          p_status?: ModerationReportStatus | null;
          p_limit?: number;
        };
        Returns: AdminModerationReportRow[];
      };
      admin_resolve_moderation_report: {
        Args: {
          p_report_id: string;
          p_status: Exclude<ModerationReportStatus, "open">;
          p_note?: string | null;
        };
        Returns: boolean;
      };
      admin_list_users: {
        Args: {
          p_query?: string;
          p_limit?: number;
        };
        Returns: AdminListedUserRow[];
      };
      update_profile_status: {
        Args: {
          p_status_text?: string | null;
          p_status_emoji?: string | null;
          p_status_gif_url?: string | null;
        };
        Returns: boolean;
      };
      accept_privacy_terms: {
        Args: {
          p_version?: string;
        };
        Returns: string;
      };
      export_my_account_data: {
        Args: Record<string, never>;
        Returns: Record<string, unknown>;
      };
      delete_my_account: {
        Args: {
          p_confirm_username: string;
        };
        Returns: boolean;
      };
      get_learning_analytics_summary: {
        Args: Record<string, never>;
        Returns: LearningAnalyticsSummaryRpcResult;
      };
      set_profile_sharing_prefs: {
        Args: {
          p_friend_feed_enabled?: boolean | null;
          p_heatmap_visibility?: HeatmapVisibility | null;
          p_league_enabled?: boolean | null;
        };
        Returns: ProfileSharingPrefsRow;
      };
      get_study_heatmap: {
        Args: { p_user_id: string; p_days?: number; p_tz_offset_minutes?: number };
        Returns: StudyHeatmapRow[];
      };
      get_friend_activity_feed: {
        Args: { p_limit?: number; p_before?: string | null; p_before_id?: string | null };
        Returns: FriendActivityFeedRow[];
      };
      set_activity_applause: {
        Args: { p_event_id: string; p_applaud?: boolean };
        Returns: { applauded: boolean; applause_count: number };
      };
      get_my_year_in_review: {
        Args: { p_year: number; p_tz_offset_minutes?: number };
        Returns: YearInReviewRpcResult;
      };
      get_friends_weekly_xp_ranking: {
        Args: Record<string, never>;
        Returns: FriendsWeeklyXpRankingRow[];
      };
      consume_code_runner_rate_limit: {
        Args: {
          p_user_id: string;
          p_max_requests?: number;
          p_window_seconds?: number;
          p_cooldown_seconds?: number;
        };
        Returns: {
          allowed: boolean;
          retry_after_seconds: number;
        };
      };
      consume_voice_call_push_slot: {
        Args: {
          p_user_id: string;
          p_conversation_id: string;
          p_cooldown_seconds?: number;
          p_max_conversations_per_hour?: number;
        };
        Returns: boolean;
      };
      can_collaborate_on_project: {
        Args: {
          p_project_id: string;
          p_user_id?: string;
        };
        Returns: boolean;
      };
      invite_project_collaborator: {
        Args: {
          p_project_id: string;
          p_friend_id: string;
        };
        Returns: SandboxProjectCollaboratorRow;
      };
      respond_project_collaborator_invite: {
        Args: {
          p_project_id: string;
          p_accept: boolean;
        };
        Returns: SandboxProjectCollaboratorRow;
      };
      get_project_collab_topic: {
        Args: { p_project_id: string };
        Returns: string;
      };
      can_join_collab_topic: {
        Args: { p_topic: string };
        Returns: boolean;
      };
      remove_project_collaborator: {
        Args: {
          p_project_id: string;
          p_target_user_id?: string;
        };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
