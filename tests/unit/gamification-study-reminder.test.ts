import { describe, expect, it } from "vitest";
import {
  STUDY_REMINDER_WINDOW_MINUTES,
  isStudyReminderDue,
  type StudyReminderCandidate,
} from "@/modules/gamification/study-reminder";

// 2026-12-11 22:10 UTC = 19:10 em UTC-3.
const NOW = Date.UTC(2026, 11, 11, 22, 10);

const base: StudyReminderCandidate = {
  enabled: true,
  localTime: "19:00",
  tzOffsetMinutes: -180,
  lastSentOn: null,
  currentStreak: 4,
  lastActivityDate: "2026-12-10",
};

describe("isStudyReminderDue", () => {
  it("sends once the local time has passed, for a live streak not yet studied today", () => {
    expect(isStudyReminderDue(base, NOW)).toBe(true);
  });
  it("waits for the chosen local time", () => {
    expect(isStudyReminderDue({ ...base, localTime: "20:00" }, NOW)).toBe(false);
  });
  it("stops after the catch-up window", () => {
    expect(STUDY_REMINDER_WINDOW_MINUTES).toBe(120);
    expect(isStudyReminderDue({ ...base, localTime: "17:00" }, NOW)).toBe(false);
    expect(isStudyReminderDue({ ...base, localTime: "17:30" }, NOW)).toBe(true);
  });
  it("does not send twice in the same local day", () => {
    expect(isStudyReminderDue({ ...base, lastSentOn: "2026-12-11" }, NOW)).toBe(false);
    expect(isStudyReminderDue({ ...base, lastSentOn: "2026-12-10" }, NOW)).toBe(true);
  });
  it("skips disabled, zero-streak, already-studied and broken streaks", () => {
    expect(isStudyReminderDue({ ...base, enabled: false }, NOW)).toBe(false);
    expect(isStudyReminderDue({ ...base, currentStreak: 0 }, NOW)).toBe(false);
    expect(isStudyReminderDue({ ...base, lastActivityDate: "2026-12-11" }, NOW)).toBe(false);
    expect(isStudyReminderDue({ ...base, lastActivityDate: "2026-12-09" }, NOW)).toBe(false);
    expect(isStudyReminderDue({ ...base, lastActivityDate: null }, NOW)).toBe(false);
  });
  it("late at night in Brasília it is still the same study day", () => {
    // 22:10 de 11-12 em Brasília = 01:10 UTC de 12-12.
    const night = Date.UTC(2026, 11, 12, 1, 10);
    const reminder = { ...base, localTime: "22:00" };
    expect(isStudyReminderDue({ ...reminder, lastActivityDate: "2026-12-11" }, night)).toBe(false);
    expect(isStudyReminderDue({ ...reminder, lastActivityDate: "2026-12-10" }, night)).toBe(true);
  });
  it("uses the local date for the once-a-day guard across timezones", () => {
    // 02:30 UTC de 12-12 ainda é 12-11 às 23:30 em UTC-3.
    const late = Date.UTC(2026, 11, 12, 2, 30);
    expect(isStudyReminderDue({ ...base, localTime: "22:00", lastSentOn: "2026-12-11" }, late)).toBe(false);
  });
});
