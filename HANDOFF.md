# Handoff: maintenance pass, 2026-12-25 (branch swarm/2026-12-25)

Not merged and not deployed. Review the branch, then merge and ship it yourself.

## What changed

- **Dependencies:** everything on latest: Express 5, Vite 8, Vitest 5, TypeScript 7, React 19.3, Motion 15. Docker images on `node:26-slim` (current LTS). `npm audit`: 0 vulnerabilities, no overrides. `npm outdated`: empty.
- **Security:**
  - Explicit CSP and `nosniff`, `Referrer-Policy` and `Permissions-Policy` headers. `x-powered-by` is off.
  - Socket events go through a per-connection token bucket (burst 20, refills at 4/s). It is keyed per socket, not per IP, so one venue behind a shared NAT cannot lock itself out.
  - A socket that sends 10 wrong room codes is dropped.
  - Names are stripped of control, zero-width and bidi characters. Duplicate specials are rejected, and inherited properties are never dispatched as actions.
  - The number of open rooms is capped at 2000, and `maxHttpBufferSize` is 10 kB.
  - Each fix has a test in `tests/server.test.ts` or `tests/rooms.test.ts`.
- **Bugs:**
  - Lobby seats restored from `rooms.json` after a restart now expire like a fresh disconnect. Before, nobody could start those lobbies.
  - A room closes when the last player leaves.
  - A reconnect can no longer rename itself onto a name already taken at the table.
  - The host crown passes to a player who is still connected.
  - New: when a player drops out for good mid-game, the host sees "End game" and can take the table back to the lobby. Before, the table was stuck until the 6-hour sweep.
- **Performance:**
  - Hashed assets are cached for a year as `immutable`.
  - Broadcasts go through Socket.IO's room index instead of scanning every socket.
  - The Knock sound-join code is lazy-loaded.
  - The OG card went from a 513 kB PNG to a 113 kB JPG, and the extra Archivo width-axis font file is no longer loaded.
- **UI:**
  - On phones, the results page "The quests" and "Every vote" no longer run off the right edge. The grid column took the vote table's 28rem min-width.
  - "Not attempted" now aligns left.
  - "Tap anywhere to continue" stays on one line.
  - Seat labels for screen readers now say who has voted or played a card.
- **Features:**
  - The tab title shows "● Your move" when the table waits on you.
  - The host can end a game that a player dropped out of.
- **Word content:** not applicable. Avalon has no word, prompt or card-text lists, only the fixed role texts.
- **Unfinished work:** no TODOs, unchecked boxes or earlier handoff notes were found.

## What failed and the fix

| What failed | Fix |
| --- | --- |
| The earlier run was cut off before pushing. Four commits were local only, and two edits were uncommitted. | Reviewed them: build and tests passed. Committed the edits and pushed the branch. |
| The results history overflowed on a 390px screen, and `overflow-hidden` on `main` hid it, so the scroll-width check missed it. | Added `min-w-0` on the grid children. Check screenshots by eye, not only by `scrollWidth`. |
| A player who quit mid-game left the table stuck forever, because "Back to lobby" needed the game to be over. | `backToLobby` allows it while a seat is disconnected. Regression test in `tests/rooms.test.ts`. |

## Left for the owner

- Review and merge `swarm/2026-12-25`, then deploy it the usual way. Nothing was deployed.
- Optional: add the trap "a grid item holding a `min-w-[...]` table widens the whole column; give the item `min-w-0`" to `FRC/GUIDELINES.md`. This pass was limited to the Avalon folder.

## Next-session prompt

> Avalon (`~/Projects/FRC/Avalon`). Read HANDOFF.md. Check that branch `swarm/2026-12-25` has been merged. If it has, run `npm outdated`, `npm audit`, `npm test` and `npm run build`. Then play a full 5-player game on a phone and a desktop with the frc-multiplayer-playthrough skill. Include one player quitting mid-game, so the host's "End game" path gets tested. Fix what breaks, with a test per fix.
