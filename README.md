# Meal Plan

A month-ahead meal planner for two, with a reserve pool for the evenings nobody
wants to cook and a weekly shopping list that only buys what the plan actually
needs.

## Running it

Double-click `index.html`. That's it — no install, no build, no internet.

Run it as a local site instead if you want **recipe import by URL** (see below),
or if your browser blocks local files from saving data (rare, but Firefox is
stricter than Chrome and Edge):

```
node serve.js
```

then open <http://localhost:5173>.

## The four tabs

**Month** — the plan. Click any day to set a meal. Each day is one of three
things, and the difference matters for shopping:

| Kind | Meaning | Adds to shopping list |
|---|---|---|
| Cooking it | you're cooking that recipe | yes, scaled to servings |
| Leftovers | eating a previous cook again | **nothing** |
| Eating out | skipping | **nothing** |

*Fill empty days* auto-plans the whole month: no recipe twice within six days,
big cooks kept to Fri–Sun, a reserve meal every Wednesday, and a leftovers day
planned automatically after any recipe tagged `batch` that makes more than your
household eats. Days you already planned are never overwritten.

On a phone the month becomes a scrollable day list — a seven-column grid is
unreadable at that width.

**Shopping** — pick a week, get one list. Ingredients are merged across every
meal in that week (three recipes wanting tinned tomatoes become one line),
scaled by the servings you planned, and sorted into supermarket-aisle order so
you walk the shop once. Check items off as you go; the ticks are saved per week.
*Print* gives you a clean paper list, *Copy* puts it on the clipboard.

**Recipes** — your library. Each ingredient carries a quantity, a unit and an
aisle; the aisle decides where it lands on the shopping list. Tick **Reserve
meal** to put a recipe in the drag-out pool on the Month tab.

**Settings** — household size (the default servings for a newly planned day).

There is deliberately **no price or budget tracking**. Keeping per-ingredient
prices current is a chore that never pays off, imported recipes never carry
them, and a stale estimate is worse than none. Automating it would mean
per-supermarket scrapers that break constantly, so the feature is gone rather
than half-working.

## Adding recipes from a photo

**Recipes → From a photo** opens your camera on a phone, or the file picker on a
laptop. The photo then sits next to the typing box while you transcribe the
ingredients off it — no more holding a cookbook open with one hand. Rotate and
zoom for a sideways or small-print page; on a phone the photo stays pinned to
the top of the screen while you type.

There is **no text recognition** — you type the lines, the app parses them the
moment you do, and a running summary under the box shows exactly what it
understood. If a line reads wrong, you see it there rather than in the shop on
Saturday. (Your phone can usually copy text out of a photo by itself — iOS Live
Text, Google Lens — and that text pastes straight in.)

The photo is never saved. It exists to be read while typing, and a few pictures
would fill the browser's storage quota that the whole plan lives in.

## Adding recipes from the web

**Recipes → From the web** gives you two routes:

**Paste the ingredient list.** Always works, no server needed. Copy the
ingredients off any page and paste them in. The parser handles the formats
recipe sites actually use: `200 g spaghetti`, `2 cloves garlic, minced`,
`1 1/2 cups flour`, `1½ kg potatoes`, `0,5 kg beef mince`, `4 EL Olivenöl`. It
converts kg→g and l→ml so quantities merge on the shopping list, strips prep
words so "3 large eggs" and "6 eggs" land on one line, and guesses an aisle per
ingredient (tinned and dried things go to Dry Goods even when they're made of
vegetables).

**German and English both work** — units (`EL`, `TL`, `Dose`, `Bund`, `Zehen`,
`Prise`) and ingredient names alike, including compounds: Rotwein lands in
Drinks, TK-Erbsen in Frozen, Paprikapulver in Dry Goods but Paprika in Produce.

**Paste a URL.** Only works while `node serve.js` is running — a page opened
from disk isn't allowed to fetch other websites, so the server does it. It reads
the recipe's structured data, which most large recipe sites publish.

Expect this route to fail sometimes. Many big recipe sites block automated
fetching and return 403, intermittently — the same URL can work and then not.
When that happens you get told to paste instead. That isn't a bug to fix; it's
the site's choice.

**Either way the import opens the recipe editor rather than saving.** Quantities,
units and aisles are all guesses made off someone else's page, and a wrong guess
costs you at the till. Check them, then save.

## How it stops you overshopping

- Leftovers and eat-out days buy nothing at all — the single biggest saving.
  Scale one recipe up, mark the next day as leftovers, and you've halved a cook.
- Quantities are summed across recipes, so you buy one 600 g bag of pasta rather
  than three separate 200 g ones.
- Warnings when a week has no reserve meal, too many big cooks, or fresh produce
  planned for days it won't survive to.

## Sharing it between two people

### Best: live sync through Supabase (works on phones)

Sign in on both phones with the same account and share one plan code — see
[SETUP.md](SETUP.md). Changes merge automatically within seconds, it works
offline and catches up later, and it installs as a home-screen app. Free
Supabase tier; ~15 minutes of one-time setup. Until you fill in
[`js/config.js`](js/config.js) the Live sync card just explains how to turn it
on, and the options below still work.

### Automatic: shared file sync (Chrome/Edge on desktop)

**Settings → Shared file sync → Link a shared plan file.** Point it at one file
inside your shared OneDrive folder — you both link the *same* file. From then on
this browser writes your changes to it about a second after you make them, and
picks up the other person's every few seconds and whenever you focus the tab.
OneDrive does the moving; the app only ever touches that one local file.

It merges rather than overwrites, so you can both plan at once. If the browser
forgets the permission after a restart, Settings shows **Reconnect** rather than
going quietly dead.

Firefox and phones don't have the API this needs, so there the card explains
that and you use the manual route below.

### Manual: Export / Import (works everywhere)

1. Whoever edited hits **Export** — it saves `meal-plan-YYYY-MM-DD.json`.
2. Put that file in your shared OneDrive folder.
3. The other person hits **Import**.

Import **merges** by default and shows you what will change before you commit —
*"1 recipe added, 2 days planned, 2 items ticked off"*. **Replace** is still
there behind a second confirmation for when you know one copy is the good one.

### How the merge decides

Every recipe, planned day and settings change carries the time it was last
edited, and the newer edit wins on anything you both touched. Deletions leave a
tombstone, so a recipe you deleted stays deleted instead of being resurrected by
the other person's older copy — but re-editing something after it was deleted
brings it back, because that edit is the newer intent.

The merge is order-independent and idempotent: it does not matter who imports
whose file, and importing the same file twice changes nothing the second time.

Two known limits, both deliberate:

- **Un-ticking a shopping item doesn't travel.** Ticks merge as a union, so
  anything either of you has picked up reads as done. Re-ticking is cheap;
  arriving home without something because a tick got lost is not.
- **Tombstones expire after 180 days.** A copy left untouched longer than that
  can reintroduce recipes deleted in the meantime.

## Files

| File | What it is |
|---|---|
| `index.html` | page shell and script order |
| `styles.css` | all styling, light + dark, phone + desktop |
| `js/store.js` | state, persistence, and the adapter seam a backend slots into |
| `js/util.js` | dates, units, formatting, DOM helper |
| `js/logic.js` | shopping-list aggregation, week stats, auto-fill — no DOM |
| `js/merge.js` | merging two copies of the plan — pure, no DOM |
| `js/filesync.js` | optional automatic sync through a file in a shared folder |
| `js/cloudsync.js` | optional live sync through Supabase (auth + REST, no library) |
| `js/config.js` | your Supabase URL + anon key (empty = local-only) |
| `supabase/schema.sql` | database tables, security rules, functions — run once |
| `manifest.webmanifest`, `sw.js`, `icons/` | the installable phone-app (PWA) parts |
| `tools/make-icons.js` | regenerates the PNG icons |
| `SETUP.md` | one-time setup for live sync and phone install |
| `js/import.js` | ingredient-line parsing, unit conversion, aisle guessing (EN + DE) |
| `js/seed.js` | the starter recipes |
| `js/ui-*.js` | one file per view, plus the modal |
| `serve.js` | local server + the recipe-fetch endpoint |

## Architecture note

The app is local-first: every change is saved to the browser immediately, and
sync happens on top of that. Both sync backends — the shared file and Supabase —
are thin: they read the other side's copy of the whole-plan document, hand it to
`js/merge.js`, and write the merged result back. The merge is last-write-wins per
entity with tombstones for deletions, and it is order-independent and idempotent,
which is what lets polling-based sync converge without a server-side merge.

`js/cloudsync.js` talks to Supabase's REST endpoints (GoTrue for auth, PostgREST
for data) with plain `fetch` — no client library, so the no-build, no-dependency
shape is intact and the app still runs offline from a plain file.
