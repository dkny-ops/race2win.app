import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

// The Auth Admin API is server-only. Return only the fields needed by the owner.
export async function listSignedInPlayers(admin: SupabaseClient, ownerId: string): Promise<Array<{ id: string; email: string | null }>> {
  const players = new Map<string, { id: string; email: string | null }>();
  const pageSize = 1000;
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: pageSize });
    if (error || !Array.isArray(data.users)) throw new Error("Player count unavailable");
    for (const user of data.users) {
      if (user.id !== ownerId && user.email_confirmed_at && user.last_sign_in_at && !user.deleted_at && !user.is_anonymous) players.set(user.id, { id: user.id, email: user.email ?? null });
    }
    if (data.users.length < pageSize) return [...players.values()];
  }
  // Never display a partial count as a complete count.
  throw new Error("Player count exceeds supported limit");
}
