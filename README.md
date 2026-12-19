# Leitner Box Flashcard App

A 100% client-side 5-box Leitner spaced-repetition flashcard application built with React, TypeScript, and Vite. All decks, cards, settings, and active study sessions are stored locally in the browser via `LocalStorage`.

## Features

### Mandatory Core (Tasks 1–9 — Implemented)
- **Decks & Standard Cards:** Create, rename, and delete decks (cascade-deleting cards and any linked unfinished study session), plus create, edit, and delete standard question/answer cards.
- **5-Box Leitner Study Flow:** Spaced repetition across Boxes 1–5 (`1, 2, 4, 8, 16` days in Production Mode, or `1, 2, 4, 8, 16` minutes in Test Mode toggleable in Settings), due-first ordering (`nextReviewAt` ascending), mid-session exit preserving unanswered cards, end-of-session summary, and automatic live due updates without refreshing the page.
- **15-Second Timed Mode:** Optional per-card countdown backed by wall-clock timestamps (`Date.now()`). Continues across answer reveal until grading or timeout (auto-marks *"I didn't know it"*), highlights the last 5 seconds, guards against duplicate submissions, and resets the active card's timer on reload.
- **All Cards Filtering & JSON Transfer:** Live case-insensitive search and derived filters by deck, box (`1..5`), and due status, plus full-snapshot JSON export and validated JSON import.
- **Cloze Deletion Cards (`[[...]]`):** Generates sequential cloze cards per blank, preserves unchanged card boxes/schedules on edits via blank diffing, removes unwrapped blanks, orders multi-blank cards sequentially, and reveals earlier blanks while masking later blanks (`___`).
- **Accessibility & Responsive Layout:** Mobile and desktop layouts, skip-to-main-content link, keyboard `ArrowLeft`/`ArrowRight` switching on card creation tabs, and `prefers-reduced-motion` support.

### Bonus Features
- **Task 10 — Undo / Redo (Implemented):** Undo and redo submitted answers in normal (untimed) study sessions, restoring or re-applying the card's `box`, `nextReviewAt`, and session stats. Recording a new answer after Undo clears Redo; history lives in memory only (clears on reload or session end) and is disabled in Timed Mode.
- **Task 11 — Written Quiz Mode (Implemented):** Standalone typed-answer practice per deck (case-insensitive `trim()` comparison, mistake review summary) without modifying Leitner boxes or review timestamps.

## Tech Stack

- **UI & Routing:** React `19`, React DOM `19`, React Router DOM `7`, plain CSS with CSS variables (`src/styles/tokens.css`, `src/styles/global.css`)
- **Language & Build:** TypeScript `5.7`, Vite `6`
- **Testing:** Vitest `3`, `@testing-library/react` `16`, `jsdom` `31`

## Getting Started

```bash
npm install
npm run dev
```

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start local Vite development server |
| `npm test` | Run unit and React component test suite (Vitest) |
| `npm run typecheck` | Run TypeScript type check (`tsc --noEmit`) |
| `npm run build` | Build production bundle into `dist/` |

## Project Structure

```text
src/
├── components/   # Shared navigation/layout shell (Layout.tsx, Layout.css)
├── domain/       # Pure TypeScript domain logic & unit tests (zero React imports)
│   ├── cardsTransfer.ts
│   ├── cloze.ts
│   ├── constants.ts
│   ├── decks.ts
│   ├── leitner.ts
│   ├── quiz.ts
│   ├── storage.ts
│   ├── study.ts
│   ├── types.ts
│   └── validators.ts
├── pages/        # Route views & UI tests (DecksPage, DeckDetailPage, StudyPage, QuizPage, AllCardsPage, SettingsPage)
├── state/        # React context store & automatic due timer hook (StoreContext.tsx, useNowOnNextDue.ts)
├── styles/       # CSS custom property tokens & shared base/card styles
└── test/         # Vitest DOM environment setup (setupDom.ts)
```

## Engineering Docs

- [`PRD.md`](./PRD.md) — Product requirements, staged tasks, and Definition of Done
- [`AGENTS.md`](./AGENTS.md) — Architecture constraints, strict TypeScript rules, and workflow guardrails
