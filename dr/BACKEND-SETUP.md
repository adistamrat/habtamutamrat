# Back end: setup guide (step by step)

## What it does
- The **appointment form** and **contact form** send to our own server (Netlify Functions), which re-checks every field, blocks spam, and **saves** the request.
- The patient sees "received" **only after the request is saved**, with a reference number (for example `A-20261117-6BJQ`). If saving fails, the page says so and nothing is promised.
- **Booking calendar (optional, off until you enter the real schedule):** patients pick a real free time slot instead of "morning / afternoon". Two patients can never get the same place.
- Hospital staff open **`/admin.html`** and sign in with **their own account**. The dashboard has these tabs:
  - **Requests:** call, WhatsApp or email the patient, set the status (new / contacted / confirmed / cancelled / completed), add private notes, search, export CSV, move an appointment to another time. Administrators can also delete.
  - **Calendar:** one day at a time, per doctor, with who is booked.
  - **Availability:** doctors' weekly hours, appointment length, holidays, and the switch that turns the booking calendar on (administrators edit, staff can only look).
  - **Team** (administrators): add people, disable or enable them, reset a password, change a role.
  - **Activity** (administrators): who did what and when.
  - **My account:** change your own password.
- Optional **text messages (SMS)** to patients who agreed, prepared from fixed templates (English or Amharic) and approved by a staff member before they are sent.
- Optional alerts to **Telegram** and/or **email** when a new request arrives.
- Automatic deletion of old requests (you choose the number of days).

Data lives in Netlify's private storage (Netlify Blobs) for this site. No other account or database is needed.

## 1. Deploy (important)
Functions need their package installed, so a plain "drag the folder" upload will **not** work. Use one of:
- **GitHub + Netlify (recommended):** put this folder in a GitHub repository, then Netlify > Add new site > Import from Git. Netlify reads `netlify.toml` and installs everything. Every later `git push` redeploys.
- **Netlify CLI:** `npm install -g netlify-cli`, then `netlify deploy --prod` inside this folder.

## 2. Environment variables
Netlify > Site configuration > Environment variables. See `.env.example` for the full list with comments.

| Name | Required | What it is |
|---|---|---|
| `ADMIN_PASSWORD` | yes | Password of the built-in **owner** login (username `owner`), at least 10 characters. A recovery login: use it once to create real accounts, then keep it private. |
| `SESSION_SECRET` | yes | 32+ random characters. Create one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `SITE_URL` | recommended | Final site address, for example `https://www.drhabtamuhospital.com` (used in alerts) |
| `RETENTION_DAYS` | decide | Delete requests older than this many days. Empty or 0 keeps everything. The hospital must decide, then put the same number in `privacy.html`. |
| `HOSPITAL_PHONE` | optional | Phone number printed in text messages. Default `+251 912 243 888`. |
| `NOTIFY_DETAIL` | optional | `minimal` (default: reference, department, date) or `full` (adds name, phone, reason). `minimal` is more private. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | optional | Telegram alerts (see 3) |
| `RESEND_API_KEY`, `NOTIFY_EMAIL_TO`, `NOTIFY_EMAIL_FROM` | optional | Email alerts (see 4) |
| `SMS_MODE`, `SMS_PROVIDER`, `SMS_DAILY_LIMIT`, `SMS_HTTP_*`, `SMS_SENDER` | optional | Text messages (see 5). Everything is off by default. |

After changing variables, redeploy (Deploys > Trigger deploy).

Until `ADMIN_PASSWORD` and `SESSION_SECRET` are set, the dashboard refuses to open. This is deliberate.

## 3. Staff accounts
1. Open `/admin.html` and log in as **owner** with `ADMIN_PASSWORD`.
2. **Team > Add a person:** username (lower case, 3 to 30 characters), full name, and a role:
   - **Staff:** requests, calendar and messages. Can look at Availability but not change it. Cannot delete requests.
   - **Administrator:** everything, including Team, Activity, schedule and deleting requests.
3. The page shows a **temporary password once**. Give it to the person in person or by phone (not in a group chat). At the first login they must choose their own password (at least 10 characters).
4. When someone leaves: **Team > Disable**. They are signed out immediately and cannot log in. Enable brings them back; **Reset password** gives a new temporary one and signs them out everywhere.
5. You cannot disable yourself or change your own role. The owner account is managed only through `ADMIN_PASSWORD` in Netlify.
6. Five wrong logins from one connection, or ten for one username, block further tries for 15 minutes.
7. Every login, status change, reschedule, SMS, schedule change and account change is written to the **Activity** tab (kept 400 days). It records who, what and which reference number, not patient details.

## 4. Booking calendar
The calendar is **off** until you switch it on, and it ships with **no working hours**, so nothing invented is shown to patients.
1. **Availability tab:** for each doctor, tick the departments they serve and enter real weekly hours (use the second range for the afternoon after a break). Choose the appointment length, how many days ahead patients can book, the notice needed for today, and add holidays under "Days the clinic is closed".
2. Check the hours against the clinic's own calendar, then tick **Switch the booking calendar on** and press **Save schedule**. The dashboard refuses to switch it on if no doctor has hours.
3. From then on `/appointment.html` shows free time slots (standard 12-hour clock, not Ethiopian time) for the chosen department, doctor and date. A taken slot disappears for the next patient, and the server refuses a double booking even if two patients press at once.
4. A booking is still a **request** until staff set it to **confirmed**. To move it, open the request > **Reschedule**, choose doctor, date and a free time.
5. Switching the calendar off again returns patients to "morning / afternoon". Existing bookings stay.
6. Past days' slot records are cleaned up automatically.

## 5. Text messages (SMS): off until you choose a provider
- A patient receives texts **only if** they ticked the SMS box on the appointment form. The text is built from fixed templates (request received, confirmed, moved, cancelled, reminder) and contains the reference, date, time and doctor, never the reason for the visit.
- **`SMS_MODE`:** `off` (default); `queue` (the system prepares a draft and a staff member reads it and presses **Approve and send**; recommended); `auto` (sent at once without approval).
- **`SMS_PROVIDER`:** `none` (default); `log` (dry run: marks the message "dry run" and sends nothing, good for practice); `http` (a real provider; set `SMS_HTTP_URL`, `SMS_HTTP_HEADERS`, `SMS_HTTP_BODY` as the provider's documentation says, see `.env.example`).
- In `queue` mode the staff open the request, read the draft under **Messages to the patient**, may edit the wording, and press **Approve and send**. Sent messages are locked. Staff can also copy any message and send it by WhatsApp themselves; for a patient who did not tick the SMS box the system never sends, so phone them first.
- A reminder draft for **confirmed** appointments is prepared every morning at 08:00 (Ethiopian time) for the next day.
- A daily cap (`SMS_DAILY_LIMIT`, default 200) stops runaway sending.
- **Amharic wording must be checked by a native speaker** before real use. Amharic text uses more message parts than English, which costs more; the dashboard shows the part count.
- Needs a paid provider that works in Ethiopia (ask the hospital's mobile operator or a local SMS gateway). Practise first with `SMS_PROVIDER=log`.

## 6. Telegram alerts (free, popular in Ethiopia)
1. In Telegram, open **@BotFather**, send `/newbot`, follow the steps, copy the **bot token**.
2. Open your new bot and press **Start**. (For a group: add the bot to the group and send a message.)
3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and find `"chat":{"id": ...}`. That number is `TELEGRAM_CHAT_ID`.
4. Put both values in Netlify and redeploy.

## 7. Email alerts (Resend)
1. Create a free account at resend.com and make an **API key**.
2. Set `RESEND_API_KEY`, `NOTIFY_EMAIL_TO` (comma-separated), and leave `NOTIFY_EMAIL_FROM` as is for testing.
3. With the test sender (`onboarding@resend.dev`), Resend delivers only to the email address you registered with. To send to other addresses, verify the hospital's domain in Resend and set `NOTIFY_EMAIL_FROM` to an address on that domain.

## 8. Test after deploying (15 minutes)
1. Log in to `/admin.html` as **owner**. Create a staff account for yourself, log out, and log in with it (you must choose a new password).
2. **Availability:** enter one doctor's real hours, switch the calendar on, save.
3. Open `/appointment.html` in a private window. Pick a department, a date and a time slot, tick the SMS box, send. You should see a reference number.
4. In the dashboard find the request, set it to **confirmed**, and check the calendar shows the patient in that slot. Try **Reschedule**.
5. If `SMS_MODE=queue`: a draft appears under **Messages to the patient**. With `SMS_PROVIDER=log`, **Approve and send** marks it "dry run".
6. **Team:** disable your test account and check it is signed out and cannot log in; enable it again.
7. Send a message from `/contact.html` and check it appears under Messages.
8. If you set Telegram or email, check the alert arrived. If an alert fails the request is still saved (the card shows "Alerts: telegram failed").
9. Try a wrong password 5 times: the next attempt is blocked for 15 minutes.
10. When finished, delete the test requests and disable the test account.

## 9. Running it on your own computer
```
npm install
npm test          # 56 automated checks
npm run dev       # site + back end at http://localhost:8888
```
Locally the owner login is `owner` / `dev-password-123` and data is kept in `.local-data/` (never uploaded). To practise SMS locally: `SMS_MODE=queue SMS_PROVIDER=log npm run dev`.

## 10. Privacy and safety notes
- Phone numbers, names and reasons are personal health-related data. Keep `NOTIFY_DETAIL=minimal` unless the hospital decides otherwise. Give each person their own account and disable it when they leave; rotate `ADMIN_PASSWORD` if it was ever shared.
- The server stores a salted hash of the visitor's connection address (for spam limits), never the raw address.
- Patients must tick a consent box; the time of consent is stored with the request. SMS consent is a separate, optional box and is stored with the patient's language choice.
- Before launch the hospital must fill in the `[EDIT BEFORE DELIVERY]` lines in `privacy.html` (which alerts are on, the retention period, and the SMS provider's name) and have the policy reviewed.
- To delete one patient's data on request: dashboard (administrator) > open the request > Delete. This also removes the stored text messages. The Activity log keeps only the reference number, never the patient's name.

## 11. Limits and next steps
- The dashboard lists up to the 500 newest requests.
- The activity log shows the last 200 actions.
- Accounts can be disabled but not deleted (so the activity log stays understandable).
- Not yet tested on a live Netlify site: do the checklist in section 8 right after the first deploy.
