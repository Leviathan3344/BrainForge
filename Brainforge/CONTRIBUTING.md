# Contributing to Brainforge

Thanks for helping! Brainforge is intentionally small: no frameworks, no build step, no dependencies. You should be able to open `index.html` and see your changes immediately.

## Ways to contribute

- **Report a bug** — open an issue using the bug report template.
- **Suggest a feature** — open an issue using the feature request template.
- **Improve content** — fix a definition, add cards to a deck, or propose a new premade deck.
- **Write code** — fix issues, improve accessibility, polish the UI.
- **Improve docs** — typos, clarity, examples and screenshots are all welcome.

## Set up

```bash
git clone https://github.com/<your-username>/brainforge.git
cd brainforge
```

Then open `index.html` in your browser. That's the whole setup.

If your browser restricts `localStorage` on `file://`, serve the folder instead:

```bash
python -m http.server 8000
# open http://localhost:8000
```

## Project layout

| File | Purpose |
| --- | --- |
| `index.html` | Page structure |
| `styles.css` | Forge theme, layout and responsive rules |
| `app.js` | All logic: storage, decks/cards, four study modes, scheduling, stars, tags, palette, stats |
| `manifest.webmanifest` | PWA metadata |
| `service-worker.js` | Offline cache |
| `icons/` | Install icons |
| `docs/` | Screenshots used by the README |

## Code style

- Vanilla JavaScript, no dependencies or bundlers.
- Match the existing formatting: 2-space indentation, semicolons, single quotes.
- Prefer small functions with clear names, like `startStudy`, `revealLearnAnswer` and `schedule`.
- Keep the UI theme-driven: use the CSS custom properties in `:root` rather than hard-coded colors.
- Always render user content with `textContent` (never `innerHTML`) to avoid injection.
- Test both dark and light themes and a narrow (mobile) window.

## Testing checklist

Please manually verify the areas your change touches:

- [ ] App loads by opening `index.html` with no console errors.
- [ ] Create, rename and delete a deck.
- [ ] Add a card, edit it, and use **Bulk add**.
- [ ] Add tags to a card, filter by them, and study only that tag.
- [ ] Learn mode: correct answer, wrong answer, **Don't know**, and `Enter` to accept a grade.
- [ ] Flashcards: flip and grade with the keyboard.
- [ ] Quiz: answer with the mouse and the `1`–`4` keys, then finish and review the summary.
- [ ] Match: pair every card, confirm the timer and best-time summary.
- [ ] Star a card, filter by **Starred**, and star the current card with `S` during a session.
- [ ] Toggle **Reverse cards**, set the daily goal, and try **Read aloud** / `R`.
- [ ] Grade a card, press **Undo** / `Ctrl+Z`, and confirm the schedule and counts return.
- [ ] Set daily limits in **Settings** and confirm they trim the study queue.
- [ ] Open **Progress** and check the heatmap, forecast, goal ring and deck totals render.
- [ ] Use `Ctrl+K` to find a deck, a card and a command; press `?` for shortcuts.
- [ ] Due counts and streak update after a session.
- [ ] Export produces a JSON file and Import restores it, including tags, stars and schedules.
- [ ] Dark and light themes both look right; layout holds up on mobile, including the drawer.
- [ ] If touching the PWA files, install the app from an HTTPS or localhost origin and reload offline.

## Pull requests

1. Fork the repo and create a branch: `git checkout -b fix/thing`.
2. Make focused changes — one topic per pull request.
3. Describe what changed and how you tested it.
4. Fill in the pull request template checklist.

Small, reviewable pull requests get merged fastest.

## Commit messages

Short and descriptive, for example:

```
Fix Learn mode accepting blank answers
Add keyboard shortcut to close the modal
Polish mobile deck header
```

## Code of Conduct

By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Be kind and assume good intent.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
