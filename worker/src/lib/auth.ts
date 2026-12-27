// Contributor accounts, shared by the web (cookie) and the app (bearer): only the reply differs.
import * as d1 from "./d1";
import type { Env } from "./env";
import { verifyAgainstSupabaseAuth } from "./legacy-auth";

/** Null: the email is taken. */
export async function register(env: Env, email: string, password: string) {
  if (await d1.findUserByEmail(env, email)) return null;
  const user = await d1.createUser(env, email, await d1.hashPassword(password));
  return { user, session: await d1.createSession(env, user.id) };
}

/** Null: unknown email or wrong password, not said which. */
export async function login(env: Env, email: string, password: string) {
  const found = await d1.findUserByEmail(env, email);
  if (!found) return null;
  if (found.password_hash === null) {
    // Migrated user with no D1 password yet: check the old Supabase Auth, then keep the password here.
    if (!(await verifyAgainstSupabaseAuth(env, email, password))) return null;
    await d1.setPasswordHash(env, found.id, await d1.hashPassword(password));
  } else if (!(await d1.verifyPassword(password, found.password_hash))) return null;
  const { password_hash: _unused, ...user } = found;
  return { user, session: await d1.createSession(env, user.id) };
}
