import type { Context } from "hono";
import * as d1 from "./d1";
import type { Env } from "./env";
import { getUserToken } from "./user-auth";

const COOKIE_NAME = "tb_admin_session";
const MAX_AGE_SECONDS = 8 * 60 * 60; // bounded session: 8h

function encodeBase64Url(data: string): string {
  return btoa(data).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(data: string): string {
  const pad = data.length % 4 === 0 ? "" : "=".repeat(4 - (data.length % 4));
  return atob(data.replace(/-/g, "+").replace(/_/g, "/") + pad);
}

async function hmacSha256(secret: string, message: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function sign(payload: string, secret: string): Promise<string> {
  return toHex(await hmacSha256(secret, payload));
}

function currentSessionPayload(): string {
  return encodeBase64Url(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS }));
}

export function getSessionCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE_NAME) return rest.join("=") || null;
  }
  return null;
}

export async function setSessionCookie(secret: string, secure: boolean): Promise<string> {
  const payload = currentSessionPayload();
  const sig = await sign(payload, secret);
  return [
    `${COOKIE_NAME}=${payload}.${sig}`,
    `Path=/`,
    `HttpOnly`,
    `SameSite=Lax`,
    `Max-Age=${MAX_AGE_SECONDS}`,
    secure ? `Secure` : null,
  ]
    .filter(Boolean)
    .join("; ");
}

export async function isAdmin(cookieHeader: string | null | undefined, secret: string): Promise<boolean> {
  const token = getSessionCookie(cookieHeader);
  if (!token) return false;
  const dot = token.lastIndexOf(".");
  if (dot <= 0 || dot === token.length - 1) return false;
  const payload = token.slice(0, dot);
  const provided = token.slice(dot + 1);
  const expected = await sign(payload, secret);
  if (!constantTimeEqual(provided, expected)) return false;
  try {
    const parsed = JSON.parse(decodeBase64Url(payload)) as { exp?: number };
    if (typeof parsed.exp !== "number" || parsed.exp < Date.now() / 1000) return false;
  } catch {
    return false;
  }
  return true;
}

export function clearSessionCookie(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/** Who is acting: an account's id, or null for the shared password, which names nobody. */
export interface Actor {
  id: string | null;
}

/** The signed-in account's id if its role is admin. Null before migration 0006. */
export async function adminAccount(c: Context<{ Bindings: Env }>): Promise<string | null> {
  const token = getUserToken(c.req.header("Cookie"));
  if (!token) return null;
  try {
    const user = await d1.getSessionUser(c.env, token);
    if (!user) return null;
    const row = await c.env.DB.prepare("SELECT role FROM users WHERE id = ?").bind(user.id).first<{ role: string }>();
    return row?.role === "admin" ? user.id : null;
  } catch {
    return null;
  }
}

/** The shared password stays for one release; set ADMIN_SHARED_PASSWORD to "0" to turn it off (ADR 0003). */
export const sharedPasswordOn = (env: Env): boolean => env.ADMIN_SHARED_PASSWORD !== "0";

/** Shared admin gate for both routes.ts (HTML) and routes-d1.ts (JSON): a browser cookie, never a bearer token. */
export async function requireAdmin(c: Context<{ Bindings: Env }>): Promise<Actor | null> {
  const id = await adminAccount(c);
  if (id) return { id };
  if (!sharedPasswordOn(c.env)) return null;
  return (await isAdmin(c.req.header("Cookie"), c.env.ADMIN_SESSION_SECRET)) ? { id: null } : null;
}

export async function validateAdminPassword(provided: string, expected: string): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("tambalban-admin-pw"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const [a, b] = await Promise.all([
    crypto.subtle.sign("HMAC", key, new TextEncoder().encode(provided)),
    crypto.subtle.sign("HMAC", key, new TextEncoder().encode(expected)),
  ]);
  return constantTimeEqual(toHex(a), toHex(b));
}
