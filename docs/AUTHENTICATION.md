# Authentication and dashboard separation

Accounts live in MySQL whenever `DATA_MODE` is `simulator` or `live`, and also in demo mode with `ACCOUNT_STORE=mysql`. With `ACCOUNT_STORE=memory` only the built-in demo accounts exist and sign-up is hidden.

1. **Sign up** at `/login`: name, email, password and the role the person needs. Administrator cannot be requested.
2. **Confirm the email** with a single-use link, valid for one hour (`EMAIL_LINK_EXPIRY_SECONDS`). A newer link replaces the older one.
3. **Approval:** an administrator sees the requested role in `/admin` and approves the account with a role.
4. **Sign in.** Someone with the right password is told what is still missing (confirmation, approval, or a suspension). Anyone else only sees "Invalid email or password."

Administrators can also create accounts in `/admin`. Those people confirm their email too, and replace the given password at first sign-in.

**Forgot password:** a six-digit code is emailed, valid for five minutes. The answer is the same whether or not the account exists. A new password ends every open session.

**Suspension** ends the person's sessions at once. An administrator can reactivate or delete a suspended account.

**Test mode:** with `EMAIL_PROVIDER=test`, `LOCAL_EMAIL_PREVIEW=true` and `NODE_ENV=development`, no email is sent and the page shows the link or code instead, only to a browser on the same computer. A production server with real accounts refuses to start without a real email provider.

## Email Delivery Configuration

Verification tokens are never returned through live APIs, displayed by the application, sent over Socket.IO, or logged. Only an HMAC representation is stored in MySQL. Select a production provider with `EMAIL_PROVIDER=gmail` or `EMAIL_PROVIDER=resend`. `EMAIL_PROVIDER=auto` chooses a completely configured Gmail provider first, then Resend. An explicitly selected but incomplete provider stops server startup with a safe configuration error. `EMAIL_PROVIDER=test` is restricted to tests and demo mode.

### Gmail SMTP

```env
EMAIL_PROVIDER=gmail
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=<sender Gmail address>
SMTP_PASS=<Gmail App Password>
SMTP_FROM=AeroGuard <sender Gmail address>
```

Gmail requires an App Password where required by the Google account configuration. The normal Gmail account password must not be used. Store the App Password only in the untracked local `.env`. The SMTP transport is reused and verified once rather than reconnecting for every message.

### Resend

```env
EMAIL_PROVIDER=resend
RESEND_API_KEY=<provider API key>
RESEND_FROM_EMAIL=AeroGuard <accounts@your-verified-domain.example>
```

The sender domain must be verified in Resend for arbitrary recipients. The Resend onboarding domain can send only to the email associated with the Resend account.

### Automated tests

```env
EMAIL_PROVIDER=test
```

The test provider makes no network request and captures messages only in process memory.

### Manual Gmail delivery test

1. Configure Gmail SMTP with a dedicated App Password in `.env`.
2. Start the backend and sign in as Administrator.
3. Create a test user with an email address you control.
4. Confirm the email arrives, including Spam and Promotions folders.
5. Open the single-use verification link.
6. Confirm the administrator dashboard updates to `EMAIL_VERIFIED` without a refresh.
7. Assign Observer, Operator, or Commander.
8. Sign in as the user and complete the required password change.

Provider acceptance is recorded as `VERIFICATION_EMAIL_SENT`; it does not by itself prove inbox placement. A delivery failure retains the pending account, removes the unusable challenge, records `VERIFICATION_EMAIL_SEND_FAILED`, and permits a rate-limited retry.

## Routes

- `/admin`: administrator-only user management, audit, health, and read-only monitoring.
- `/dashboard`: shared operations experience for observer, operator, and commander.
- `/verify-email`: consumes the secure verification link for a new account.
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

Open `http://localhost:5173/login`.

## Suspended-account deletion

Only an authenticated administrator can call `DELETE /api/admin/users/:userId`, and the request body must contain `{ "confirmation": "DELETE" }`. The backend independently rejects unauthenticated users, non-administrators, self-deletion, missing accounts, and every target status except `SUSPENDED`.

Deletion is one MySQL transaction. It permanently removes the user row, password hash, active sessions, verification/password-reset challenges, and mission membership/access rows. Operational and safety history is retained: mission, alert, detection, command, authorization, supply-delivery, mission-event, and audit records are not cascaded. Nullable live account relationships are set to `NULL`; immutable historical identifiers already stored without an account foreign key remain available for accountability.

Before account removal the transaction writes a `USER_DELETED` audit event containing the internal deleted-user ID, former role/status, deleting administrator, deletion time, and retention policy. It does not retain the email, display name, password hash, session, or token data. Successful deletion emits `USER_DELETED` only to the Socket.IO `admin` room so other administrator dashboards remove the row immediately.
