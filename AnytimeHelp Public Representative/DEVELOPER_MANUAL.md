# AnytimeHelp Public Representative App: Developer Manual

This manual explains what the Public Representative app is, what it contains, and how it works end to end (app, backend and admin panel). Read it before changing anything in this folder or in the `/api/rep` backend routes.

---

## 1. What this app is

The **Public Representative app** is a separate mobile app for elected representatives, such as a ward **Parshad** (councillor). It lets them:

- see every complaint raised by residents in their ward, live,
- spot what needs attention: overdue complaints, and complaints that affect many residents,
- **escalate** a complaint to an outside authority (for example "MCG Roads"),
- post **updates** and **announcements** (Notice / Event) to residents who follow them,
- see how many followers have **seen** each announcement.

It uses the **same backend and database** as the main AnytimeHelp app (`../backend`). It is **controlled fully from the Super Admin panel** (`../admin-web`).

### Who can sign in

- There is **no sign-up** in this app.
- A representative is an **Official** (`backend/models/Official.js`), created by the Super Admin in *admin panel > Officials*.
- The Super Admin turns on **"Allow login to the Public Representative app"** for that official (the `app_access` field).
- The representative signs in with the official's **mobile number + OTP**, the same flow as the main app.
- Turning `app_access` off, or hiding the official, **signs them out on their next request**. Every API call re-checks access.

---

## 2. Repository layout

```
Anytime Help/
  app/                                  main AnytimeHelp app (residents, members, staff)
  AnytimeHelp Public Representative/    this app
  admin-web/                            Super Admin / admin panel (React + Vite)
  backend/                              Node + Express + MongoDB API (shared)
```

This app's own files:

```
AnytimeHelp Public Representative/
  app.json            Expo config (name, package id com.anytimehelp.representative, permissions)
  eas.json            EAS build profiles; OTA channels rep-development / rep-preview / rep-production
  package.json        Same Expo SDK (58) and library versions as the main app
  assets/images/      icon.png (app icon, 1024), adaptive-icon.png (Android icon foreground), logo.png (splash, login, Home), favicon.png
  src/
    app/                          screens (expo-router: a file is a route)
      _layout.tsx                 root stack, alert provider, sign-out watcher
      index.tsx                   start: go to Home if signed in, else Login
      login.tsx                   mobile number -> OTP
      (tabs)/_layout.tsx          tabs (Home, Complaints, My channel, Profile) inside a BlurTargetView + GlassTabBar
      (tabs)/index.tsx            Home dashboard
      (tabs)/complaints.tsx       complaint list with filters and search
      (tabs)/channel.tsx          the official's posts
      (tabs)/profile.tsx          profile, change/remove own photo, Log out
      complaint/[id].tsx          one complaint: details, replies, escalate
      compose.tsx                 write an update or an announcement (modal)
    components/
      PhotoViewer.tsx             full-screen photo / cover viewer: grows out of the tapped spot, drag or back to close
      PictureSheet.tsx            usePictureEditor(): change/remove profile photo or cover (sheet + upload), CoverEditButton, cover colours
      AppAlert.tsx                in-app toast + confirm dialog (never the system Alert)
      GlassTabBar.tsx             frosted-glass floating tab bar, same as the main app's (Liquid Glass on iOS 26+,
                                  blur on older iOS and Android 12+, sliding pill, slide a finger to switch tabs)
      ComplaintCard.tsx           complaint card used on Home and Complaints
      EscalateSheet.tsx           bottom sheet: pick a department + note, then escalate
      Avatar.tsx                  round photo or initials
    lib/
      api.ts                      axios client for /api/rep, token header, 401 -> sign out, friendlyError()
      session.ts                  token + profile in SecureStore (keys repToken / repProfile)
      types.ts                    TypeScript shapes of the API responses
      format.ts                   category icons/colours, dates, number formats, status labels
      badge.ts                    overdue count for the Complaints tab badge
      theme.ts                    colours, radius, shadow, TAB_BAR_SPACE
```

---

## 3. Screens

### 3.1 Login (`src/app/login.tsx`)
- Step 1: 10-digit mobile number, then **Get OTP** (`POST /api/rep/auth/send-otp`).
- Step 2: 6-digit OTP, then **Verify & Login** (`POST /api/rep/auth/verify-otp`), Resend OTP (with countdown), Change number.
- A number that is not an official with app access gets: *"This number is not registered for the Public Representative app. Please contact the admin."*
- The token and profile are saved in SecureStore; the app opens Home.

### 3.2 Home (`src/app/(tabs)/index.tsx`)
Built from the design screen recording. Top to bottom:

| Part | What it shows | Source |
|---|---|---|
| Header | Logo pill "AnytimeHelp / Public Representatives", camera button (opens a photo update), bell (opens Overdue complaints; red dot when there are overdue complaints) | - |
| Profile card | Photo, name, verified tick, "Parshad, Ward 21 · Area names"; Followers / Residents / Open issues; **Post update** and **Announce** buttons | `dashboard.profile`, `dashboard.stats` |
| Ward today (teal card) | Open, Overdue, Escalated, Resolved this week, with "Live · time of last refresh". Each number opens the Complaints tab with that filter. | `dashboard.stats` |
| Needs your attention | Top 5 open complaints by the attention rule (see section 5), with **Escalate** or "Escalated by you to ..." | `dashboard.attention` |
| Open complaints by type | Bar per category (top 8). Tapping opens Complaints filtered by that category. | `dashboard.by_type` |
| Your recent announcements | Last 3 Notice/Event posts with "Seen by X of Y" | `dashboard.announcements` |

Pull down to refresh. Home also refreshes every time it comes into focus.

### 3.3 Complaints (`src/app/(tabs)/complaints.tsx`)
- Filter chips: **Open, Overdue, Escalated, Resolved, All**.
- Search by title, place or complaint ID (searches 350 ms after you stop typing).
- Optional category filter (when opened from "Open complaints by type").
- Loads 20 at a time, more on scroll. Open lists are sorted oldest first (longest waiting); Resolved is sorted newest first.
- The tab badge shows the overdue count.

### 3.4 Complaint details (`src/app/complaint/[id].tsx`)
- Title, category, status, days open / overdue, residents affected, "Escalated in society" if residents or members escalated it.
- Location, raised and resolved time, description, voice note, photo (tap for full screen).
- Escalation box if the representative already escalated it (department, time, note, "Escalate again").
- **Updates on this complaint**: the replies from staff, admin and residents (read only; photo, video and voice open).
- **Escalate to a department** button for open, not yet escalated complaints.

> Representatives **do not reply to complaints or change their status**. That stays with the society staff and admin. They watch and escalate.

### 3.5 Compose (`src/app/compose.tsx`)
- Type: **Update** (channel post), **Notice** or **Event** (announcements).
- Text up to 3000 characters, an optional photo (gallery or camera).
- Posting sends a push notification to the official's followers. The notification only says who posted, never the text.

### 3.6 My channel (`src/app/(tabs)/channel.tsx`)
- Every post by this official: tag (UPDATE / NOTICE / EVENT), time, text, photo, video/voice (posted from the admin panel or the main app), **Seen by X of Y**, likes.
- Delete a post (with confirmation). **New** opens Compose.

### 3.7 Profile (`src/app/(tabs)/profile.tsx`)
- Name, bio, designation, ward, areas, followers. Read only: the Super Admin manages these.
- **Background (cover) picture** behind the header: **Edit cover** on Home or Profile (Take photo / Gallery / Remove). Without one, a teal gradient is shown. A dark fade on top keeps the white text readable on any picture.
- **Tap to view**: tapping the profile photo or the background opens it full screen with a grow-from-the-spot animation (components/PhotoViewer); drag up/down or back closes it, **Edit** in its header opens change / remove. With no picture set, the tap opens change directly.
- **Profile photo**: the official can change it themselves (also by tapping the photo on Home) (tap the photo: Take photo / Choose from gallery, cropped square) or remove it (only a photo set on the official profile, not the fallback from their resident account). Residents see the new photo on the official's page in the main app. The Super Admin can still change it from the admin panel.
- **Log out** (with confirmation).

---

## 4. Backend

### 4.1 Files

| File | What it does |
|---|---|
| `backend/routes/rep.js` | All `/api/rep` routes (login, dashboard, complaints, escalate, posts, Super Admin settings) |
| `backend/middleware/repAuth.js` | Checks the rep token and that the official still has access; sets `req.official` |
| `backend/middleware/areaContext.js` | Rep tokens are recognised here and run **without an area scope** (`req.isRep = true`) |
| `backend/utils/otpSms.js` | Sends the OTP SMS (Fast2SMS, same DLT template as the main app) |
| `backend/server.js` | Mounts `app.use('/api/rep', require('./routes/rep'))` |

### 4.2 Tokens

- Rep token payload: `{ rep: { official: "<officialId>" } }`, signed with `JWT_SECRET`, **no expiry** (like other app logins).
- The normal `auth` middleware expects `{ user: ... }`, so a **rep token cannot call normal APIs**, and a normal token cannot call rep APIs.
- The app sends the token in the `x-auth-token` header.

### 4.3 Areas (important)

The backend is multi-area: most models use the `areaScope` plugin, which filters every query by the request's area. A representative may cover **several areas** (`Official.areas`) or **all areas** (`all_areas: true`). So:

- rep requests run **unscoped**, and
- every query in `rep.js` adds `areaFilter(official)` by hand: `{ area: { $in: official.areas } }`, or nothing when `all_areas` is on.

**When you add a rep route, always add `areaFilter()`.** Otherwise the representative would see every area.

### 4.4 API reference

All routes are under `/api/rep`. "Rep" means it needs a rep token.

| Method | Path | Auth | Body / query | Returns |
|---|---|---|---|---|
| POST | `/auth/send-otp` | none | `{ phone_number }` | `{ msg, cooldown }` (403 if the number has no access) |
| POST | `/auth/verify-otp` | none | `{ phone_number, otp }` | `{ token, official }` |
| GET | `/auth/cooldown` | none | `?phone_number=` | `{ cooldown }` |
| GET | `/me` | Rep | - | profile |
| PUT | `/me/cover` | Rep | multipart `image` | new profile; background picture saved to S3 `official_covers/` (only shown in this app) |
| DELETE | `/me/cover` | Rep | - | new profile (`cover_photo` empty: the teal default is shown) |
| PUT | `/me/photo` | Rep | multipart `image` (cropped square, max 15 MB) | new profile; saved to S3 `official_photos/`, the old one is deleted if it was uploaded here |
| DELETE | `/me/photo` | Rep | - | new profile (photo cleared; `has_own_photo` false) |
| GET | `/dashboard` | Rep | - | `{ profile, stats, overdue_days, attention[], by_type[], announcements[], updated_at }` |
| GET | `/complaints` | Rep | `?filter=open\|overdue\|escalated\|resolved\|all&category=&search=&page=&limit=` (limit max 50) | `{ items[], total, page, has_more, overdue_days }` |
| GET | `/complaints/:id` | Rep | - | complaint with `description, photo, voice_note, replies[]` (404 if outside their areas) |
| POST | `/complaints/:id/escalate` | Rep | `{ department, note? }` | updated complaint item |
| GET | `/departments` | Rep | - | `{ departments[] }` |
| GET | `/posts` | Rep | `?before=<ISO date>` (20 per page) | `{ posts[], has_more }` |
| POST | `/posts` | Rep | multipart or JSON: `text`, `kind` (update/notice/event), `image` (file, optional, max 15 MB) | the post |
| DELETE | `/posts/:id` | Rep | - | `{ ok: true }` (only their own posts) |
| GET | `/admin/settings` | Super Admin (normal admin token) | - | `{ overdue_days, departments[] }` |
| PUT | `/admin/settings` | Super Admin | `{ overdue_days, departments[] }` | saved settings |

Error responses always carry a user-friendly `msg`. A 401 response also carries `code` (`NO_TOKEN`, `BAD_TOKEN`, `ACCESS_OFF`); the app then signs out and shows `msg`.

### 4.5 Database changes

| Model | New fields | Meaning |
|---|---|---|
| `Official` | `app_access` (Boolean, default false), `app_last_login_at` (Date) | Login allowed / last sign-in time |
| `Official` | `cover_photo` (String, default empty) | Background picture behind the header in this app, set by the official |
| `Complaint` | `rep_escalation { official, official_name, department, note, at }` | Escalation by a representative to an outside department. **Separate** from the existing `is_escalated` (escalation inside the society). |
| `Complaint` | indexes `{ area, status, created_at }`, `{ 'rep_escalation.official' }` | Fast dashboard counts |
| `OfficialPost` | `kind` (`update`/`notice`/`event`, default `update`), `seen_by` [User] | Post type and who has seen it |
| `AppSetting` | key `rep_app`: `{ overdue_days, departments[] }` | Settings edited by the Super Admin |

All new fields have defaults, so **no migration is needed**. Old posts count as `update`.

---

## 5. Business rules

| Rule | How it works | Where |
|---|---|---|
| **Open** | status `PENDING` or `IN_PROGRESS` | `OPEN` in `rep.js` |
| **Resolved** | status `DONE` (or legacy `RESOLVED`) | `CLOSED` in `rep.js` |
| **Overdue** | open, and created at least `overdue_days` ago. Default **7 days**, set by the Super Admin. | `getSettings()` |
| **Residents affected** | `1 + complaint.upvotes.length`. When another resident raises the same complaint, the main app adds them to `upvotes`. | `toListItem()` |
| **Escalated** (Ward today) | open, and either escalated in the society (`is_escalated`) or by the representative (`rep_escalation.at`) | `/dashboard`, `/complaints?filter=escalated` |
| **Resolved this week** | resolved since **Monday 00:00 IST** (`resolved_at`) | `startOfWeekIST()` |
| **Needs your attention** | open complaints ranked by `days_open + 2 × (affected − 1)`: each extra affected resident counts like 2 more days. Top 5 (from the 300 oldest open). | `/dashboard` |
| **Seen by X of Y** | X = followers who opened the official's page in the main app after the post was made (`seen_by`); Y = the official's current followers count | `routes/officials.js` GET posts marks seen; `rep.js` counts |
| **Who gets notified** | Followers of the official, for every update and announcement | `POST /posts` |
| **Escalation departments** | Only names from the Super Admin's list are accepted | `POST /complaints/:id/escalate` |

| **Area cards** (Complaints tab) | Whole ward + one card per **block / phase** inside the official's areas (from `Area.phases[].blocks`; e.g. "Block C", or "SL-2 · Block C" when there are several phases). A complaint's place = its area + phase (complaint, else resident) + the resident's registered block. Blocks with 0 open show "All clear". All-areas officials only get places with open complaints. Tab counts follow the focused card. Key: `areaId\|phase\|block`. | `GET /complaints/summary`, `placeQuery()` |
| **Message resident** | Saved as a complaint reply with `role: 'Official'`, no `user`, `author_name` = "Name · Designation". The resident gets a push; phone numbers are never shown. | `POST /complaints/:id/message` |
| **Polls** ("Ask residents") | `OfficialPost.kind = 'poll'`, 2-4 answers in `poll.options`; residents vote in the main app (one vote each, can change it) via `POST /api/officials/posts/:id/vote`. Who voted is never sent to the rep app. | `rep.js`, `officials.js` |
| **Pinned post** | One per official (`Official.pinned_post`); shown on top of the resident's page and the rep's channel. Deleting the post removes the pin. | `PUT /posts/:id/pin`, `DELETE /posts/pin` |
| **Office team** | Up to 10 people (`Official.office_team`) added by the representative. They sign in with their own number; token carries `rep.staff`. `assistant` can post, message and escalate; `office` can only view. Removing someone signs them out at once. Photos, team and office hours are owner-only. | `repAuth.js` (`canAct`, `ownerOnly`) |

The default departments are MCG Roads, MCG Water Supply, MCG Sanitation, MCG Horticulture, DHBVN (Electricity) and GMDA. The Super Admin can change them.

---

## 6. Super Admin controls (admin-web)

Page: **admin panel > Officials** (`admin-web/src/pages/Officials.tsx`), Super Admin view only.

- **Add / Edit Official**: the "Allow login to the Public Representative app" checkbox. The official's mobile number is the login number.
- **Card**: a "Rep app on / off" pill (hover to see the last sign-in time) and an **App on / App off** button. Turning access off asks for confirmation and signs the representative out at once.
- **Corporation / Body** and **RWAs linked** fields in Add / Edit Official: shown on the rep's Profile tab ("Ward 21 · MCG", "SLERWA + 3 more").
- **Rep App Settings** button (page header): "Overdue after (days)" and "Escalation departments" (one per line).
- Hiding an official (Visible in app off) also blocks the representative app.

---

## 7. Running and building

### 7.1 Run locally
```bash
cd "AnytimeHelp Public Representative"
npm install
npx expo start            # then open in a development build or Expo Go
```
By default the app talks to the live API (`https://api.anytimehelp.co.in/api`). To use another backend, set `EXPO_PUBLIC_API_URL`, for example `EXPO_PUBLIC_API_URL=http://192.168.1.10:5000/api npx expo start`.

Checks:
```bash
npm run typecheck                              # TypeScript
npx expo export --platform android             # full bundle check
```

### 7.2 First-time EAS setup (once)
This app needs its **own EAS project**. Do not reuse the main app's project id.
```bash
cd "AnytimeHelp Public Representative"
eas init                 # creates the project and writes extra.eas.projectId into app.json
eas update:configure     # adds updates.url to app.json
```

### 7.3 Builds and OTA
- Package / bundle id: `com.anytimehelp.representative`.
- `runtimeVersion` policy is `appVersion`, so an OTA reaches only builds with the same `version` in `app.json`.
- OTA channels are **separate from the main app**: `rep-development`, `rep-preview`, `rep-production`.
- **Always run `eas build` / `eas update` from inside this folder.** Running them from `app/` would update the wrong app.
```bash
eas build --profile preview --platform android                         # test APK
eas update --channel rep-production --message "what changed"           # OTA
```

### 7.4 Demo login for store review
Play Store and App Store reviewers cannot receive our SMS, so one number signs in with a fixed OTP (both are in `backend/utils/repDemo.js`; no SMS is sent). It opens "Demo Representative" (`Official.is_demo`), whose only area, "Demo Ward (App Review)", holds sample residents and complaints. The data is created on the first demo login. The demo official is hidden from residents, and its number and area cannot be changed from the admin panel.

To switch it off, turn off app access for "Demo Representative" in admin panel > Officials. Do not delete it: the next demo login would create it again.

### 7.5 Deploy order
1. Backend first (new routes and fields).
2. admin-web (App access switch and Rep App Settings).
3. Then this app.

---

## 8. Conventions (same as the main app)

- **Never use the system `Alert`**. Use `useAppAlert()` (`toast`, `confirm`) from `src/components/AppAlert.tsx`.
- **No technical messages to users.** Show `friendlyError(err)` from `src/lib/api.ts`; log details on the server only.
- **No emojis** in the UI, posts or notifications. Use Ionicons / MaterialCommunityIcons.
- **Do not put the post text in push notifications.** Only say who posted.
- Every new rep query must use `areaFilter(official)` (section 4.3).
- Keep `package.json` versions in step with the main app's Expo SDK.
- `expo-blur` and `expo-glass-effect` are native modules: adding or upgrading them needs a new build, not an OTA.

---

## 9. Testing

The backend was tested end to end against a throwaway local MongoDB database (24 checks: login refusals and success, dashboard numbers, attention order, filters, search, other-area complaints hidden, escalation, posts, rep token refused on normal APIs, access-off sign-out). To repeat it, write a small script that mounts `areaContext` + `routes/rep` on an Express app against a local test database. Never run tests against the live database.

Manual test checklist for the app:
1. Super Admin: add an official with your number, turn on app access.
2. Sign in with OTP; Home loads with your ward's numbers.
3. Tap each "Ward today" number: the Complaints tab opens with that filter.
4. Escalate a complaint: it shows "Escalated by you to ..." and the Escalated count goes up.
5. Post a Notice: it appears under "Your recent announcements"; a follower gets a push; after the follower opens your page in the main app, "Seen by" goes up.
6. Super Admin turns app access off: the next refresh signs you out with a message.

---

## 10. Not built yet (next steps)

- **Push notifications to the representative** (for example a new overdue complaint). The bell icon currently opens the Overdue list.
- **Videos and voice notes in posts** from this app (the backend `POST /api/officials/:id/posts` already supports them; this app posts text + photo only).
- **Language setting** on the Profile tab (shown in the design, left out until Hindi support exists).
- **"Preview as resident"** (the eye button in the My channel design) was left out; Share is there.
- **"Me too" button** in the main app, so more residents can mark themselves affected without raising a duplicate complaint (it would add to `upvotes`).
- **Announcements to every resident in the ward**, not only followers. That needs the main app to show announcements to non-followers.
- **Hindi language** support (the main app uses i18next).
