import type { Page } from "@playwright/test";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./supabase-local";

/** Roda com uma conta nova, criada pela tela e apagada no fim. */
export async function withStudent(page: Page, run: () => Promise<void>) {
  const admin = createServiceRoleClient();
  const user = makeUniqueUser("runtime");
  const createdIds: string[] = [];
  try {
    await signUpViaUi(page, user);
    const userId = await findUserIdByEmail(admin, user.email);
    if (userId) createdIds.push(userId);
    await run();
  } finally {
    await cleanupUsersByIds(admin, createdIds);
  }
}
