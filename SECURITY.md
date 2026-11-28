# Security

Never commit proprietary question banks, correct answers, rubric secrets, algorithms, personal records, environment files or API keys here. Private question banks and learning policies must run server-side in separately permissioned repositories and deployments. Never ship private content as static JS/JSON or precache it in a service worker.

`PublicQuestion` is an output allowlist, not an authorization system. `ProtectedDelivery` supports paced one-at-a-time question release, opaque response IDs and account budgets, but does not prevent long-term harvesting across many accounts. Protected media is an external authorized service; no media-token signing implementation is included.

The old public `Hugloss/ordjakten` already exposes historical authored questions. Moving them to private repositories **cannot revoke prior public access**.
