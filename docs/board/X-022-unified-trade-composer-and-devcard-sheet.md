# X-022 One trade composer (auto bank/port) + dev-card play UI on the top layer
- type: ux
- priority: P1
- area: game-ui (trade, hand strip)
- status: done

## A. Unified trade composer
Ethan: "I shouldn't have to click Ports/Bank to specifically trade with the bank."
- Removed the Players / "Bank & ports" toggle (`tab-bank` / `tab-players` testids gone). One composer: build give/get cards.
- Every give card shows its rate badge (4:1 / 3:1 / 2:1; C&K via `ckBankRatio`) always.
- When give/get exactly forms a valid bank trade (one give type, qty = rate x k, get = k cards of other types, bank stocked, I hold them, my turn, phase main) the primary button becomes `Trade with bank (N:1)` (`bank-send`, ` x k` suffix when k>1) and `Propose to players` (`trade-send`) becomes secondary. Not valid: only `Propose` + `Cancel`, no extra text.
- Decision: one confirm tap, not zero-tap auto-fire (avoids firing while the offer is still being built). Ask if Ethan wants instant.
- Engine: `bankTrade` accepts optional `gets` (map) for an atomic k-card batch (give = rate x k). Plain `{give,get}` unchanged (bots).
- Paired Players player 2 (`bankOnly`): no targets / propose, only the bank button (disabled + hint until valid).
- Shots: shots/X-022-unified-trade-*.png

## B. Dev-card play UI blocked by other layers
Inline Play/Cancel popover lived inside `.hand` (clipped by the strip) and the Year of Plenty / Monopoly picker was an absolute `.modal` under the HUD layers. Both now render through a portal to `document.body` as a fixed `.topsheet` (z-index 400, dim backdrop, tap outside closes; bottom sheet on phones, centred on desktop/landscape). Shots: shots/X-022-devcard-*.png
