"use client";

import { useEffect } from "react";
import { setTitleBadge } from "@/lib/title-badge";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { useVoiceCall } from "@/modules/messaging/voice-call-provider";
import { useNotifications } from "@/modules/notifications/notifications-provider";

/** Título da aba: quem está ligando ou quantos avisos ainda não foram lidos. */
export function TitleBadge() {
  const { t } = useI18n();
  const { incomingCall } = useVoiceCall();
  const { unreadBadgeCount, prefs } = useNotifications();

  let badge: string | null = null;
  if (incomingCall) {
    badge = `${t("notifications.title.calling", { name: incomingCall.callerName })} ·`;
  } else if (unreadBadgeCount > 0 && !prefs.muteAll) {
    badge = `(${unreadBadgeCount > 99 ? "99+" : unreadBadgeCount})`;
  }

  useEffect(() => {
    setTitleBadge(badge);
  }, [badge]);
  useEffect(() => () => setTitleBadge(null), []);

  return null;
}
