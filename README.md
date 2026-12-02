# Namma Bengaluru Live

```
client/   Browser UI and radio player.
  vendor/   Prebuilt React/Leaflet route map assets, included in Git.
server/   Node 18+ server with MySQL account storage (mysql2).
  server.js    routes, RSS parsing, weather, TTL cache, static hosting
  chat.js      signed-in city assistant, live dashboard context, optional Groq replies
  radio.js     radio directory lookup and cache
  sources.js   feeds and stations. Edit this to add or remove sources.
```

## Setup (first time only)
1. Install Node.js 18+ and MySQL 8 (the MySQL Installer for Windows, or XAMPP).
2. In this folder run: `npm ci`
3. In MySQL (as root) create the database and a user for the app:
```sql
CREATE DATABASE namma CHARACTER SET utf8mb4;
CREATE USER 'namma'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
GRANT ALL PRIVILEGES ON namma.* TO 'namma'@'localhost';
```
4. Copy `.env.example` to `.env` and put the same password in MYSQL_PASSWORD.
5. Create accounts: `npm run user -- add alice` (also: `passwd`, `remove`, `list`).

Weather uses WeatherAPI.com. Create an API key at [WeatherAPI.com](https://www.weatherapi.com/), then set `WEATHER_API_KEY` in your local `.env` or in your hosting service's environment. Keep the key server-side; do not commit it or put it in browser code.

## Route map (React)
The Traffic tab shows suggested routes on an embedded map (OpenStreetMap tiles, drawn with React + react-leaflet) instead of sending people to Google Maps. Click a route card or a line on the map to switch between routes. Each card still has an "Open in Google Maps for navigation" link.

The prebuilt widget is already checked into `client/vendor/`. This checkout does not include its source project, so **no map build is required** for deployment. Keep `client/vendor/` in the deployed app. The legacy `npm run build:map` command only checks that the assets are present.

## Bengaluru radio
The Radio tab plays local Bengaluru FM stations directly inside the website’s audio player without sending listeners to external sites. The server looks up streams from Radio Browser and proxies HTTP, HTTPS, playlist (`.pls`/`.m3u`) and HLS (`.m3u8`) streams through `/api/radio/stream` so stations play in-page even on HTTPS deployments. If a stream fails, the player automatically tries available alternates. You can also set a verified stream URL as `stream` in `server/sources.js` to prefer it over directory results.

## Bengaluru assistant
The floating **Ask Bengaluru** assistant can find route estimates, summarize current news, list upcoming events and answer weather/traffic questions from this dashboard's sources. It works as a basic local data helper without an AI key or when Groq cannot answer.

To enable AI-written replies, get an API key from the [Groq console](https://console.groq.com/keys), set the following in your private `.env` file (or in the hosting service environment), and restart the server:
```env
GROQ_API_KEY=your-key-here
GROQ_MODEL=llama-3.3-70b-versatile
```
`GROQ_MODEL` is optional; the example is the default. Remove the old `GEMINI_*` settings if upgrading. The key stays on the server. When enabled, the app sends the question, recent chat turns, and relevant dashboard context to Groq’s Chat Completions API. The assistant is limited to 12 requests per signed-in account per minute.

Route answers are estimates, not live congestion data. Event listings are curated; registration opens on the organizer's site.

## Run
    npm start        # http://localhost:3000, sign in with an account from step 5

## API
| Endpoint | Returns | Cache |
|---|---|---|
| GET /api/news | merged, de-duplicated headlines | 5 min |
| GET /api/traffic | traffic advisory headlines | 3 min |
| GET /api/events | curated upcoming Bengaluru events | maintained in `server/sources.js` |
| GET /api/weather | temp, humidity, wind, AQI (WeatherAPI.com) | 10 min |
| GET /api/radio | Bengaluru FM stations with in-website stream URLs (Radio Browser) | up to 1 h |
| GET /api/radio/stream?src= | server-side audio stream proxy for in-website radio playback | none |
| GET /api/places?q= | place suggestions inside Bengaluru (OpenStreetMap) | 24 h |
| GET /api/route?from=&to= | up to 3 routes, ranked, with closure and advisory warnings and map coordinates (OSRM) | none |
| POST /api/chat | Bengaluru assistant; route/news/events/weather context, optional Groq response | per user rate limited |
| GET /api/health | unauthenticated liveness check | none |

If a cached upstream fails and a previous result is available, the server can return the previous result flagged `stale: true`.

## Public deployment
Deploy the repository as a **Node web service**, not a static site. The app needs a reachable MySQL database at startup. Do not commit `.env` or upload secrets.

| Setting | Value |
|---|---|
| Root directory | Repository root (contains `package.json`) |
| Build / install command | `npm ci` (no map build) |
| Start command | `npm start` |
| Health check path | `/api/health` |
| Web port / bind address | Use the host-provided `PORT` and leave `HOST` unset (`0.0.0.0`) |
| HTTPS sessions | Set `COOKIE_SECURE=1` for the public HTTPS URL |

- **[Railway](https://docs.railway.com/databases/mysql):** Add a MySQL service to the same project. In the app service, reference the database service’s private `MYSQL_URL` (for example, `${{MySQL.MYSQL_URL}}` when the service is named `MySQL`). Alternatively, reference its `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD` and `MYSQLDATABASE` variables. Only the app needs a public domain.
- **[Render](https://render.com/docs/web-services):** Create a Web Service, not a Static Site. Provision a separate MySQL instance reachable from Render; Render PostgreSQL is not compatible. Set `MYSQL_URL` or the individual `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD` and `MYSQL_DATABASE` settings. Use `MYSQL_SSL=1` if your database requires TLS.

`MYSQL_URL` (or `DATABASE_URL` if `MYSQL_URL` is unset) takes precedence over individual settings and must be a `mysql://` URL. Set `GROQ_API_KEY` and `WEATHER_API_KEY` in the app service environment to enable those integrations. The app creates its tables on startup; the database must already exist and the account must have permission to create and update tables. If `/api/health` never becomes available, check the startup logs and confirm the database host isn't `localhost` unless MySQL runs on the same machine. Once deployed, sign up at the public URL; local accounts do not transfer automatically.

Run `npm test` for offline regression tests.

Known closures that affect route suggestions are listed in `server/sources.js` (`KNOWN_CLOSURES`). Update them as roads reopen.

## Accounts and security
- People can sign up on the login page and change their password on the Account tab.
- The profile page (`/account.html`) supports a profile photo and a saved color theme. The app adds the required user columns to an existing database automatically on startup.
- To control who can sign up, set `ALLOW_SIGNUP=0` in `.env` (accounts then come only from `npm run user`) or set `SIGNUP_CODE` to require an invite code.
- A forgotten password cannot be reset from the website (there is no email). Run `npm run user -- passwd <name>` on the server.
- Passwords are stored as salted scrypt hashes; sessions last 7 days and are stored hashed .
- After 5 wrong tries for one username (or 20 from one computer) logins are blocked for 10 minutes.
- Over plain http on a LAN, traffic is not encrypted. Do not reuse an important password.
- Keep MySQL itself local: do not expose port 3306 to the network. Other computers only need to reach the website.
