# F-008 Chat has no throttle and up to 180 messages x 300 chars ride along on every poll response
- type: perf
- priority: P3
- area: network
- status: todo
## What's wrong / what to improve
`hub.chat` accepts messages as fast as the 180 POSTs/min limit allows (200 messages in ~50 s were all accepted; one user can flood everybody's chat) and the room keeps the last 180 messages (each truncated to 300 chars). Every changed poll returns the whole `chat` array, so a spammed room sends up to ~54 KB per poll per client at 700 ms and bloats the Redis room JSON (read+written on every action).
## Steps to reproduce (reproduced once, API)
1. Join a lobby, POST 200 `{t:'chat'}` messages -> all stored (`chat.length === 180`, max text length 300). 2. The same loop used up the 180/min POST budget, so a following `leave` got rate-limited (429) - a spammer can also lock themselves out of game actions for a minute.
## Expected
Per-user chat throttle (e.g. 1 message/s, 10 per 10 s) and polls only send the last ~30 messages (or only new ones since `logIndex`).
## Suggested fix
`Hub.chat`: reject when the sender posted within 800 ms / >10 in 10 s (use `chat[].at`); `Hub.view`: `chat: r.chat.slice(-40)`.
## Evidence
Script: 200 chats -> `180 300 yyyyyyyyyy m178`.
