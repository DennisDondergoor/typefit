# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Quick Reference

- **Firebase project**: `typefit-new`
- **Local dev**: `python3 -m http.server 8000 -d docs` → http://localhost:8000
- **Production**: https://dennisdondergoor.github.io/typefit/
- **Firestore path**: `users/{uid}` (flat structure)
- **GitHub repo**: https://github.com/DennisDondergoor/typefit

## Development

```bash
# Serve locally
python3 -m http.server 8000 -d docs
# Open http://localhost:8000
```

No build step, no package manager. The app is a static site served from the `docs/` directory (GitHub Pages).

```bash
# Run the tests (Node's built-in runner, no dependencies)
node --test
```

`tests/typing-session.test.js` covers `TypingSession`. app.js is a browser script with no exports, so the test cuts the class out of the source (from `class TypingSession` to the next top-level `class`) and evaluates it alone, with a mocked `Date.now`. Keep `TypingSession` free of DOM and other-class references so this keeps working. Tests live outside `docs/` so they aren't deployed.

`tests/content.test.js` checks `data.js` and `books.js`: no empty paragraphs or chapters, no Gutenberg `_italic_` markers, no tab characters, no snippet starting with whitespace, and every character typeable. app.js has no runtime handling for any of these, so **run the tests after adding or editing content** and fix the content, not the app.

## Architecture

Single-page app with screen toggling (add/remove `active` class). All source is in `docs/`:

- **index.html** — All screens: menu, practice, summary, progress, book/chapter selection. Font (Source Code Pro) and size (38px) are hardcoded in CSS — no settings UI.
- **app.js** — Main application (~1,600 lines). Contains: `StorageManager` (localStorage wrapper with `_safeParseJSON` for corrupted data), `TypingSession` (single session state/logic), `TextGenerator` (practice text generation with Fisher-Yates shuffle), `App` (controller that wires everything together)
- **style.css** — All styles. Uses CSS variables in `:root` for theming — changing a variable updates everywhere
- **data.js** — `SENTENCES` and `PYTHON_SNIPPETS` arrays (large static dataset, ~315KB). Lazy-loaded via `App.loadData()` on first sentences/python practice.
- **books.js** — `BOOKS` array. Spans short stories to novels; some CC-licensed (Cory Doctorow). Large file (~1MB). Lazy-loaded via `App.loadBooks()` on first books practice.

Only `firebase.js` and `app.js` are loaded eagerly from index.html. The two large content files are pulled in on demand by injecting a `<script>` tag, so the initial page load never pays for content the user may not reach. `startPractice()` is `async` and awaits the relevant loader (toast + early return on fetch failure).
- **firebase.js** — `FirebaseSync` class (Firestore compat SDK v10, GitHub OAuth)

### Typing Engine

`TypingSession` tracks position, correctness, and timing. Position only advances on correct input. Special handling:
- Accent normalization (`u` accepted for `ü`, etc.)
- Dash matching (`-` accepted for em/en dash)
- Tab skips up to 4 consecutive spaces (Python indentation)
- Backspace right after a wrong key only clears the error mark (the cursor never advanced)
- WPM = `((correctChars - 1) / 5) / minutes`, paused time excluded. The clock starts on the first keystroke, so n characters span n-1 timed intervals
- Auto-pause on window blur/hidden and after `IDLE_PAUSE_MS` (15s) without a keystroke; the idle pause is backdated to the last keystroke
- Progress-screen stats come from an all-time tally (`typefit_lifetime`), not the session list (capped at 100). Averages are weighted by session `chars`. The tally is rebuilt from stored sessions if missing, cleared with typing stats, and on cloud load the tally covering the most sessions wins
- Accuracy = correct / `totalTyped`. Every wrong key (and Tab miss) counts, including while retyping after backspace; a correct key only counts at a new position, tracked by the `maxPosition` high-water mark, so correctly retyping backspaced text isn't double-counted

`renderText()` creates all character spans once; `updateCharDisplay(fromPos)` incrementally updates only 2-3 spans around the cursor for performance.

### Books Mode

Auto-advances to next uncompleted paragraph after each completion (no summary shown). PageUp/PageDown skip between paragraphs across chapters. Progress stored per book as `{chapter, paragraph, completed: {chapterIdx: [paragraphIdx...]}}`. Single-chapter books skip the chapter-selection screen and go straight to practice.

### Cloud Sync (Firebase)

- Single Firestore document per user at `users/{uid}`, saved with `{ merge: true }`
- `scheduleSave()` debounces 2 seconds (takes a getter function, not a data snapshot); pending save flushed on page unload
- Cloud data loads only on auth state change, not on navigation
- `flushPendingSync()` uses `fetch` with `keepalive: true` against the Firestore REST API; its `updateMask` is built recursively (`_collectMaskPaths`) so it deep-merges nested maps like `merge: true` instead of replacing whole top-level fields
- Auth token pre-cached (`_cachedToken`) and refreshed after each save so the unload flush can run synchronously
- Merge strategy: sessions unioned by date, book progress unions completed sets, total/daily time take max

## Key Gotchas

**The app is keyboard-only — real mouse clicks are blocked.** A capture-phase listener in `initEventListeners` swallows every trusted click (`e.isTrusted`). Keyboard navigation (`_initKeyNav`/`handleNavKey`) activates the highlighted element via synthetic `.click()`, which is untrusted and passes through — so click listeners on elements remain as the shared activation plumbing. New interactive elements must be added to a nav grid via `_initKeyNav`; mouse-dependent UI will silently not respond. There are no `:hover`/`:active`/`cursor: pointer` styles; `.selected` is the only highlight.

**Firestore merge:true cannot clear nested fields.** `set(data, { merge: true })` with empty objects does NOT remove keys. Use `deleteField()` (which calls `FieldValue.delete()`). Cancel any pending debounced sync before deleting, or stale data gets re-saved.

**Three practice modes: `books`, `sentences`, `python`** (see `data-mode` buttons in index.html). `TextGenerator.getText()` routes `python`→`getPythonSnippets()` and everything else (`sentences` + `default`)→`getSentences()`. There is no word-list mode — the old `WORDS` array and `getWords()` were removed. To add one, reintroduce a data source and a `getText()` case.

**`_suppressSync` flag.** Set during cloud load to prevent the loaded data from immediately triggering a cloud save cycle.

**Large data files.** `data.js` and `books.js` are committed to the repo and served directly (no CDN needed for GitHub Pages), but loaded lazily — `loadData()` and `loadBooks()` are `typeof`-guarded mirrors that inject a `<script>` tag on first use. Don't reference `SENTENCES`/`PYTHON_SNIPPETS`/`BOOKS` before their loader has run.

**Books sorted by word count, completed last.** Books are ordered from shortest to longest to help users choose based on available time. Fully completed books (100%) sink to the bottom, within their own word-count order. Word counts are calculated and displayed in the UI.

## UI Conventions

- **No keyboard hints or screen footers anywhere.** All hint lines, screen footers, and the pause-overlay hint were deliberately removed — don't add them back. The only `.hint`-classed element left is the confirm modal's subtitle, which is content, not a key hint. Branding appears only as the menu title.
- **All text is white** (`--text-color`); hierarchy comes from font size, not color (`--text-muted` was removed). Two tiers: 1.4rem primary (buttons, labels, card titles), 1.2rem secondary (dates, metadata, status). Stat values are 2rem.
- Title case for headings/labels, sentence case for descriptive text; no `text-transform: uppercase`.
- Border radius 8px on buttons/cards, 12px on modal content; component borders 2px, internal dividers 1px.
- Native `confirm()` is never used — call `showConfirm(title, subtitle, onConfirm)`. Escape navigates back on every screen.

## Deployment

Deployed via GitHub Pages from the `docs/` folder. To deploy:

```bash
git add docs/
git commit -m "Update deployment"
git push origin main
```

Changes go live automatically within ~1 minute.

## Commit Style

Short imperative subject, blank line, explanation of why. End with:
```
Co-Authored-By: Claude <noreply@anthropic.com>
```

(Or use the current model's name, e.g. `Claude Fable 5`.) Never commit or push unless explicitly instructed.
