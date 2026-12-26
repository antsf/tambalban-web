import { constantTimeEqual, sign } from "./admin-auth";
import * as d1 from "./d1";
import type { Env } from "./env";
import { SITE_URL } from "./site";

const TTL_SECONDS = 30 * 60;

/**
 * No table: the link is signed over the current password hash, so it stops working once the
 * password changes. The key is derived, so this signature is never a valid admin cookie.
 */
async function signature(env: Env, userId: string, expires: string, passwordHash: string | null): Promise<string> {
  const key = await sign("password-reset", env.ADMIN_SESSION_SECRET);
  return sign(`${userId}.${expires}.${passwordHash ?? ""}`, key);
}

/** The id of the account the link is for, or null when it was changed, is old or was already used. */
export async function readResetToken(env: Env, token: string): Promise<string | null> {
  const [userId, expires, given] = token.split(".");
  if (!userId || !expires || !given || !(Number(expires) > Date.now() / 1000)) return null;
  const account = await d1.findPasswordHash(env, userId);
  if (!account) return null;
  return constantTimeEqual(given, await signature(env, userId, expires, account.password_hash)) ? userId : null;
}

/** Mails the link if the address has an account. Callers must not reveal which it was. */
export async function sendResetMail(env: Env, email: string): Promise<void> {
  const user = await d1.findUserByEmail(env, email);
  if (!user) return;
  const expires = String(Math.floor(Date.now() / 1000) + TTL_SECONDS);
  const token = `${user.id}.${expires}.${await signature(env, user.id, expires, user.password_hash)}`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "TambalBan <no-reply@tambalban.dpdns.org>", // the domain must be verified in Resend
      to: user.email,
      subject: "Ganti password TambalBan",
      text: [
        "Ada permintaan ganti password untuk akun TambalBan dengan email ini.",
        `Buat password baru lewat link ini (berlaku 30 menit, sekali pakai):\n${SITE_URL}/reset-password?token=${token}`,
        "Kalau bukan kamu yang minta, abaikan email ini. Password kamu tidak berubah.",
      ].join("\n\n"),
    }),
  });
  if (!res.ok) console.error(`reset mail not sent: HTTP ${res.status}`);
}
