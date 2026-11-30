# Pip's World

Pip lives in a small village. The agent server is his schedule and his memory. The world is a window onto that.

## Run

From this folder:

```bash
npm install
npm run dev
```

That starts the agent on port 3001 and the village on port 5173. Open `http://localhost:5173`. With `OWNER_PASSWORD` empty, local dev does not ask for a password.

To run the production build on this computer:

```bash
npm run build
OWNER_PASSWORD='choose-a-long-password' npm start
```

Open `http://localhost:3001` and log in. One tick is one wake. With the defaults, Pip wakes at :00 and :30 between 07:00 and 23:00 in `OWNER_TIMEZONE`.

Copy `.env.example` to `.env` for the full list. Secrets stay in `.env` and are never committed.

## Deploy

Railway’s Railpack builds this repo with no custom builder. The root `package.json` has `engines.node`, `npm run build`, and `npm start`. The server listens on `0.0.0.0` and `PORT`. Leave the service builder on Railpack. A `Dockerfile` is in the repo if you later switch the builder yourself. Do not set one for the normal deploy.

1. Push this repository to GitHub. Do not commit `.env`.
2. In Railway, create a project and deploy from that GitHub repo. Railpack installs dependencies, runs `npm run build`, then `npm start`. The health check is `GET /health`.
3. Add a volume and set its mount path to `/data`.
4. Set the service variables. `PORT` is provided by Railway. Set at least:

   - `DATA_DIR=/data`
   - `OWNER_PASSWORD` to a password of 8 characters or more. This is the only login.
   - `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL`
   - `SEARCH_API=tavily` and `SEARCH_API_KEY` if Pip should be able to look things up
   - `WORLD_URL` to the public `https://` address Railway gives the service, so a digest notification opens the right page
   - `NTFY_SERVER` and `NTFY_TOPIC` if you want the daily digest pushed to your phone
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` so the installed app can receive alerts
   - `SEASON_MODE=real` and `SEASON_HEMISPHERE=south` (or `north`)
   - `MONTHLY_BUDGET` for the purchase ledger, and `DAILY_SPEND_CAP` for the API spend cap

   Leave the cap and timing variables empty unless you want to override a default. The full list, with secrets marked, is in `.env.example`.
5. Deploy. Railway builds the image, starts `npm start`, and waits until `/health` returns ok.
6. Open the service URL. The village stays behind the password. After login, the same site approves mailbox requests, pauses Pip, and chats with him. `/admin` shows today's API cost and tool usage.
7. To keep the Pip you already have, copy `data/pips.sqlite`, `memory/`, and `published/` onto the volume before the first boot. An empty volume starts a new database. The files inside `/data` survive redeploys. The container disk does not.

A shutdown (a new deploy, or stopping the service) lets the current tick finish, then closes the database.

## Reset

`npm run reset -- --dry-run` prints what would be archived and wiped. It does not change anything.

`npm run reset` archives the database, memory, and creations under `archive/<timestamp>/` (or `DATA_DIR/archive/<timestamp>/` when data lives outside this folder), then wipes what Pip has experienced and made. The shipped village, starter blueprints, code, owner password, push subscriptions, and anything already published online stay. The command prints the plan, asks you to type `RESET`, and refuses unless Pip is paused. It also refuses while the agent process has this database open. Use the Start again section on `/admin` for that. Archives are never deleted.

`npm run restore -- <archive>` puts an archive back. It asks you to type `RESTORE`, and Pip stays paused. Published files are left where they are. The archive summary lists anything that was published online so you can decide what to do with it.

After a reset the next wake is tick 1, day 1. The command does not write a diary entry or tell him what to like.

## Pause

The village has one switch: **Emergency pause**. It sets the PAUSED flag. The loop checks that flag at the start of every tick. While it is set, Pip does not call the model. The button label changes to PAUSED. Press it again to clear the flag and let the next tick run.

Pausing does not stop the process. To stop everything, stop the Railway service, or press Ctrl+C where `npm start` or `npm run dev` is running. The process finishes the tick it is in, then closes the database.

Pip cannot pay for anything. A priced request that you approve is marked **Owner to purchase**. You buy it yourself, then press **I bought this**. He hears that on his next tick. He never sees card numbers or account details, so do not put them in a note.

## If something goes wrong

Pause Pip first, from the village. That stops new model calls on the next tick.

Open `/admin`. It shows today's estimated API spend, the daily cap, and how many times each tool ran. An alert is sent once in a day when spend passes 80% of `DAILY_SPEND_CAP`. At the cap, further model calls are refused until the next village day. Each tool also has a per-tick and per-day rate limit (`TOOL_CALLS_PER_TICK`, `TOOL_CALLS_PER_DAY`). Requests are capped by `DAILY_REQUEST_CAP`.

If the server goes quiet, the quiet alert fires after 3 hours without a tick. `GET /health` returns ok while the process is up, and includes the time of the last tick.

The database, memory files, and published pages live under `DATA_DIR` (or `data/`, `memory/`, and `published/` when that is empty). Copy that folder aside before you delete anything. A bad deploy does not remove a Railway volume.

If a purchase is stuck on **Owner to purchase**, the money is already counted as approved. Mark it bought after you pay, or leave it. Pip is told only after you mark it done. Denied and expired requests do not spend the budget.

## Install

The world is a home-screen app. Log in once in the browser. The login cookie lasts 30 days and stays with the installed app.

On iPhone, open the site in Safari, tap Share, then Add to Home Screen. Alerts need that installed app, then Alerts, then Turn on notifications.

On Android, open the site in Chrome and use Install app, or Add to Home screen from the browser menu. Then open Alerts and turn notifications on.
