# Back end: setup guide (step by step)

## What it does
- The **appointment form** and **contact form** send to our own server (Netlify Functions), which re-checks every field, blocks spam, and **saves** the request.
- The patient sees "received" **only after the request is saved**, together with a reference number (for example `A-20261117-6BJQ`). If saving fails, the page says so and nothing is promised.
- Hospital staff open **`/admin.html`**, log in with a password, and see every request: call or WhatsApp the patient, mark it new / contacted / confirmed / cancelled / completed, add private notes, search, export to CSV, or delete.
- Optional alerts to **Telegram** and/or **email** when a new request arrives.
- Optional **automatic deletion** of old requests.

Data lives in Netlify's private storage (Netlify Blobs) for this site. No other account or database is needed.

## 1. Deploy (important)
Functions need their package installed, so a plain "drag the folder" upload will **not** work. Use one of:
- **GitHub + Netlify (recommended):** put this folder in a GitHub repository, then Netlify > Add new site > Import from Git. Netlify reads `netlify.toml` and installs everything. Every later `git push` redeploys.
- **Netlify CLI:** `npm install -g netlify-cli`, then `netlify deploy --prod` inside this folder.

## 2. Environment variables
Netlify > Site configuration > Environment variables. See `.env.example` for the full list.

| Name | Required | What it is |
|---|---|---|
| `ADMIN_PASSWORD` | yes | Staff dashboard password, at least 10 characters. Use a long phrase. |
| `SESSION_SECRET` | yes | 32+ random characters. Create one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `SITE_URL` | recommended | Final site address, for example `https://www.drhabtamuhospital.com` (used in alerts) |
| `RETENTION_DAYS` | decide | Delete requests older than this many days. Empty or 0 keeps everything. The hospital must decide (then update the Privacy Policy). |
| `NOTIFY_DETAIL` | optional | `minimal` (default: reference, department, date) or `full` (adds name, phone, reason). `minimal` is more private. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | optional | Telegram alerts (see 3) |
| `RESEND_API_KEY`, `NOTIFY_EMAIL_TO`, `NOTIFY_EMAIL_FROM` | optional | Email alerts (see 4) |

After changing variables, redeploy (Deploys > Trigger deploy).

Until `ADMIN_PASSWORD` and `SESSION_SECRET` are set, the dashboard refuses to open. This is deliberate.

## 3. Telegram alerts (free, popular in Ethiopia)
1. In Telegram, open **@BotFather**, send `/newbot`, follow the steps, copy the **bot token**.
2. Open your new bot and press **Start**. (For a group: add the bot to the group and send a message.)
3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and find `"chat":{"id": ...}`. That number is `TELEGRAM_CHAT_ID`.
4. Put both values in Netlify and redeploy.

## 4. Email alerts (Resend)
1. Create a free account at resend.com and make an **API key**.
2. Set `RESEND_API_KEY`, `NOTIFY_EMAIL_TO` (comma-separated), and leave `NOTIFY_EMAIL_FROM` as is for testing.
3. With the test sender (`onboarding@resend.dev`), Resend delivers only to the email address you registered with. To send to other addresses, verify the hospital's domain in Resend and set `NOTIFY_EMAIL_FROM` to an address on that domain.

## 5. Test after deploying (10 minutes)
1. Open `/appointment.html`, send a request. You should see a reference number.
2. Open `/admin.html`, log in, and find your request. Change its status and add a note.
3. Send a message from `/contact.html` and check it appears under Messages.
4. If you set Telegram or email, check the alert arrived. If an alert fails, the request is still saved (the dashboard card shows "Alerts: telegram failed").
5. Try a wrong dashboard password 5 times: the 6th attempt is blocked for 15 minutes.

## 6. Running it on your own computer
```
npm install
npm test          # 22 automated checks
npm run dev       # site + back end at http://localhost:8888
```
Locally the dashboard password is `dev-password-123` and data is kept in `.local-data/` (never uploaded).

## 7. Privacy and safety notes
- Phone numbers, names and reasons are personal health-related data. Keep `NOTIFY_DETAIL=minimal` unless the hospital decides otherwise, and keep the dashboard password private (change it when a staff member leaves).
- The server stores a salted hash of the visitor's connection address (for spam limits), never the raw address.
- Patients must tick a consent box; the time of consent is stored with the request.
- Before launch the hospital must fill in the two `[EDIT BEFORE DELIVERY]` lines in `privacy.html` (which alerts are on, and how long requests are kept) and have the policy reviewed.
- To delete one patient's data on request: dashboard > open the request > Delete.

## 8. Limits and next steps
- One shared staff password (no separate accounts yet). Separate logins per staff member would be the next upgrade.
- The dashboard lists up to the 500 newest requests.
- Appointment slots are requests, not a calendar; a booking calendar with real availability would be a later stage.
- SMS to patients is not included. It needs a paid SMS provider that works in Ethiopia.
