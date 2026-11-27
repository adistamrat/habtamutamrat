# Dr. Habtamu Hospital: launch checklist (final update)

## Done in this update
- Location is Hossana everywhere (titles, headings, footers, contact, map, search data).
- Phones: +251 912 243 888 (main, call and WhatsApp) and +251 965 571 046. Email: habtamutamrat@wcu.edu.et. All links are live.
- Header on every page is now a slightly darker blue-grey than the page body and stays pinned at the top.
- Dr. Habtamu's photo (dr.png) is used on Home, Doctors and About (optimized to WebP).
- Department images: original illustrations in `images/services/` (replace with real photos when you have them: keep the same file names or edit the img tags).
- Social share image `preview.jpg` created.
- Logo (your 19163.png) is in every header and footer, in the favicon / browser tab icon, the phone home-screen icon, the share image and Google's site data. Cleaned to a transparent background; files: `images/logo.webp`, `images/logo-512.png`, `favicon.ico`, `favicon-32.png`, `icon-192.png`, `apple-touch-icon.png`. To change it later, replace those files and keep the same names.
- Facts about Dr. Habtamu were checked against his own article in ESOT Magazine Vol. 9 (2020-21). Unsupported claims were removed: "15+ years", "20,000+ patients", "5,000+ surgeries", "99.2%", "98% satisfaction", the invented timeline, the invented fellowship, the insurance partner names, the sample patient review, and the EMA / Accreditation Board affiliations.

## The hospital must confirm before launch
1. "24/7 emergency" wording (banner, contact page, stats).
2. "Ministry of Health Licensed / FMOH Licensed Facility" badges: add the licence number or remove.
3. Equipment shown on Home (digital X-ray, ultrasound, operating theaters).
4. Dr. Habtamu's clinic hours (Mon-Fri 8:00-4:00) and languages (Amharic, English, Oromiffa).
5. Dr. Matiyas Seid: languages, availability, "Trauma Unit Lead" title. Dr. Yonatan Gebre: all details (no public source was found).
6. Street address and Google Maps pin (the map currently shows Hossana in general).
7. Which phone is the WhatsApp number (the first one is used now) and whether the second is a landline.
8. Insurance providers (none are listed until confirmed).
9. Photos of Dr. Matiyas, Dr. Yonatan, the building, and the departments.

## Still open
- The EN | አማ switch is hidden because there is no Amharic version yet.
- LinkedIn and ResearchGate links were supplied by the client; they could not be opened for checking.
- DO NOT link drhabtamuorthopedics.com: that domain now shows an online-gambling spam page.
- "Mantera" credit is still in the footers (keep or remove as agreed).

## Back end: see BACKEND-SETUP.md
- Forms save to our own server and show a reference number. Staff use `/admin.html` with **their own accounts** (owner, administrators, staff), a **calendar**, **availability** settings, an **activity log**, and optional **text messages** with a staff approval step.
- Tested in a real browser (Chromium, desktop and phone width) on a local copy: booking form slot picker, double-booking refusal, calendar, rescheduling, adding / disabling / re-enabling staff, staff-only limits, and the SMS approve step in practice (dry run) mode. 56 automated checks also pass (`npm test`).
- Fixed while testing: the Availability tab showed "[object HTMLDivElement]" instead of the doctors' hours (now fixed); the reschedule time list had the same fault (fixed); the old "morning / afternoon" box still showed next to the slot picker when the calendar was on (fixed); `npm test` ran only a quarter of the checks (now all).
- **Not yet tested on a live Netlify site** (it could not be deployed from here, and no real SMS provider was used). Do the 15-minute test in section 8 of BACKEND-SETUP.md right after the first deploy.

### Before launch, in order
1. Deploy through GitHub or the Netlify CLI (not drag-and-drop).
2. Set `ADMIN_PASSWORD` and `SESSION_SECRET` in Netlify. Log in as `owner`, create one account per staff member, give each their temporary password in person or by phone.
3. Choose `RETENTION_DAYS` and write the same number in `privacy.html`.
4. Decide on Telegram / email alerts (and `NOTIFY_DETAIL`).
5. Booking calendar: enter each doctor's **real** hours under Availability (check them with the clinic), then switch it on. Until then patients choose morning / afternoon.
6. Text messages: leave `SMS_MODE=off` until a paid provider is chosen. Then practise with `SMS_PROVIDER=log`, have a **native Amharic speaker check the Amharic wording**, and start with `SMS_MODE=queue` (staff approve each message). The privacy policy promises that staff approve messages before they are sent, so keep `queue` (or change that sentence if you ever use `auto`).
7. Fill in the remaining `[EDIT BEFORE DELIVERY]` lines in `privacy.html` (alerts, retention period, SMS provider name) and have the policy reviewed.
8. Delete test requests and disable test accounts.
