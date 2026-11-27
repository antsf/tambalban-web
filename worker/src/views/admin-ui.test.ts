import { describe, expect, it } from "vitest";
import { adminLoginPage, adminQueuePage, adminDataList, adminUsersPage, ownSubmissionsPage, homePage, submitPage } from "./pages";
import type { UnverifiedSubmission } from "../lib/supabase";
import type { Workshop } from "../lib/supabase";

const actor = { kind: "user", userId: "self" } as const;
const workshop: Workshop & { user_id: string } = { id: "workshop-1", name: "<Bengkel>", lat: -6.2, lon: 106.8, address: null, city: "Jakarta", province: null, district: null, phone: null, whatsapp: null, website: null, instagram: null, opening_hours: null, image_url: null, source: "user", verified: false, verified_at: null, motorcycle_tyres: true, car_tyres: false, truck_tyres: false, tubeless_repair: false, vulcanizer: false, balancing: false, spooring: false, roadside_service: false, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", user_id: "owner" };
const user = { id: "other", email: "test@example.invalid", phone: null, created_at: workshop.created_at, last_sign_in_at: null, role: "user" as const, status: "active" as const };
import { layout } from "./layout";

describe("A3/A4/A5 moderation presentation", () => {
  it("uses authored JSON/HTMX bulk actions rather than client-invented successful rows", () => {
    const html = adminQueuePage([workshop], actor);
    expect(html).toContain('data-bulk-action="publish"');
    expect(html).toContain('hx-post="/api/admin/bulk/publish"');
    expect(html).toContain('hx-post="/api/admin/bulk/remove"');
    expect(html).not.toContain('data-action="bulk-publish"');
  });
  it("offers confirmed approval, account-only rejection and distinct permanent deletion", () => {
    const html = adminQueuePage([{ ...workshop, moderation_status: "pending" }], actor);
    expect(html).toContain('hx-post="/api/admin/submissions/workshop-1/publish"');
    expect(html).toContain('hx-target="#toast"');
    expect(html).toContain('hx-confirm="Terbitkan');
    expect(html).toContain('data-action="reject-submission"');
    expect(html).toContain('data-reject-url="/api/admin/submissions/workshop-1/reject"');
    expect(html).toContain('<dialog id="reject-dialog" class="dialog"');
    expect(html).toContain('aria-labelledby="reject-title"');
    expect(html).toContain('name="reason"');
    expect(html).toContain('maxlength="500"');
    expect(html).toContain('required');
    expect(html).toContain('hx-ext="json-enc"');
    expect(html).toContain('Hapus permanen');
    expect(html).not.toContain('<Bengkel>');
  });
  it("does not offer new sensitive operations to recovery or unauthenticated callers", () => {
    for (const a of [undefined, { kind: "legacy", userId: null } as const]) {
      const html = adminQueuePage([workshop], a);
      expect(html).not.toContain('data-action="reject-submission"');
      expect(html).not.toContain('data-reject-url=');
      expect(html).toContain('login akun admin');
      const users = adminUsersPage([user], 1, {}, a);
      expect(users).not.toContain('hx-post="/api/admin/users/');
      expect(users).toContain('login akun admin');
    }
  });
  it("renders terminal states and never offers approval or rejection for approved/rejected data", () => {
    for (const moderation_status of ["rejected", "approved"] as const) {
      const row = { ...workshop, moderation_status, rejection_reason: '<reason> & "private"', decided_by: "admin-id", decided_at: workshop.created_at, verified: moderation_status === "approved" };
      const html = adminDataList([row], actor);
      expect(html).toContain(moderation_status === "approved" ? "Disetujui" : "Ditolak");
      expect(html).not.toContain('/publish');
      expect(html).not.toContain('data-action="reject-submission"');
      if (moderation_status === "rejected") expect(html).toContain('&lt;reason&gt; &amp; &quot;private&quot;');
    }
    const queue = adminQueuePage([{ ...workshop, moderation_status: "rejected" }], actor);
    expect(queue).not.toContain('wksp-workshop-1');
  });
  it("renders safe explicit role/status JSON forms and advisory self/last-admin guards", () => {
    const html = adminUsersPage([user, { ...user, id: "suspended", status: "suspended" }], 2, {}, actor);
    expect(html).toContain('class="table"');
    expect(html).toContain('scope="col"');
    expect(html).toContain('hx-post="/api/admin/users/other/status"');
    expect(html).toContain('name="status" value="suspended"');
    expect(html).toContain('name="status" value="active"');
    expect(html).toContain('Tangguhkan');
    expect(html).toContain('Aktifkan kembali');
    expect(html).toContain('hx-ext="json-enc"');
    const guarded = adminUsersPage([{ ...user, id: "self", role: "admin" }], 1, {}, actor);
    expect(guarded).toContain('disabled');
    expect(guarded).not.toContain('hx-post="/api/admin/users/self/status"');
    expect(guarded).toContain('Server');
    expect(guarded).not.toContain('password_hash');
  });
  it("renders owner-only private state/reason feedback without moderation controls", () => {
    const html = ownSubmissionsPage([
      { ...workshop, moderation_status: "pending" },
      { ...workshop, id: "approved", verified: true, moderation_status: "approved" },
      { ...workshop, id: "rejected", moderation_status: "rejected", rejection_reason: "<private reason>", decided_at: workshop.created_at },
    ], { email: "owner@example.invalid", admin: false });
    expect(html).toContain('Menunggu peninjauan');
    expect(html).toContain('Disetujui');
    expect(html).toContain('Ditolak');
    expect(html).toContain('&lt;private reason&gt;');
    expect(html).toMatch(/<main[^>]*hx-history="false"/);
    expect(html).not.toContain('/api/admin/submissions/');
    expect(html).not.toContain('admin-id');
    expect(ownSubmissionsPage([], { email: null, admin: false })).toContain('Belum ada kiriman');
  });
});

describe("A5 account-admin entry", () => {
  it("preserves minimal old queue DTOs and carries account identity to public-page navigation", () => {
    const oldRow: UnverifiedSubmission = workshop;
    expect(adminQueuePage([oldRow])).toContain('wksp-workshop-1');
    expect(homePage({ email: "synthetic@example.invalid", admin: true, adminActor: actor })).toContain('Admin akun');
    expect(submitPage("synthetic@example.invalid", true, undefined, actor)).toContain('Admin akun');
  });
  it("keeps old recovery and error callers compatible", () => {
    expect(adminLoginPage()).toContain('hx-post="/api/admin/login"');
    expect(adminLoginPage()).toContain('login akun admin');
    expect(adminLoginPage("<error>")).toContain('&lt;error&gt;');
  });
  it("identifies account and recovery sessions without assigning recovery a user role", () => {
    const account = layout({ title: "Admin", active: "admin", admin: true, adminActor: { kind: "user", userId: "account-id" } }, "");
    expect(account).toContain('Admin akun');
    expect(account).toContain('href="/api/auth/logout"');
    expect(account).toContain('href="/my-submissions"');
    const recovery = layout({ title: "Admin", active: "admin", admin: true, adminActor: { kind: "legacy", userId: null } }, "");
    expect(recovery).toContain('Pemulihan legacy');
    expect(recovery).not.toContain('Admin akun');
    expect(recovery).toContain('href="/api/admin/logout"');
    expect(layout({ title: "Kontribusi", active: "submit", user: "synthetic@example.invalid" }, "")).toContain('href="/my-submissions"');
  });
  it("renders role login through account authentication without claiming admin before login", () => {
    const html = adminLoginPage("roles");
    expect(html).toContain('hx-post="/api/auth/login"');
    expect(html).toContain('name="email"');
    expect(html).toContain('autocomplete="username"');
    expect(html).toContain('autocomplete="current-password"');
    expect(html).toMatch(/<main[^>]*hx-history="false"/);
    expect(html).not.toContain('href="/admin/users"');
    expect(html).not.toContain('hx-post="/api/admin/login"');
  });
});
