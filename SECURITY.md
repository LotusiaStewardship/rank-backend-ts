# Security Policy

## Reporting a vulnerability

Report vulnerabilities privately through GitHub Security Advisories:

1. Open the Security tab of this repository.
2. Choose "Report a vulnerability".
3. Describe the finding and include a proof of concept when you have one.

Do not open a public issue for a vulnerability. Public disclosure before a fix
is a coordinated-disclosure failure.

## What to expect

- Reports are triaged by the maintainer (`@maff1989`), with an acknowledgment
  within 5 business days.
- A fix ships through the normal release process. The reporter is credited
  unless they ask otherwise.

## Scope

Treat these areas as high severity:

- The BlockDataSig authentication flow: `lib/api/authCache.ts`,
  `util/auth.ts`, `util/validators.ts`
- The NNG transport and flatbuffers message layer: `lib/nng-interface/`, the
  `lotus-nng-client` submodule
- Push subscription handling and VAPID/GCM credentials: `lib/push.ts`,
  `lib/api/routes/push.ts`
- Referral and admin secrets: `REFERRAL_SECRET`, `ADMIN_SECRET`
- Database access: `lib/database.ts`, `schema.prisma`

Never post `.env` values, private keys, or seed phrases in issues or chat.
Findings in documentation or examples are welcome through ordinary issues.
