# Auto-trader-dashboard
code for dashboard
CyllinialFx webhook with news gate (v2.11)
One small Vercel function that sits between TradingView and Ghost. It logs every alert, drops entries that should not trade, and forwards the rest to Ghost.
What it blocks
News: no ENTRY from 15 minutes before to 15 minutes after any high-impact release (CPI, jobs, Fed, GDP, PCE and so on), using the calendar in `api/_calendar.js`. It is logged as `dropped` with reason `news_buffer` and the event name.
Sessions and week open: entries outside the trading windows, and early-week entries, are dropped. The exact windows are written at the top of `api/webhook.js` (read the version notes there).
Exits always pass. An open position can always close.
Files (keep exactly this layout)
```
package.json
api/webhook.js
api/_calendar.js      <- the leading underscore is on purpose, it is not a public route
```
Setup
Put the three files in a new GitHub repo (or a new folder you deploy with the Vercel CLI).
In Vercel, create a new project from it. Framework preset: Other. No build command needed.
Add a free Upstash Redis database (Vercel dashboard, Storage, Upstash Redis). The webhook needs two environment variables with these exact names:
`KV_REST_API_URL`
`KV_REST_API_TOKEN`
If the integration names them differently, add these two by hand with the same values.
Add your Ghost webhook URLs, one per ticker, as environment variables:
`GHOST_WEBHOOK_MES15`
`GHOST_WEBHOOK_MNQ4`
`GHOST_WEBHOOK_SIL4`
Paste each ticker's own Ghost URL. Leave them unset at first. With no Ghost URL, the webhook still logs every alert and just does not forward it (status `forward_skipped`), so you can test safely. Do not set `GHOST_WEBHOOK_MGC4` or `GHOST_WEBHOOK_MCL4` (those tickers are retired).
Redeploy after adding environment variables (Vercel only applies them to new deployments).
In each TradingView alert, set the webhook URL to:
`https://YOUR-PROJECT.vercel.app/api/webhook?hammer=mes15`
`https://YOUR-PROJECT.vercel.app/api/webhook?hammer=mnq4`
`https://YOUR-PROJECT.vercel.app/api/webhook?hammer=sil4`
Keep the alert message body exactly as the strategy writes it.
Check it works: open your Upstash database, Data Browser, and look at the list named `events`. Every alert shows up there with a status (`accepted`, `dropped`, `blocked`, `forwarded`, `forward_skipped`, `forward_failed`) and a reason when dropped.
When the logs look right, add the three Ghost URLs and redeploy to go live.
Keep in mind
The web address has no password. Anyone who has it can post to it. Keep it private.
The news calendar runs out. The release table in `api/_calendar.js` now covers through 2027-03-31 (Jan–Mar 2027 added Dec 12 2026). After that the gate has nothing to block and does NOT warn you. Add April–June 2027 before the end of March 2027.
Contract rollover: the alerts use continuous symbols (MES1!, MNQ1!, SIL1!). Ask Ghost how it handles the quarterly roll (MES/MNQ expire Dec 18, 2026).
