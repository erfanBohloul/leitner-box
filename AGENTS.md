# AGENTS.md — Engineering Rules & Guardrails

## 1. Tech Stack & Commands
- **Stack:** React, TypeScript, Vite, `npm`, React Router, Vitest (`@testing-library/react` + `jsdom` for UI/timer tests), plain CSS with CSS variables.
- **Commands (once initialized):**
  - `npm run dev` — start local dev server
  - `npm test` — run test suite
  - `npm run typecheck` — run TypeScript compiler check (`tsc --noEmit`)
  - `npm run build` — run production build

---

## 2. Architecture & State Rules
- **One feature at a time:** Build strictly one task from `PRD.md` at a time. Do not add premature types, helpers, filter structures, or abstractions for later tasks until we actually implement that task.
- **Separate Leitner logic from UI:** Keep box movement, interval math, due-date sorting, cloze parsing/diffing, and storage/JSON validation in pure TypeScript modules with zero React imports.
- **Keep state local and minimal:** Hold form and transient UI state inside the component or nearest shared parent.
- **Never overwrite source state when filtering:** Compute search/filter results as derived data; keep the full decks/cards lists intact.
- **Minimal dependencies:** Do not install new npm packages without explicit approval; every added dependency must be justified in the final project report.

---

## 3. Strict Prohibitions
- **No `any`:** Never use `any` anywhere in source or test files.
- **No `as` type assertions:** Do not use `as SomeType` (including `as unknown as ...`). Use proper narrowing and runtime type-guard functions instead.
- **No `@ts-ignore` / `@ts-expect-error`:** Fix the underlying type mismatch instead of suppressing errors.
- **No test/table tampering:** Never weaken test assertions or alter the 5-box Leitner specification to make failing tests pass.
- **Clean git commits:** One task (or stage) per commit with a clear, descriptive message (never vague messages like `update` or `final`).

---

## 4. Common Traps to Avoid
1. **`LocalStorage` & JSON Import Crashes:** Always wrap `JSON.parse` in `try/catch`, start with `unknown`, and validate every field (e.g., `box` must be an integer `1..5`, required strings non-empty). Reject invalid JSON imports before modifying state or storage.
2. **Timed Mode `useEffect` Bugs:**
   - Always return a cleanup function in `useEffect` to clear intervals/timeouts.
   - Calculate remaining time from wall-clock timestamps (`Date.now()`) rather than trusting `setInterval` ticks alone, so browser tab switching does not freeze or drift the 15s countdown.
   - Guard answer submission (e.g., via a lock/submitted flag or current card ID check) so rapid double-clicks or a click coinciding with timeout cannot record a card twice.
   - Reset the active card's 15s timer when the page reloads mid-session.
3. **Cloze Edit Data Loss:** Diff blanks cleanly on edit so existing unchanged blanks keep their `box` and `nextReviewAt` instead of regenerating all cards from scratch.
4. **Cascading Deck Deletion:** Deleting a deck must also remove all cards belonging to that deck and clear any unfinished `StudySession` tied to it.

---

## 5. Task Workflow & Definition of Done
For every task in `PRD.md`:
1. Write/update unit or component tests covering normal behavior and edge cases.
2. Implement the task cleanly following the rules above.
3. Verify `npm test`, `npm run typecheck`, and `npm run build` all pass.
4. Present the implementation and test results for review before marking the task done or moving on.
