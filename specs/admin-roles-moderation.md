# Account admin + moderation — approved engineering contract

## Source and scope

User approved: one selected existing account becomes admin; role-based server authorization; user list/suspend/reactivate with last-admin protection; pending/approved/rejected workshops; rejection reason+actor+time without deleting; approved data cannot be rejected to unpublish. User approved implementation, safe production migration and deployment. Existing account identity was resolved read-only; do not commit the real bootstrap email/UUID or credentials. Base e1792bdabeb98b56fbb50e5c99660c2aad2f0b5d; branch feat/admin-roles-moderation, same checkout. No Android source, protected CLAUDE.md or core users/tambal_ban columns changed. No test-user deletion or real submission moderation as deployment smoke.

## Acceptance IDs

| ID | Contract | Evidence |
|---|---|---|
| A1 | Cookie/bearer sessions resolve active user and server-held role every request; ordinary/anonymous/suspended users cannot administer; body/profile cannot elevate role | Route regressions + actual local D1/cookie/bearer integration |
| A2 | Additive auxiliary schema/migration preserves users/workshops/reviews and transport shape; existing/new users default active user | Real migration+data counts; regression tests |
| A3 | Admin sees users and can suspend/reactivate; sessions invalidated for suspended user on Web and v2; last active admin cannot be demoted/deactivated/deleted, including concurrency | Real SQLite/D1 transactions and route guards |
| A4 | Approve publishes only pending; reject retains row unverified with required reason and authentic actor/time; rejected excludes pending queue; approved cannot be rejected; duplicate/racing decisions never duplicate/contradict audits | Real D1 atomic state/race tests + local HTTP/Edge |
| A5 | Accessible Basecoat UI for account admin login, users/status actions, approval/rejection and contributor-owned feedback; private history boundaries and HTMX effects preserved | Renderer/browser keyboard/history/owner isolation tests |
| A6 | Auditable identity for mutations, safe input/CSRF-origin boundaries, no secrets/hashes/tokens in admin output, no public rejected/pending rows | Security tests/independent review |
| A7 | Operator-only selected-account bootstrap; shared-password fallback disabled ONLY after real selected admin credential login is proved; no password reset/session fabrication to manufacture proof | Operator readback + real login verification marker + roles-mode rejection of old cookies |
| A8 | Local tests/coverage/build+Linux CI pass; migration before deploy; production role/read-only checks and deploy verification, rollback documented | Execution logs and exact remote reads |

## Fixed module contract (small functions, no new framework)

New worker/src/lib/access.ts (DB owner):
- UserAccess { user_id:string; role:'user'|'admin'; status:'active'|'suspended'; admin_login_verified_at:string|null }.
- AdminActor discriminated union: {kind:'user'; userId:string} | {kind:'legacy'; userId:null}.
- getUserAccess(env,userId): default active user for an existing user with no auxiliary row; missing schema is an error, never grants admin.
- isUserActive(env,userId): boolean.
- getAdminActor(env,cookieHeader): resolves D1 user cookie/session+role; permits old signed admin cookie ONLY when ADMIN_AUTH_MODE is absent/'legacy'; roles mode ignores it. No circular imports (access may import d1; d1 active-session predicate uses SQL directly).
- markAdminLoginVerified(env,userId): sets timestamp only for active admin after authenticated password/legacy-Supabase success in login handler. Never expose public API to set marker.
- setUserStatus(env,actorUserId,targetUserId,status): Result-style outcome via {ok:true} | {ok:false,status:404|409,error:string}; transactional last-admin and current-actor guard; successful changes audited and suspension revokes sessions. No permanent user-delete endpoint.
- fetchAdminUsersAccess(env,search?): safe list {users,total}, password/token excluded; existing AdminUser fields extended role/status.

New worker/src/lib/moderation.ts (DB owner):
- decideWorkshop(env,actor,workshopId,decision:'approved'|'rejected',reason?:string): outcome {ok:true,status:'approved'|'rejected'} | {ok:false,status:404|409,error:string}.
- Reject requires nonempty bounded reason (max500); role-authenticated actor required for new rejection/status management. Transitional legacy actor may continue existing approve/delete capabilities, explicitly audited as legacy, never invented user identity.
- Atomic conditional writes and operation IDs link state+verified flag+append-only audit. Concurrent approve/reject has exactly one winning pending transition. Same-outcome retry is idempotent, does not alter actor/reason/time/audit. Reject→approve is409, not silent re-review; approved→reject is409. Missing record404. Existing verified records derive approved; do not invent historical moderators.
- fetchPendingWorkshops(env), fetchOwnModeratedWorkshops(env,userId) return appropriate private enriched rows. Keep public Workshop transport unchanged. Admin all-data can include status/reason through explicit private enrichment only.

Schema 0003_admin_roles_moderation.sql: user_access, workshop_moderation, admin_audit_log plus necessary guards/triggers/indexes. Existing/new users user/active. Role assignment is NOT public registration/profile input. Existing sessions query in d1.getSessionUser checks user_access status directly via SQL, preserving UserRow transport. AdminActor helper uses standard tb_access_token session; legacy HMAC helper remains only transitional recovery.

Routes owner: routes.ts + routes-d1.ts + validation.ts + route tests. Use getAdminActor for ALL admin paths; require user actor for new status/reject endpoints. Shared account login /api/auth/login redirects admin to /admin and marks verified login; /admin/login roles mode delegates standard email/password, not shared secret. Add POST/api/admin/users/:id/status, POST/api/admin/submissions/:id/reject and v2 equivalents; protect mutation origin/CSRF (same-origin browser requests, bearer no cookie-based exemption abuse). Existing publish/bulk must use moderation decision guard, cannot bypass rejected state. Permanent workshop deletion if retained must be distinct, explicitly role/legacy protected and audited. No new role-change UI/API.

UI owner: Basecoat/Hono views, UI JS/style tests. Preserve current render signatures or make optional compatible parameters. Admin queue publishes/rejects pending with reason form; safe confirmations/toasts/errors, user role/status actions with admin protection, clear login mode. Add /my-submissions private owner-only feedback for state/reason; do not leak another contributor's reasons. Avoid stale restored modal owners, duplicate listeners and unescaped output.

## Deployment safety

Default legacy mode during rollout, with genuine role sessions also accepted; production auxiliary migration is additive and old app still works. Bootstrap requires exact verified existing identity, no other admin unless same target already provisioned. Real user login must succeed before switching production ADMIN_AUTH_MODE=roles. Preserve existing password/Supabase fallback; do not hardcode/reset credentials or create target-user sessions. If human login cannot be completed, keep recovery mode and clearly report A7 unverified rather than claim full activation.

Tests use synthetic isolated local D1/R2 and identities only. No production role/migration writes by child agents; parent applies reviewed migration/bootstrap and reads exact results. Parent owns package/lock, CI, release version, publication and deployment commands. Baseline146tests,64.02%coverage,14CI regressions from v0.2.0; clean base.
