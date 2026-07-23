# Setup: live sync + phone app

The app works with zero setup — open `index.html` and everything runs locally.
This guide turns on the two things that need a bit of one-time work:

1. **Live sync** across both your phones through Supabase (free).
2. **Installing it as an app** with a home-screen icon (PWA).

You only do this once.

---

## Part 1 — Supabase (live sync)

### 1. Create the project
On supabase.com, create a project (Free tier, Europe region). While making it:
- **Enable Data API**: on.
- **Enable automatic RLS**: on (safety net — locks tables by default).
- Set a strong database password and save it in your password manager. You will
  never need it for this app, but Supabase does.

### 2. Run the schema
Dashboard → **SQL Editor** → **New query** → paste the entire contents of
[`supabase/schema.sql`](supabase/schema.sql) → **Run**. It creates two tables,
the security rules, and two helper functions. You can re-run it safely.

### 3. Turn off email confirmation (recommended for just the two of you)
Dashboard → **Authentication** → **Sign In / Providers** (or **Providers →
Email**) → turn **Confirm email** OFF. This lets you both create an account and
sign in immediately without clicking a confirmation link. It is fine for a
private two-person app. (Leave it on if you prefer; you will each get one
confirmation email to click.)

### 4. Put your keys in the app
Dashboard → **Settings → API** (or read the ref from the address bar):
- **Project URL**: `https://<your-ref>.supabase.co`
- **anon / public** key (starts `sb_publishable_` or `eyJ`). **Not** the secret
  one.

Open [`js/config.js`](js/config.js) and paste them in:

```js
window.MEALPLAN_CONFIG = {
  supabaseUrl: 'https://your-ref.supabase.co',
  supabaseAnonKey: 'sb_publishable_...'
};
```

The anon key is meant to be public — it is safe to keep in this file. It can
only do what the security rules allow. Never paste the **secret / service_role**
key here.

### 5. Link up
Open the app → **Settings → Live sync**:
1. You: **Create account**, then **Create shared plan**. Copy the **plan code**.
2. Send the code to your partner.
3. Them: sign in on their phone, paste the code, **Join plan**.

From now on both devices merge automatically — plan on one, it shows on the
other within a few seconds. It keeps working offline and catches up when you are
back online.

---

## Part 2 — Install on your phones (PWA)

A service worker and web manifest are already included. The one requirement is
that the app is served over **https from a URL** — a service worker will not run
from a file on disk. Pick any free static host:

### Easiest: Netlify drop
1. Go to app.netlify.com → **Add new site → Deploy manually**.
2. Drag the whole project folder in.
3. You get an `https://…netlify.app` URL. Open it on both phones.

### Or GitHub Pages
Push this folder to a GitHub repo → repo **Settings → Pages** → deploy from the
`main` branch, root. Your URL is `https://<user>.github.io/<repo>/`. The app uses
relative paths, so the subfolder is fine.

### Then, on each phone
- **iPhone (Safari):** Share → **Add to Home Screen**.
- **Android (Chrome):** menu → **Install app** / **Add to Home screen**.

You get a real app icon that opens full-screen, works offline, and stays signed
in.

> When you host it, add your site's URL to Supabase → **Authentication → URL
> Configuration → Site URL / Redirect URLs**. With email confirmation off you can
> skip this; turn it on and you will need it for the confirmation links to work.

---

## Updating the app later
If you change the app's files, bump `CACHE` in [`sw.js`](sw.js) (e.g.
`mealplan-v1` → `mealplan-v2`) so the phones fetch the new version instead of the
cached old one.

## If something goes wrong
- **"must be signed in"** — you are signed out; sign in again.
- **"no plan with that code"** — the code is mistyped, or that plan was created
  under a different Supabase project.
- **Live sync card says "add your Supabase project URL"** — `js/config.js` is
  still empty, or the URL does not start with `https://`.
- **Nothing syncs but no error** — check you both joined the *same* code, and
  that step 2's SQL ran without errors.
