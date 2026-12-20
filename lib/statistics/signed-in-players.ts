import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

// The Auth Admin API is server-only. Never expose user records to the browser.
export async function countSignedInPlayers(admin: SupabaseClient, ownerId: string): Promise<number> {
  const ids = new Set<string>();
  const pageSize = 1000;
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: pageSize });
    if (error || !Array.isArray(data.users)) throw new Error("Player count unavailable");
    for (const user of data.users) {
      if (user.id !== ownerId && user.email_confirmed_at && user.last_sign_in_at && !user.deleted_at && !user.is_anonymous) ids.add(user.id);
    }
    if (data.users.length < pageSize) return ids.size;
  }
  // Never display a partial count as a complete count.
  throw new Error("Player count exceeds supported limit");
}
