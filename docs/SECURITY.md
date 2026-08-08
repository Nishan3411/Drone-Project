# Security and reliability notes

- JWT authorization is enforced server-side; UI role checks are never authoritative.
- Passwords are bcrypt-hashed. Demo credentials must not be reused outside demo mode.
- Helmet, strict JSON limits, CORS allowlisting, validation, and API rate limiting are enabled.
- Payload release requires a non-expired server authorization and idempotent command key.
- Commands and authorization decisions create append-only mission events.
- Production must use TLS, rotate `JWT_SECRET`, restrict integration endpoints with device credentials, and store secrets outside Git.
- MySQL backups, telemetry retention, audit retention, and incident recovery must be configured before deployment.
