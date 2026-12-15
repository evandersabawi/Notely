# Notely

A personal study app: photograph your notes and Claude turns them into a study roadmap that adapts to what you get wrong, a monster-battle game, and a spoken lecture. Everything runs in the browser. The optional `server.js` only adds a shared Claude key (see below).

Layout: a top bar with log in / sign up / log out, a sidebar with Home, Your creations, Create and a settings gear, and a Home screen showing your avatar, username, level/XP, stats and recent notes. Accounts come in two flavours. With Firebase configured (see below) they are **cloud accounts**: username + password (email optional), one account on every device, study sets synced. Without it they are **device-only accounts**: username, password (salted PBKDF2 hash), security question, and an export/import file to move an account to another device.

## Files

- `index.html`, `styles.css` – the page and all themes
- `js/icons.js` – inline SVG line icons, generated creature avatars and Notemon monsters (no emoji anywhere)
- `js/store.js` – IndexedDB storage (creations) + localStorage (settings, accounts)
- `js/api.js` – the Claude API call and image compression
- `js/cloud.js`, `js/firebase-config.js` – Firebase cloud accounts and set sync
- `js/audiogen.js`, `js/kokoro-worker.js`, `js/supertonic-worker.js` (+ `js/supertonic.js`, `js/zh-g2p.js`) – lecture audio generation (in-browser Kokoro or Supertonic, or the local helper)
- `js/games.js` – the flash card deck and quiz runner the roadmap is built from
- `js/marking.js` – marks typed quiz answers: forgives case, accents, singular/plural and small spelling slips (more for longer words), but not a slip that makes a different term. Tests: `node --test` (in `tests/`)
- `js/roadmap.js` – the Roadmap: study, quiz, then a review of your weakest topics (a short lesson Claude writes about your mistakes, plus their cards) and a quiz on them, repeating until every topic is mastered (80% of its questions right in one quiz). Progress is saved on the set
- `js/notemon.js` – Notemon, the monster battle: moves, combos, monster personalities and wild events. Its rules run in Node too, for balance checks (see the top of the file)
- `js/lecture.js` – Lecture mode: Claude writes a spoken lecture; pre-generated Kokoro audio plays while the transcript highlights each word
- `audio/` – pre-generated lecture clips (`<sha256 of sentence>.opus`, 32 kbps) plus `manifest.json` and the sample lecture text
- `tools/` – the local audio pipeline (see below)
- `firestore.rules` – Firestore security rules (paste into the Firebase console when they change)
- `manifest.webmanifest`, `sw.js`, `js/install.js` – the installable app: Chrome and Edge offer "Install app", and Notely opens offline once visited. `sw.js` never touches other sites (Claude API, Firebase, voice models) and always fetches pages fresh; files with `?v=N` are saved by version, so keep bumping `?v=` in index.html when a file changes. Change `CACHE` in sw.js only when its caching rules change. Tests: `tests/install.test.js`
- `js/app.js` – accounts, routing, Home, Your Creations, Create, Settings, sample set

## Run locally

Any static file server works. For example:

```bash
python -m http.server 8765
```

Run it from the repository root, then open http://localhost:8765. Use a server rather than opening `index.html` from disk: the in-browser audio worker and cloud login need an http:// origin.

## Shared Claude key (optional)

`server.js` serves Notely and can lend everyone one Claude API key, so people without their own can still make sets. The key stays on the server: the app posts to `/api/claude` and the server adds the key. Anyone with their own key in Settings still goes straight to Anthropic with it.

1. Copy `.env.example` to `.env` and put your key in `ANTHROPIC_API_KEY=`. `.env` is in `.gitignore`; never commit it.
2. Run `node server.js` (Node 18+, no install) and open http://localhost:8765.

The server only forwards Notely's own requests (its four models, at most 64K output tokens, no tools), and caps use at `HOSTED_DAILY_LIMIT` requests a day for the site (default 300) and `HOSTED_HOURLY_LIMIT` an hour per IP (default 60). Anyone who can open the site spends your credits, so also set a monthly spend limit in the Anthropic Console. Tests: `tests/server.test.js`.

On Render, use a **Web Service** (not a Static Site): build command `true`, start command `node server.js`, and add `ANTHROPIC_API_KEY` under Environment. `render.yaml` sets up the same thing as a Blueprint. On a plain static host (GitHub Pages) there is no server, so everyone needs their own key, as before.

## Deploy to GitHub Pages

1. Create a new GitHub repository (public or private both work for Pages on a personal account with a Pro plan; public is simplest).
2. Push this repository (the site files already sit at the root).
3. In the repo: Settings → Pages → Source: "Deploy from a branch" → branch `main`, folder `/ (root)` → Save.
4. After a minute the site is live at `https://<your-username>.github.io/<repo-name>/`.

## First use

1. Sign up with a username, password, security question and an avatar (all stored on this device only). Untick "Stay signed in" to be logged out when the tab closes.
2. Open Settings (gear icon at the bottom of the sidebar) and paste a Claude API key from https://console.anthropic.com. The key is stored only in your browser's localStorage and is sent only to `api.anthropic.com`. It is never in the repo.
3. Go to Create, add photos of your notes and press Generate.
4. Your new set appears on the Creations page with Roadmap, Notemon and Lecture buttons. The roadmap starts with every flash card and a quiz on everything, then keeps adding a review and a quiz for your weakest topics until you master them all. Each review asks Claude for a short lesson and new questions (a few cents); without a key it uses the cards and the questions you missed. Lecture writes a spoken lecture the first time you open it (text only, a few cents) and then reads it aloud with word-by-word highlighting; you can change speed and voice, click any sentence to jump, or have Claude rewrite it.

Use "Load a sample" on the Home screen (or in Settings) to try the games without an API key.

If you see only the header bar, check that the `js` folder sits next to `index.html` and that you are serving the folder over http.

## Notes

- Photos are downscaled in the browser (longest side 1568px, JPEG) before being sent, so a page of notes costs roughly 1,500 input tokens.
- Export/Import in Settings moves your sets between devices as a JSON file.
- The default model is Claude Opus 5; Sonnet 5 is available in Settings for cheaper generation.
- If your Anthropic account runs out of credits, the Create page shows an "out of credits" banner with a link to the billing page. Rate limits, overload and bad keys get plain-language messages too.

## Lecture audio (Kokoro and Supertonic, free, nothing to install)

Claude writes each lecture in the app's interface language. It is read by a voice model running in the browser:

| Language | Voice model | First download |
|---|---|---|
| English | [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (kokoro-js) | 92 MB |
| Chinese | Kokoro-82M's Mandarin voices; `js/zh-g2p.js` (a port of misaki's Chinese front end, with pinyin-pro) makes the phonemes | 92 MB (same model) |
| German, Spanish, French, Italian, Portuguese, Japanese, Korean | [Supertonic 3](https://huggingface.co/supertone-oss-archive/supertonic-3) (official archived release, OpenRAIL-M) on ONNX Runtime Web | about 400 MB |

If a model can't run, the browser's own voices for that language read the lecture instead. Audio is generated **once per lecture**, never when you press Play:

- When you create a set, the app writes the lecture with Claude and then generates its audio in the background. Opening a lecture that has no audio yet does the same. Progress is shown on the tile and on the Lecture page.
- By default the voice model runs **inside the browser** (WebAssembly, or the graphics card if you enable it in Settings). The first time, the browser downloads the model and caches it. Works on any device, no Python.
- Clips are stored with the set in the browser's IndexedDB. Sentence timing is exact; word highlighting inside a sentence is estimated for browser-made clips.
- The `audio/` folder holds clips published with the site (the sample lecture). Those have exact per-word timing and are used automatically when a sentence matches by sha256.

### Optional: local helper (exact word timing, faster)

For English lectures only: if you have the Python tools set up on a PC, double-click `tools\start_audio_helper.bat` and leave the window open. The app detects it at `http://localhost:8788` and uses it instead of the in-browser engine; clips also land in `audio/` with the manifest, so `git add audio && git commit && git push` publishes them for every device.

One-time setup for the tools (Python 3.12 environment inside `tools/.venv`, ignored by git):

```bash
python -m pip install --user uv
uv venv --python 3.12 tools\.venv
uv pip install --python tools\.venv\Scripts\python.exe kokoro soundfile imageio-ffmpeg pip
tools\.venv\Scripts\python tools\proof.py photosynthesis
```

Batch tools: `tools/make_audio.py <export.json>` generates clips for exported lectures, `tools/check_audio.py <export.json>` fails loudly if any sentence has no audio, `tools/make_audio.py --samples` writes voice samples to listen to.

## Cloud accounts (log in from any device)

Cloud accounts run on Firebase (Google's hosted login + database, free tier). Accounts are **username + password**;
email is optional and only used for reset links. A security question resets a forgotten password without email:
the account password is stored sealed with a key derived from the answer (PBKDF2, 250k rounds, AES-GCM) in
`recovery/{username}`, so the app can sign in and set a new password. Anyone who guesses the answer could do the same,
so pick an answer that is not public. Settings lets you change username, email, password and the security question.

One-time setup (already done for this repo): create a Firebase project, enable Email/Password sign-in, create a
Firestore database and publish `firestore.rules`, add a Web app and paste its config into `js/firebase-config.js`,
and add `evandersabawi.github.io` to Authentication → Settings → Authorized domains. Whenever `firestore.rules`
changes, paste it into Firestore → Rules again and publish.
