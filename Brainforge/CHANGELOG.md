# Changelog

All notable changes to Brainforge are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Community decks** — signed-in users can publish a deck to a shared Community page, and anyone can browse, preview, and copy shared decks into their own account (requires the `brainforge_shared_decks` Supabase table; see README).
- **Sponsored ad column** — a sticky right-hand ad slot wired to AdSense with ad unit `4080994897` and publisher `ca-pub-4559556903575482`.
- **AdSense verification** — root `ads.txt` and the `google-adsense-account` meta tag for `ca-pub-4559556903575482`.
- The service worker cache was bumped to v12 to deliver updated layouts/features to returning visitors.
### Fixed

- Restored the sidebar brand/search controls and top-bar breadcrumb markup that were damaged while adding the ad column.
- Fixed a duplicated `.main-body` rule and a misplaced `.topbar` rule that removed the grid layout and padding and stretched the mobile top bar.
- Deferred AdSense initialization until the ad slot is visible and forced the `<ins>` unit to fill its column, avoiding a zero-width slot error.
- **Sign-in button** — the auth submit control is now a real `type="submit"` button so the app's validated form-submit handler runs; removed the duplicate click handlers that fired the standalone sign-in three times per click.
- **Cache self-heal** — the stale-cache recovery now uses a bounded retry counter (max two automatic resets, 10s timeout) so a slow connection can no longer trap visitors in a reload loop. The reset link always still works on demand.
- **Clearer first-run copy** — the empty-state button now reads *Try a sample deck*, and the *Private & offline* blurb no longer repeats the word "account".
- **Sample card preview** — new visitors see a real card from the sample deck on the home screen before they have any study stats.

## [1.2.0] — 2026-12-12

### Added

- **Redesigned workspace** — a calmer, cleaner layout with a compact sidebar, sticky top bar, clearer deck header and a mobile drawer with a scrim.
- **Study launcher** — one panel with four modes: Learn, Flashcards, Quiz and Match, plus a **Reverse cards** switch.
- **Quiz mode** — ten multiple-choice questions, instant feedback, keyboard answers and a scored summary. Distractors fall back to other decks when a deck is small.
- **Match mode** — a timed pairing game with six pairs, wrong-pair shake feedback and a best time saved per deck.
- **Starred cards** — a star on every card, a **Starred** filter, and a star button in the study header (`S`).
- **Read aloud** — text-to-speech for prompts and answers, a speaker button in study and quiz, the `R` shortcut, and an **autoSpeak** setting.
- **Command palette** — `Ctrl+K` searches commands, decks and cards across the whole library.
- **Shortcut reference** — press `?` for the full keyboard map.
- **Expanded settings** — daily review goal, reverse-by-default and read-prompts-aloud, alongside the existing daily limits.
- **Daily goal ring** — today's reviews against your goal on the progress dashboard.
- **Richer session summary** — reviews, accuracy and time; missed cards can be reviewed immediately; undo works from the summary.
- **Alternative-definition matching** — Learn accepts any definition separated by commas, slashes or `or`.

### Changed

- Learn mode can be reversed, and answer matching now ignores parentheticals and accepts alt definitions before the typo tolerance runs.
- The empty state, deck toolbar, progress dashboard and study screens were rebuilt on a consistent design system; the icon-only light/dark toggle is now labelled.
- **Cleaner visual system** — a flat canvas and panels, one ember accent, hairline borders, softer shadows, a single-list card layout, unified mode cards and toolbar controls, and calmer typography.
- Backups bump to version 3 and include stars and the new settings.
- The PWA cache version and manifest copy were updated for the release.
- The install prompt moved out of the top bar so it never covers controls.

### Fixed

- Wrong typed answers are tracked as missed even if you override the suggested **Again** grade.
- `Ctrl+Z` works from the session-complete screen.
- Closing the palette or a modal now returns keyboard focus, so `?`, `S` and `R` keep working.
- `Ctrl+K` no longer opens the palette behind an open modal.

## [1.1.0] — 2026-12-12

### Added

- **Undo last grade** — button in the study header and on the session-complete screen, plus `Ctrl+Z`. Restores the card's schedule, review count, new-card count and grades.
- **Daily limits** — new cards and reviews per day, configurable in **Settings** (`0` = unlimited). Study queues respect the limits.
- **Tags** — comma-separated tags on cards, a tag filter in the deck toolbar, clickable tag chips, and tag-scoped study sessions.
- **Progress dashboard** — streak, learned/mastered counts, 7-day accuracy, review heatmap, 7-day due forecast and per-deck progress.
- **Installable PWA** — web app manifest, service worker offline cache, app icons and an install prompt.
- **Settings** panel for daily limits.

### Changed

- Backups now include tags, daily counters and settings; imports restore them and merge tags on matching cards.
- Exported backup version bumped to 2.
- The theme color follows the light/dark theme.

### Fixed

- Backups restore each card's scheduling and review history instead of resetting progress.
- Restoring a backup merges decks by name so the premade deck is never duplicated.
- Theme is applied before first paint, and a failed save shows a warning toast.

## [1.0.0] — 2026-12-12

### Added

- Learn mode with typo-tolerant typed answers and suggested grades.
- Flashcards mode with keyboard grading.
- Decks and cards with create, rename, delete, search and bulk add.
- Simplified SM-2 spaced repetition, due counts and streaks.
- Premade *Latin and Greek Roots* deck (27 cards).
- JSON export/import, dark/light forge theme, keyboard shortcuts.
- README, MIT license, contribution guide, code of conduct, security policy and GitHub templates.
