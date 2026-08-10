# Authentication and dashboard separation

Public registration is disabled. The initial seeded administrator creates operational users from `/admin`. New accounts begin as `unassigned` and `PENDING_EMAIL_VERIFICATION`; a role cannot be assigned until the user opens the single-use email verification link. After verification, the administrator assigns Observer, Operator, or Commander and activates the account. The initial password must be changed at first login.

## Required live email configuration

```env
DATA_MODE=live
RESEND_API_KEY=re_...
RESEND_FROM_EMAIL=AI Rescue Command <accounts@your-verified-domain.example>
OTP_EXPIRY_SECONDS=300
OTP_MAX_ATTEMPTS=5
OTP_RESEND_LIMIT=3
OTP_RESEND_WINDOW_SECONDS=900
```

The sender address/domain must be verified in Resend. In live mode verification tokens are never returned through APIs, displayed by the application, sent over Socket.IO, or logged. Only an HMAC representation is stored in MySQL. If Resend is not configured, admin user creation fails before a user record is created.

## Routes

- `/admin`: administrator-only user management, audit, health, and read-only monitoring.
- `/dashboard`: shared operations experience for observer, operator, and commander.
- `/verify-email`: consumes the secure verification link for an administrator-created account.
- `/change-password`: mandatory initial-password replacement.

`/admin` is the only authoritative user-administration surface. Operational Settings contains only
mission policy and operator/session information; the obsolete duplicate user manager and OTP entry
controls have been removed. Administrators remain blocked by server-side RBAC from rescue decisions,
supply authorization, dispatch, and other operational writes.

## Run

```powershell
npm run db:migrate
npm run db:seed
npm run dev:server
npm run dev
```

Open `http://localhost:8080/login`.

## Suspended-account deletion

Only an authenticated administrator can call `DELETE /api/admin/users/:userId`, and the request body must contain `{ "confirmation": "DELETE" }`. The backend independently rejects unauthenticated users, non-administrators, self-deletion, missing accounts, and every target status except `SUSPENDED`.

Deletion is one MySQL transaction. It permanently removes the user row, password hash, active sessions, verification/password-reset challenges, and mission membership/access rows. Operational and safety history is retained: mission, alert, detection, command, authorization, supply-delivery, mission-event, and audit records are not cascaded. Nullable live account relationships are set to `NULL`; immutable historical identifiers already stored without an account foreign key remain available for accountability.

Before account removal the transaction writes a `USER_DELETED` audit event containing the internal deleted-user ID, former role/status, deleting administrator, deletion time, and retention policy. It does not retain the email, display name, password hash, session, or token data. Successful deletion emits `USER_DELETED` only to the Socket.IO `admin` room so other administrator dashboards remove the row immediately.
