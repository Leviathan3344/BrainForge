# Security Policy

## Supported versions

Brainforge is a static app with no server component. Security fixes are applied to the latest code on the `main` branch.

## Reporting a vulnerability

Please **do not** open a public issue for a security problem.

Instead use GitHub's private reporting:

1. Open the repository on GitHub.
2. Go to the **Security** tab.
3. Click **Report a vulnerability**.
4. Describe the issue, the browser and version, and steps to reproduce.

If private reporting is unavailable, contact the repository owner directly through GitHub. You will get a response as soon as possible.

## Scope

Brainforge runs entirely in the browser and stores decks in `localStorage`. It has no backend, no accounts and no telemetry. Areas worth reviewing include:

- Importing crafted JSON backup files.
- Rendering user-supplied card text (the app uses `textContent`, not `innerHTML`).
- `localStorage` handling and quota failures.

## Out of scope

- Data loss caused by clearing browser storage (use **Export** for backups).
- Issues that only affect unsupported or out-of-date browsers.
