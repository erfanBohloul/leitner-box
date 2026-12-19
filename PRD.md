# Product Requirements Document (PRD) — Leitner Box

## 1. Overview
A 100% client-side **Leitner Box** flashcard web application built with React and TypeScript. Users organize flashcards into decks, review due cards using 5-box spaced repetition, and persist all data automatically in `LocalStorage`.

- **UI Language & Direction:** English (LTR)
- **Storage:** Browser `LocalStorage` only (no backend)

---

## 2. Core Entities & Pages

### Entities
- **Deck:** Unique ID, unique non-empty name.
- **Flashcard:** Unique ID, deck ID, question, answer, box (`1` to `5`), `nextReviewAt` timestamp, optional cloze metadata for fill-in-the-blank cards.
- **StudySession (max 1 unfinished at a time):** Unique ID, deck ID, ordered queue of due card IDs, current card index, timed-mode flag, start timestamp, correct count, wrong count, box-changed count, timed-out count.
- **Settings:** Test mode flag (use minutes instead of days for intervals), timed mode preference.

### Pages
1. **Decks (`/`)** — list, create, rename, delete decks; see total & due card counts; launch study or written quiz.
2. **Deck Flashcards (`/decks/:deckId`)** — list, create, edit, delete standard and cloze cards for one deck.
3. **Study Session (`/study/:deckId`)** — active study view (normal + 15s timed mode + untimed undo/redo) and end-of-session summary.
4. **All Cards (`/cards`)** — search/filter across all decks and JSON import/export.
5. **Settings (`/settings`)** — configure test mode (minutes vs. days) and study preferences.
6. **Written Quiz (`/quiz/:deckId`)** — independent typed-answer practice and mistake summary without altering card scheduling.

---

## 3. Build Order & Task Requirements

Tasks are built sequentially from simplest to most complex.

### Task 1: Project Setup, Routing & Data Types
- Scaffold Vite + React + TypeScript (`npm`), React Router, and test tooling (`Vitest`, plus `@testing-library/react` and `jsdom` added before Task 6 for UI/timer tests).
- Configure `.gitignore` and strict TypeScript config.
- Define TypeScript `type`/`interface` definitions for `Deck`, `Flashcard`, `StudySession`, `Settings`, and CSS variable palette/layout shell.

### Task 2: Pure Leitner Box Logic & Settings
- Implement box transition and scheduling logic completely independent of UI:
  - New cards start in **Box 1** and are **immediately due**.
  - Correct ("I knew it"): advance `box + 1` (Box 5 stays in Box 5).
  - Wrong ("I didn't know it"): return to **Box 1**.
  - Intervals for Boxes 1–5: **1, 2, 4, 8, 16 days** (calculated from the **new** box).
  - **Test Mode** in Settings: calculate intervals in **minutes** (`1, 2, 4, 8, 16` minutes) instead of days.
  - Card is due when `nextReviewAt <= now`; due cards sort **oldest `nextReviewAt` first**.

### Task 3: `LocalStorage` Persistence & Corruption Handling
- Auto-save and restore decks, flashcards, unfinished study session, and settings across reloads.
- Validate all stored data with runtime type guards so empty storage, invalid JSON, or malformed objects (e.g., card missing a box) never crash the app.

### Task 4: Decks & Standard Flashcards CRUD
- **Decks:** Create, view, edit, delete decks. Reject empty or duplicate deck names. Show total cards and due cards per deck. Confirm before deleting a deck, and cascade-delete its cards and any unfinished session.
- **Flashcards:** Inside each deck, create, view, edit, and delete cards. Reject empty question or answer.

### Task 5: Study Session & Summary
- Start a session with a deck's due cards (oldest-due first). If 0 cards are due, block start and show the nearest upcoming review time.
- Flow: show question → reveal answer → select **"I knew it"** or **"I didn't know it"**.
- Show live card count/progress and correct/wrong counts; persist card & session updates after every answer.
- Allow **early exit** (unanswered cards stay unchanged) and **resume on reload** from the exact current card with saved stats.
- Enforce **at most one unfinished session** at any time.
- **Session Summary:** Display correct count, wrong count, success percentage, session duration, and number of cards whose box changed (plus timed-out count in timed mode).

### Task 6: Timed Mode (15 Seconds per Card)
- In timed mode, each card has **15 seconds** from question display until answer submission.
- Show a visual warning during the **last 5 seconds**.
- On timeout, automatically record a wrong answer and advance to the next card.
- Remain accurate across browser tab switches, prevent duplicate answer submissions (e.g., double-clicks or click at timeout), and reset the current card's 15-second timer on page reload.

### Task 7: All Cards — Search, Filter & JSON Import/Export
- Simultaneous **case-insensitive** English search across question OR answer + review status filter (`All`, `Due`, `Not Due`), plus extensible filter dimensions (`deckId`, `box`, `kind`) supported cleanly by the normalized store schema. Never overwrite the primary cards state with filtered results.
- Export decks and flashcards to a `.json` file; import a `.json` file with full validation so invalid files are rejected without altering existing data.

### Task 8: Cloze Cards (Fill-in-the-Blank)
- Support creating cloze text with `[[...]]` markers (e.g., `The capital of [[France]] is [[Paris]].`).
- Generate one separate flashcard per `[[...]]` blank in order (current blank hidden as `[...]`, subsequent blanks masked until reached, and revealed in the answer), each with its own box and `nextReviewAt`.
- **Smart Editing:** Editing cloze text creates cards only for newly added blanks, deletes cards for removed blanks, and preserves the box and `nextReviewAt` of unchanged blanks.
- Reject invalid input (empty text, text with no `[[...]]` blanks, empty blank `[[]]`, or unclosed `[[`).

### Task 9: UI Polish, Responsiveness & Accessibility
- Responsive layout across desktop and mobile widths.
- Clear empty, error, and loading states.
- Focused study view around the active card, simple CSS transitions (e.g., card reveal) that never delay interaction, and `prefers-reduced-motion` support.

### Task 10: Undo / Redo in Normal Study Sessions (Bonus)
- Available in normal (untimed) study sessions only; completely disabled in 15-second Timed Mode.
- **Undo:** Reverts the most recent answer in the active session, restoring the card's previous `box` and `nextReviewAt` as well as session progress and correct/wrong statistics.
- **Redo:** Re-applies the undone answer, advancing the session and card state forward again.
- **History Rules:** Recording a new answer after one or more Undo actions clears the Redo stack. Undo/Redo history is held in memory only for the active session and clears on page reload or when the session ends.

### Task 11: Written Quiz Mode (Bonus)
- Start an independent written-answer quiz for a chosen deck.
- Initially show only the card's question with a text input for the user to type their answer; reveal the result (correct/wrong) and expected answer upon submission.
- Compare the user's typed answer against the card's expected answer case-insensitively while ignoring leading and trailing whitespace (`trim().toLowerCase()`).
- Show an end-of-quiz summary with total correct/wrong counts and, for every mistake, the question, the user's typed answer, and the correct answer.
- Standalone practice mode: completing or exiting a Written Quiz must never modify any card's Leitner `box` or `nextReviewAt`.

---

## 4. Definition of Done (DoD)
A task is finished **only when all of the following are satisfied**:
1. All automated tests written for that task pass.
2. Feature behavior, edge cases, and code quality pass review.
3. `npm run typecheck` and `npm run build` pass with zero errors and zero `any`, `as`, or `@ts-ignore`.

---

## 5. Out of Scope (Initial Release)
- Backend server, REST/GraphQL API, user accounts, or multi-device sync.
- Rich media flashcards (images, audio, markdown tables).
- Heavy animation/UI component libraries.
