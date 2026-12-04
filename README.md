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

## Voice chat (walkie-talkie)
When your friend is in the room, a round **📻 HOLD** button appears (bottom-right in the game, and in the lobby).
**Press and hold to talk, release to stop** – like a walkie-talkie. Both phones play a radio click and your friend
sees "📻 <name> is talking…". On a computer, hold the **V** key. **☰ → Mute friend** silences them.
The first press asks for microphone permission (allow it); after that, talking starts instantly.
Audio goes directly between the two phones (WebRTC), so it costs your server almost nothing.

Voice works on most networks with the built-in free STUN servers. Some mobile networks block direct
connections; if the button stays on "connecting…", add a TURN relay (e.g. Metered's free TURN plan) on Render:

| Variable | Example |
|---|---|
| `TURN_URL` | `turn:a.relay.metered.ca:443,turns:a.relay.metered.ca:443?transport=tcp` |
| `TURN_USER` / `TURN_PASS` | the username / credential your TURN provider gives you |

## Find opponent & Top players
- **⚔️ Find opponent** puts you in a queue; the server pairs waiting players (closest rating first),
  creates a private room on a random map and starts the match automatically.
- Every online match between two real players (30 s or longer) is **rated** (Elo, start ★1000).
  Games vs the computer are not rated. **🏆 Top players** shows the leaderboard and your rank.
- **Keep the leaderboard across restarts:** Render's free plan wipes local files on every restart/deploy.
  Create a free Redis database at upstash.com → open it → **REST API** section → copy the two values into
  Render → Environment: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Without them, ratings
  are stored in `data/players.json` (fine on your own server or a paid Render disk).

## Graphics performance
Buildings are pre-rendered once and only their moving parts are drawn each frame. The game also
watches its own frame rate and lowers the rendering resolution a little on slow phones automatically.

## Building upgrades
Tap one of your finished buildings → **⬆ Upgrade** (Level 1 → 2 → 3). The building keeps working while it upgrades.
| Building | Lv 2 / Lv 3 cost | Each level gives |
|---|---|---|
| HQ | $600 / $1200 | more income & power, +30% HP, bigger build area |
| Power Plant | $250 / $450 | +60% power |
| Oil Pump | $400 / $700 | +60% income |
| Barracks, Factory | $350–600 / $600–1000 | train 35% faster, +30% HP |
| Airfield | $700 / $1200 | build aircraft 35% faster, +30% HP |
| Turret | $350 / $600 | +25% damage, +0.5 range, +30% HP |
Upgraded buildings get armour plating and gold rank chevrons. Selling refunds half of everything spent.
Costs and bonuses live in `shared/defs.js` (`UPGRADE` and `DEFS.stats`).

## Maps
Pick a map in the lobby (either player can choose; both press Ready again after a change):
Jungle Valley · River Crossing · Desert Canyon · Frozen Pass · Archipelago · Random.
All maps are mirrored so both sides start equal. Map layouts live in `server/map.js`.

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
| Airfield | 900 | Helicopters, Bombers (needs Factory) |
| Turret | 450 | Defence (needs Barracks) |

If used ⚡ exceeds produced ⚡, construction, training and turrets run at half speed.
Riflemen beat infantry, Rocketeers beat vehicles, Jeeps hunt infantry, Tanks are all-rounders.

### Air units (Airfield)
| Unit | Cost | Role |
|---|---|---|
| Attack Helicopter | $800 | Fast, flies over jungle and water, fires rocket pods at everything |
| Bomber | $1200 | Flies bombing runs over the target, heavy bombs with area damage (best vs buildings), then circles back. Can't hit aircraft |

Anti-air: Rocketeers (strongest), Jeeps, Helicopters, Turrets and Riflemen (weak) can shoot aircraft. **Tanks can't.**
Jungle blocks vehicles and slows infantry. Balance values live in `shared/defs.js`.

## Files
- `server/server.js` — HTTP + WebSocket server, rooms, lobby, Telegram verification
- `server/game.js` — the simulation (pathfinding, combat, economy, fog of war)
- `server/ai.js` — computer opponent · `server/map.js` — fair mirrored map generator
- `web/` — the Mini App (all artwork is drawn in code) · `shared/defs.js` — game rules

`DEV_AUTOPILOT=1 DEV_TICK=10` (testing only) lets the computer play both sides at high speed.
