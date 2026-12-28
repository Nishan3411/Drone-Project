# Security and reliability notes

- JWT authorization is enforced server-side; UI role checks are never authoritative.
- Passwords are bcrypt-hashed. Demo credentials must not be reused outside demo mode.
- Helmet, strict JSON limits, CORS allowlisting, validation, and API rate limiting are enabled.
- Payload release requires a non-expired server authorization and idempotent command key.
- Commands and authorization decisions create append-only mission events.
- Production must use TLS, rotate `JWT_SECRET`, restrict integration endpoints with device credentials, and store secrets outside Git.
- MySQL backups, telemetry retention, audit retention, and incident recovery must be configured before deployment.
- `npm start` sends a content security policy with every page, hides internal error details and refuses sample secrets.
- Set `TRUST_PROXY` to the number of proxies in front of the server; otherwise all visitors share one rate limit (too low) or can dodge it (too high).
