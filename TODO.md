# TODO (next 3)
0. Upstash cleanup: review and run `npx tsx scripts/prod-cleanup.ts --apply` (dry run is done; see its printed counts) to EXPIRE TTL-less rooms, delete test rooms and test guest users/sessions.
1. Deploy the command-burn fix after Ethan's approval (do not push/deploy without it), then watch the Upstash command dashboard for a day.
2. Replace short polling with realtime push via a hosted pub/sub (e.g. Ably/Pusher free tier or Upstash pub/sub over WebSocket) so idle clients stop issuing REST commands.

## After that
- Daily game: playtest the winner/share screen on a phone, then decide on a leaderboard (needs a persistent per-date score store), a rules-of-the-day blurb, and merge.
- Play a real multi-human game on the live site (phones) and collect feedback; fix what breaks.
- Rules gaps flagged by the audit (docs/rules/p56.md): 5-6p: pre-placed beginner starting positions + 5-player inactive colour; Seafarers 5-6p: Cloth for Catan (two villages per hex), The Pirate Islands (fleet track / 6 fortresses), The Wonders of Catan (new wonders' costs/markers), C&K+Seafarers 5-6.
- Hardening leftovers: owner-token on the Redis room lock, expiry for guest/user records.

## Later
- Guild/Espionage responder modals (other side of those cards), live-finished C&K/Seafarers stats screens, hear-test the sounds.
- C&K+Seafarers: only New Shores + Through the Desert (rulebook only supports those); open question on +2 VP for token/wonder scenarios.
- colonist in-game screenshots from Ethan would help any further UI matching.

## Before public launch / payments (decided Dec 2026: friends-only for now, exact Catan expansion names kept)
- IP: 1-hr lawyer consult; decide on expansion names ("Seafarers", "Cities & Knights" are Catan trademarks; colonist uses them unlicensed), art originality check, "not affiliated with Catan" footer, no "Catan" in SEO/marketing.
- Security review of the whole site.
- Payments (Stripe one-time $5 unlock) + real accounts/entitlements.
