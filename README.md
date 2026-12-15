# Brainforge 🔥 WEBSIGHT- https://mellifluous-babka-15ee78.netlify.app/

**Forge a memory that lasts.** A fast, offline flashcard app with spaced repetition and a Quizlet-style Learn mode. Plain HTML, CSS and JavaScript — no build step, no account, no internet required.



## Features

- **Learn mode** — type the answer instead of flipping. Case, punctuation, accents, leading articles and small typos are tolerated, and parenthetical extras are ignored.
- **Flashcards mode** — the classic flip-and-grade review.
- **Spaced repetition** — a simplified SM-2 schedule brings cards back right before you would forget them.
- **Premade deck** — *Latin and Greek Roots* ships with 27 roots, ready to study.
- **Unlimited decks and cards** — create, rename, delete; add cards one at a time or paste a whole list with **Bulk add**.
- **Search** — filter cards inside the active deck.
- **Streaks and due counts** — see how many cards are due per deck and across all decks.
- **Forge theme** — charcoal, molten orange and ember glows, with a light theme toggle (◐).
- **Backup** — export all decks to JSON and import them on any browser or computer.
- **Keyboard-first** — flip, type, grade and exit without touching the mouse.

## Run it

Double-click `index.html`, or open it with your browser. That's it.

Optional: serve the folder locally if your browser restricts `file://` storage:

```bash
python -m http.server 8000
# then open http://localhost:8000
```

## Two ways to study

### Learn (Quizlet-style)

The answer stays hidden. Type what you remember and press `Enter`:

- Exact answers are matched after normalizing case, accents, punctuation and spacing.
- Small typos are accepted (Levenshtein distance, scaled to answer length).
- Parenthetical extras are ignored, so `Paris (capital of France)` accepts `paris`.
- Leading `the` / `a` / `an` are ignored.
- Stuck? Press **Don't know** to reveal the answer.
- After the reveal, grade yourself: `1` Again · `2` Hard · `3` Good · `4` Easy. Press `Enter` to accept the suggested grade.

### Flashcards

See the question, flip with `Space` or `Enter`, then grade yourself. Good for quick review.

## Bulk add format

One card per line, question and answer separated by a pipe or a tab:

```
What is photosynthesis? | Plants turning light into chemical energy
Mitochondria | The powerhouse of the cell
```

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Enter` | Check your typed answer (Learn) |
| `Space` / `Enter` | Flip the card (Flashcards) |
| `1` | Again |
| `2` | Hard |
| `3` | Good |
| `4` | Easy |
| `Enter` after reveal | Accept the suggested grade (Learn) |
| `Esc` | Exit the session |

## How scheduling works

Each card tracks an ease factor and an interval. A new card comes back in 1 day if you rate it Good, 4 days if Easy. Ease rises when a card is easy and falls when it is hard; a forgotten card returns in 10 minutes. Cards you keep getting right drift further apart — up to weeks or months.

## Your data

Decks are stored in your browser's `localStorage` under `brainforge.v1`. Nothing leaves your computer.

Because storage is per browser and per profile:

- Clearing browser data can erase your decks — use **Export** for backups.
- Data does not sync between browsers. Export on one device and import on another.

## Deploy with GitHub Pages

1. Push this folder to a GitHub repository.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then select `main` and `/ (root)`.
4. Save. The app will be live at `https://<username>.github.io/<repo>/`.

No build step is needed — GitHub Pages serves the static files as-is.

## Project structure

```
.
├── index.html      # page structure
├── styles.css      # forge theme and responsive layout
├── app.js          # decks, cards, Learn/Flashcards, scheduling, storage, import/export
├── docs/preview.png
├── README.md
├── LICENSE
└── .gitignore
```

## Contributing

Issues and pull requests are welcome. Keep the app dependency-free and runnable by opening `index.html`.

## License

[MIT](LICENSE)
