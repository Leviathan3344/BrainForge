# Brainforge 🔥
```
**Forge a memory that lasts.** A clean, offline flashcard app with spaced repetition and four ways to study. Plain HTML, CSS and JavaScript — no build step, no account, no internet required.
```
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
![No dependencies](https://img.shields.io/badge/dependencies-0-success.svg)
```
Brainforge is free and open source. Fork it, remix it, ship it.
```
![Brainforge screenshot](docs/preview.png)
```
## Features
```
- **Four study modes** — Learn, Flashcards, Quiz and Match, launched from one clean study panel.
- **Learn mode** — type the answer instead of flipping. Case, punctuation, accents, leading articles and small typos are tolerated, parenthetical extras are ignored, and alternative definitions are accepted.
- **Flashcards mode** — the classic flip-and-grade review.
- **Quiz mode** — ten multiple-choice questions with instant feedback and a final score.
- **Match mode** — race the clock to pair terms with answers, with a best time saved per deck.
- **Spaced repetition** — a simplified SM-2 schedule brings cards back right before you would forget them.
- **Starred cards** — star important cards and filter the deck to just those.
- **Read aloud** — hear prompts with your browser's voice, manually or automatically.
- **Command palette** — press `Ctrl+K` to search every deck and card, or jump straight into a mode.
- **Undo** — misclicked a grade? Undo the last one with the button or `Ctrl+Z`.
- **Daily limits and a daily goal** — cap new cards and reviews per day, then watch the goal ring fill on the progress dashboard.
- **Tags** — tag cards, filter the deck, and study just one topic.
- **Progress dashboard** — streak, accuracy, cards learned and mastered, a 12-week review heatmap, a 7-day due forecast and per-deck mastery.
- **Premade deck** — *Latin and Greek Roots* ships with 27 roots, ready to study.
- **Unlimited decks and cards** — create, rename, delete; add cards one at a time or paste a whole list with **Bulk add**.
- **Search** — filter cards inside the active deck, or search everything from the palette.
- **Forge theme** — charcoal, molten orange and ember glows, with a light theme toggle (◐).
- **Installable** — add Brainforge to your home screen or desktop and it works offline.
- **Backup** — export all decks to JSON and import them on any browser or computer. Scheduling, tags, stars and streaks are restored, and decks with matching names merge instead of duplicating.
- **Keyboard-first** — flip, type, grade, star, read aloud and exit without touching the mouse.
```
## Use it as a website (GitHub Pages)
```
This repo is a static website — `index.html` is the entry point, so it can be hosted for free on GitHub Pages.
```
1. Push or upload this project to a GitHub repository (the default branch should be `main`).
2. In the repo, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. The included workflow (`.github/workflows/pages.yml`) deploys the site on every push. You can also run it from the **Actions** tab.
5. Your site will be live at `https://<your-username>.github.io/<repo-name>/`.
```
The included `.nojekyll` file and `404.html` make sure the site serves as-is (no Jekyll build) and routes unknown paths back to the app.
```
## Cloud accounts (online)

Brainforge uses **Supabase** (free tier) for real accounts and cross-device sync. You do **one-time** setup, then anyone can sign up and use it.

1. Create a free project at [supabase.com](https://supabase.com) (takes ~1 minute).
2. In your project go to **Project Settings -> API** and copy the **Project URL** and the **anon public** key.
3. Open `cloud-config.js` and paste them in:

```js
window.BRAINFORGE_CLOUD = {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
  supabaseAnonKey: 'YOUR_ANON_PUBLIC_KEY',
};
```

4. In Supabase **SQL Editor**, run this to create the storage table (per-user, private):

```sql
create table if not exists public.brainforge_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.brainforge_state enable row level security;

drop policy if exists "Users can read their own state" on public.brainforge_state;
drop policy if exists "Users can insert their own state" on public.brainforge_state;
drop policy if exists "Users can update their own state" on public.brainforge_state;

create policy "Users can read their own state"
  on public.brainforge_state for select
  using (auth.uid() = user_id);

create policy "Users can insert their own state"
  on public.brainforge_state for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own state"
  on public.brainforge_state for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on public.brainforge_state to authenticated;
```

5. In Supabase **Authentication -> Providers**, make sure Email is enabled. (For easiest testing you can turn off "Confirm email"; if you keep it on, users must confirm via email before first sign-in.)
6. Redeploy/upload the site. Users can now create an account and their cards/progress will sync to their account (sign in from any device).

### Shared community decks (optional)

If you want users to publish decks for other people to browse and copy, also run this SQL in the Supabase **SQL Editor**:

```sql
create table if not exists public.brainforge_shared_decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  author text not null default 'Anonymous',
  name text not null,
  cards_count integer not null default 0,
  deck jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.brainforge_shared_decks enable row level security;

drop policy if exists "Anyone can read shared decks" on public.brainforge_shared_decks;
drop policy if exists "Signed-in users can publish decks" on public.brainforge_shared_decks;
drop policy if exists "Users can delete their own shared decks" on public.brainforge_shared_decks;

create policy "Anyone can read shared decks"
  on public.brainforge_shared_decks for select
  to anon, authenticated
  using (true);

create policy "Signed-in users can publish decks"
  on public.brainforge_shared_decks for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can delete their own shared decks"
  on public.brainforge_shared_decks for delete
  to authenticated
  using (auth.uid() = user_id);

grant select on public.brainforge_shared_decks to anon, authenticated;
grant insert, delete on public.brainforge_shared_decks to authenticated;
```

Then users can open a deck and click **Publish** to share it. Others can open **Community** in the sidebar to browse and copy shared decks into their own account.

> Note: the anon key is safe to ship in a public static site - access is restricted by Row Level Security so each user can only read/write their own data.

## Ads (Google AdSense)
```
The right-hand **Sponsored** column is an ad slot. The AdSense loader, account meta tag and one ad unit are already in `index.html` for publisher `ca-pub-4559556903575482`, and `ads.txt` is at the site root.
```
Before ads can serve:
```
1. The ad unit is already configured with ID `4080994897`. If you create a different unit, update `data-ad-slot` inside `<div class="ad-slot-body" id="ad-slot-body">` in `index.html`.
2. The AdSense push is deferred until the slot is visible (the app starts on the sign-in screen), so don't paste a second inline `adsbygoogle.push()` into the slot — that would request two ads for one unit.
3. Add and verify your site (`https://mellifluous-babka-15ee78.netlify.app/`) in AdSense → **Sites**, then redeploy. Ads appear only on the live HTTPS site after AdSense approves it — not when opening `index.html` from disk or offline.
4. Leave `ads.txt` at the site root exactly as provided: `google.com, pub-4559556903575482, DIRECT, f08c47fec0942fa0`.
5. If you later change the publisher ID, update the loader script and meta tag in `<head>` in `index.html` and the line in `ads.txt`.
```
To remove ads, delete the loader script and meta tag in `<head>`, the `<ins class="adsbygoogle">` block from the ad slot, and `ads.txt`; then remove `.ad-rail`/`.content-column` styling or set `.main-body` back to one column in `styles.css`.
```
## Run it locally
```
Double-click `index.html`, or open it with your browser. That's it.
```
Optional: serve the folder locally if your browser restricts `file://` storage:
```
```bash
python -m http.server 8000
# then open http://localhost:8000
```
```
## Install it as an app
```
Brainforge is a Progressive Web App. On HTTPS (or `localhost`), look for **Install app** in your browser's address bar or menu — on Android/Chrome use **Install app**, on iOS/Safari use **Share → Add to Home Screen**. Once installed it opens in its own window and keeps working offline.
```
The install prompt needs a secure origin, so it will not appear when you open `index.html` directly from disk.
```
## Four ways to study
```
Pick a mode from the study panel at the top of any deck. **Reverse cards** flips prompts and answers for every mode, and the **Starred** filter lets you study only the cards you marked.
```
### Learn (Quizlet-style)
```
The answer stays hidden. Type what you remember and press `Enter`:
```
- Exact answers are matched after normalizing case, accents, punctuation and spacing.
- Small typos are accepted (Levenshtein distance, scaled to answer length).
- Parenthetical extras are ignored, so `Paris (capital of France)` accepts `paris`.
- Alternative definitions separated by commas, slashes or `or` are accepted, so `word` matches `word, reason, study`.
- Leading `the` / `a` / `an` are ignored.
- Stuck? Press **Don't know** to reveal the answer.
- After the reveal, grade yourself: `1` Again · `2` Hard · `3` Good · `4` Easy. Press `Enter` to accept the suggested grade.
```
### Flashcards
```
See the question, flip with `Space` or `Enter`, then grade yourself. Good for quick review.
```
### Quiz
```
Ten multiple-choice questions drawn from the deck (or the active filter). Answer with a click or the `1`–`4` keys, get instant feedback, and see your score at the end. Missed questions can be reviewed again.
```
### Match
```
Six pairs are shuffled onto the board. Tap a term, then its answer, and race the clock. A wrong pair shakes and resets; a correct pair locks in. Your best time is saved for each deck.
```
## Stars, tags, limits and progress
```
- **Stars** — tap the ☆ on any card (or press `S` during a session) and use the **Starred** filter to focus on it.
- **Tags** — add comma-separated tags when you create or edit a card (for example `biology, exam 1`). Use the tag dropdown in the toolbar to filter the deck, or click a tag chip on a card. Study sessions respect the active tag.
- **Daily limits** — open **Settings** (⚙ in the sidebar) to set how many new cards and reviews you want per day. `0` means unlimited. Set a daily review goal for the ring on the progress dashboard.
- **Undo** — after grading, press the **Undo** button (or `Ctrl+Z`) to put the card, its schedule, and today's counts back exactly as they were. Undo also works from the session-complete screen.
- **Progress** — open **Progress** (▥ in the sidebar) for your streak, 7-day accuracy, learned/mastered totals, a review heatmap, today's goal ring, and what is due over the next week.
- **Read aloud** — use the speaker button (or press `R`) to hear the current prompt. Enable **Read prompts aloud** in Settings for hands-free review.
```
## Bulk add format
```
One card per line, question and answer separated by a pipe or a tab:
```
```
What is photosynthesis? | Plants turning light into chemical energy
Mitochondria | The powerhouse of the cell
```
```
## Keyboard shortcuts
```
| Key | Action |
| --- | --- |
| `Ctrl+K` | Search decks, cards and commands |
| `Enter` | Check your typed answer (Learn) |
| `Space` / `Enter` | Flip the card (Flashcards) |
| `1` | Again (or answer option 1 in Quiz) |
| `2` | Hard (or answer option 2 in Quiz) |
| `3` | Good (or answer option 3 in Quiz) |
| `4` | Easy (or answer option 4 in Quiz) |
| `Enter` after reveal | Accept the suggested grade (Learn) |
| `S` | Star or unstar the current card |
| `R` | Read the current prompt aloud |
| `Ctrl+Z` | Undo the last grade |
| `?` | Open the shortcut reference |
| `Esc` | Close a dialog or exit the session |
```
## How scheduling works
```
Each card tracks an ease factor and an interval. A new card comes back in 1 day if you rate it Good, 4 days if Easy. Ease rises when a card is easy and falls when it is hard; a forgotten card returns in 10 minutes. Cards you keep getting right drift further apart — up to weeks or months.
```
## Your data
```
Decks are stored in your browser's `localStorage` under `brainforge.v1`. Nothing leaves your computer.
```
Because storage is per browser and per profile:
```
- Clearing browser data can erase your decks — use **Export** for backups.
- Data does not sync between browsers. Export on one device and import on another.
- Importing a backup restores each card's schedule, tags and your review history. Decks with the same name are merged (local wording is kept), so restoring a backup never duplicates the premade deck.
```
## Deploy with GitHub Pages
```
1. Push this folder to a GitHub repository.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then select `main` and `/ (root)`.
4. Save. The app will be live at `https://<username>.github.io/<repo>/`.
```
No build step is needed — GitHub Pages serves the static files as-is.
```
## Project structure
```
```
.
├── index.html              # page structure
├── styles.css              # forge theme and responsive layout
├── app.js                  # decks, cards, four study modes, scheduling, stars, tags, palette, stats
├── manifest.webmanifest    # PWA metadata
├── service-worker.js       # offline cache
├── icons/                  # install icons (192, 512, maskable, Apple touch)
├── docs/preview.png        # screenshot used in this README
├── .github/                # issue and pull request templates
├── CONTRIBUTING.md         # how to set up, test and submit changes
├── CODE_OF_CONDUCT.md      # Contributor Covenant 2.1
├── SECURITY.md             # how to report vulnerabilities privately
├── CHANGELOG.md            # release history
├── README.md
├── LICENSE
└── .gitignore
```
```
## Contributing
```
Contributions of every size are welcome — bug reports, feature ideas, typo fixes, new decks, code.
```
- Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, style and testing notes.
- By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).
- Found a security issue? Please follow [SECURITY.md](SECURITY.md) instead of opening a public issue.
- Not sure where to start? Open an issue and describe what you want to build.
```
## Security
```
Brainforge runs entirely in your browser and never sends data anywhere. If you find a vulnerability, report it privately as described in [SECURITY.md](SECURITY.md).
```
## License
```
[MIT](LICENSE) — free to use, modify, distribute and sublicense, with attribution. Copyright © 2026 Brainforge contributors.
```
```
