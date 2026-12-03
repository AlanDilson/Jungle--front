# Jungle Front — online 1v1 RTS for Telegram

Build a base, gather oil, train an army and destroy your friend's HQ.
Real-time, online, playable with touch inside Telegram (or any browser).

- **No dependencies**: Node 18+ only (`npm start`). No database.
- **Authoritative server**: the game runs on the server (10 ticks/s), clients only send orders,
  and each player only receives what their units can see (fog of war can't be cheated).
- **Rooms**: every invite link is a private room for two players. Players who lose connection
  have 60 seconds to come back into the same match.
- **Computer opponent** (easy / hard) for solo play or while waiting for a friend.

## Run it on your computer

    npm start            # → http://localhost:8080

Open it in two browser windows with the same `?room=TEST` to play against yourself.

## Put it on the internet (Telegram needs HTTPS)

Any Node or Docker host with WebSocket support works. Easiest options:

- **Render.com** → New → Web Service → connect a GitHub repo with these files (or "Deploy from Docker")
  → Start command `npm start`. You get `https://your-app.onrender.com`.
  (Free instances fall asleep after ~15 minutes without visitors and take ~30 s to wake.)
- **Railway.app / Fly.io** → deploy the folder; both detect the Dockerfile.
- **Your own VPS** → `docker build -t jungle-front . && docker run -d -p 8080:8080 jungle-front`,
  then put it behind HTTPS (e.g. Caddy: `caddy reverse-proxy --from yourdomain.com --to :8080`).

Only one server instance should run (rooms live in memory).

## Make it a Telegram Mini App

1. In Telegram open **@BotFather** → `/newbot` → choose a name and a username → copy the **token**.
2. `/newapp` → pick your bot → title "Jungle Front", short description, a 640×360 picture →
   **Web App URL** = your HTTPS address → **short name** e.g. `play`.
3. On your host set these environment variables and restart:

   | Variable | Example | Why |
   |---|---|---|
   | `BOT_TOKEN` | `123456:ABC…` | verifies players really come from Telegram (uses their Telegram name) |
   | `BOT_USERNAME` | `JungleFrontBot` | builds the invite links |
   | `APP_NAME` | `play` | the short name from step 2 |

4. Open `https://t.me/<BOT_USERNAME>/play`, tap **Invite friend**, send the link to your friend.
   When you're both in the room, both press **Ready**.

Optional: `/setmenubutton` in @BotFather to put a "Play" button in the bot chat.

## Controls
- **Tap** a unit to select it · **double-tap** a unit to select every unit of that type on screen
- **Long-press, then drag** to box-select · **👥 Army** selects everything
- **Tap the ground** to move · **tap an enemy** to attack · **⚔ Attack-move** makes units fight on the way
- **Drag** to scroll · **pinch** to zoom · tap/drag the **minimap**
- Build: tap a building in the bottom bar, tap the map to place it, then ✓
- Tap your Barracks/Factory to train units; tap any own building to sell it

## Rules
| Building | Cost | Notes |
|---|---|---|
| HQ | – | +5 $/s, +6 ⚡. Lose it and you lose. |
| Power Plant | 300 | +10 ⚡ |
| Barracks | 400 | Riflemen, Rocketeers (needs Power Plant) |
| Oil Pump | 500 | +8 $/s, only on black oil fields |
| Factory | 700 | Jeeps, Tanks (needs Barracks) |
| Turret | 450 | Defence (needs Barracks) |

If used ⚡ exceeds produced ⚡, construction, training and turrets run at half speed.
Riflemen beat infantry, Rocketeers beat vehicles, Jeeps hunt infantry, Tanks are all-rounders.
Jungle blocks vehicles and slows infantry. Balance values live in `shared/defs.js`.

## Files
- `server/server.js` — HTTP + WebSocket server, rooms, lobby, Telegram verification
- `server/game.js` — the simulation (pathfinding, combat, economy, fog of war)
- `server/ai.js` — computer opponent · `server/map.js` — fair mirrored map generator
- `web/` — the Mini App (all artwork is drawn in code) · `shared/defs.js` — game rules

`DEV_AUTOPILOT=1 DEV_TICK=10` (testing only) lets the computer play both sides at high speed.
