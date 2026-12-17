# F-009 Guest limit message says "Please wait 600s" and one shared IP can only create 15 guests per 10 minutes
- type: ux
- priority: P3
- area: auth
- status: todo
## What's wrong / what to improve
`/api/guest` is limited to 15 per IP per 600 s window (Redis `INCR`+`EXPIRE NX`, fixed window), `/api/register` to 8. Seen twice: after QA created ~15 guests in a few minutes the home form showed "Too many requests. Please wait 600s and try again." (seconds, not minutes, and the full window even if the last hit was seconds ago). A school/office/family on one NAT starting several games in a short time would hit this, and the Redis counters are shared between prod and every dev server using the same Redis (IP "local").
## Steps to reproduce
1. POST /api/guest 16 times within 10 minutes from one IP. 2. Home form shows the error (screenshot not saved; text captured via `document.body.innerText`).
## Expected
Message "Please wait about 10 minutes" (format as m:ss / minutes), and a roomier guest limit (e.g. 30/10 min) because the guest session already lasts 90 days.
## Suggested fix
`server/guard.ts tooMany()` format `retryAfter` as minutes when >= 120; raise `max` in src/app/api/guest/route.ts; read real remaining TTL (`TTL p:rl:key`) for `retryAfter`.
## Evidence
Server response `{"error":"Too many requests. Please wait 600s and try again.","retryAfter":600,"limited":true}` (HTTP 429).
