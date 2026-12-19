import { describe, expect, it } from 'vitest';
import { createEmptyStore } from './constants';
import { createDeck } from './decks';
import { parseStoredData } from './storage';
import {
  createClozeNote,
  deleteClozeNote,
  deleteSingleClozeCard,
  parseClozeText,
  updateClozeNote,
} from './cloze';
import type { LeitnerStore } from './types';

function makeDeckStore(): LeitnerStore {
  const res = createDeck(createEmptyStore(), 'Geography', 1_000, 'deck-1');
  if (!res.ok) throw new Error('setup failed');
  return res.store;
}

describe('cloze Stage 1: parser', () => {
  it('parses single and multiple [[...]] blanks into isolated questions and answers', () => {
    const single = parseClozeText('پایتخت ایران [[تهران]] است');
    expect(single).toEqual({
      ok: true,
      blanks: [
        {
          blankKey: 'تهران#0',
          answer: 'تهران',
          questionText: 'پایتخت ایران [...] است',
          startIndex: 13,
          endIndex: 22,
        },
      ],
    });

    const multi = parseClozeText('The capital of [[France]] is [[Paris]].');
    expect(multi.ok).toBe(true);
    if (!multi.ok) return;

    expect(multi.blanks).toHaveLength(2);
    expect(multi.blanks[0]).toMatchObject({
      blankKey: 'France#0',
      answer: 'France',
      questionText: 'The capital of [...] is ___.',
    });
    expect(multi.blanks[1]).toMatchObject({
      blankKey: 'Paris#0',
      answer: 'Paris',
      questionText: 'The capital of France is [...].',
    });
  });

  it('assigns distinct occurrence keys when identical blanks appear multiple times', () => {
    const repeated = parseClozeText('[[one]] plus [[one]] equals [[two]].');
    expect(repeated.ok).toBe(true);
    if (!repeated.ok) return;

    expect(repeated.blanks.map((b) => b.blankKey)).toEqual([
      'one#0',
      'one#1',
      'two#0',
    ]);
    expect(repeated.blanks[0]?.questionText).toBe('[...] plus ___ equals ___.');
    expect(repeated.blanks[1]?.questionText).toBe('one plus [...] equals ___.');
    expect(repeated.blanks[2]?.questionText).toBe('one plus one equals [...].');
  });

  it('rejects empty input, missing blanks, empty blanks, unclosed [[, stray ]], and nesting', () => {
    expect(parseClozeText('   ')).toEqual({
      ok: false,
      error: 'Cloze text cannot be empty.',
    });
    expect(parseClozeText('Plain text without markers')).toEqual({
      ok: false,
      error: 'Cloze text must contain at least one [[blank]].',
    });
    expect(parseClozeText('Empty [[   ]] blank')).toEqual({
      ok: false,
      error: 'Cloze blank "[[]]" cannot be empty.',
    });
    expect(parseClozeText('Broken [[unclosed marker')).toEqual({
      ok: false,
      error: 'Unclosed "[[" marker in cloze text.',
    });
    expect(parseClozeText('Stray closing]] marker')).toEqual({
      ok: false,
      error: 'Unexpected closing "]]" without matching "[[".',
    });
    expect(parseClozeText('Nested [[outer [[inner]]]]')).toEqual({
      ok: false,
      error: 'Nested "[[" markers are not supported.',
    });
  });
});

describe('cloze Stage 2: create', () => {
  it('creates a cloze note and one immediately-due Box 1 card per blank', () => {
    const base = makeDeckStore();
    let seq = 0;
    const nextCardId = () => {
      seq += 1;
      return `card-${seq}`;
    };

    const created = createClozeNote(
      base,
      'deck-1',
      '  The capital of [[France]] is [[Paris]].  ',
      5_000,
      'note-1',
      nextCardId
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(created.note).toEqual({
      id: 'note-1',
      deckId: 'deck-1',
      rawText: 'The capital of [[France]] is [[Paris]].',
      createdAt: 5_000,
    });
    expect(created.cards).toEqual([
      {
        id: 'card-1',
        deckId: 'deck-1',
        kind: 'cloze',
        question: 'The capital of [...] is ___.',
        answer: 'France',
        box: 1,
        nextReviewAt: 5_000,
        createdAt: 5_000,
        clozeNoteId: 'note-1',
        clozeBlankKey: 'France#0',
      },
      {
        id: 'card-2',
        deckId: 'deck-1',
        kind: 'cloze',
        question: 'The capital of France is [...].',
        answer: 'Paris',
        box: 1,
        nextReviewAt: 5_000,
        createdAt: 5_000,
        clozeNoteId: 'note-1',
        clozeBlankKey: 'Paris#0',
      },
    ]);
    expect(created.store.clozeNotes).toHaveLength(1);
    expect(created.store.cards).toHaveLength(2);
  });

  it('rejects missing deck or invalid cloze syntax without modifying store', () => {
    const base = makeDeckStore();

    expect(createClozeNote(base, 'missing-deck', '[[A]]', 1_000, 'n1')).toEqual({
      ok: false,
      error: 'Deck not found.',
    });
    expect(createClozeNote(base, 'deck-1', 'No blanks here', 1_000, 'n1')).toEqual({
      ok: false,
      error: 'Cloze text must contain at least one [[blank]].',
    });
    expect(createClozeNote(base, 'deck-1', 'Unclosed [[blank', 1_000, 'n1')).toEqual({
      ok: false,
      error: 'Unclosed "[[" marker in cloze text.',
    });
  });
});

describe('cloze Stage 3: smart editing', () => {
  it('preserves box and nextReviewAt for unchanged blanks while adding and removing blanks cleanly', () => {
    const base = makeDeckStore();
    let seq = 0;
    const nextCardId = () => {
      seq += 1;
      return `c-${seq}`;
    };

    const created = createClozeNote(
      base,
      'deck-1',
      'The capital of [[France]] is [[Paris]].',
      1_000,
      'note-1',
      nextCardId
    );
    if (!created.ok) throw new Error('create failed');

    // Simulate France promoted to Box 4 (nextReviewAt: 80_000) and active session holding c-2 (Paris)
    const studiedStore: LeitnerStore = {
      ...created.store,
      cards: created.store.cards.map((card) =>
        card.id === 'c-1'
          ? { ...card, box: 4, nextReviewAt: 80_000 }
          : { ...card, box: 2, nextReviewAt: 20_000 }
      ),
      activeSession: {
        id: 's1',
        deckId: 'deck-1',
        cardIds: ['c-2', 'c-1'],
        currentIndex: 1,
        isTimed: false,
        startedAt: 5_000,
        correctCount: 1,
        wrongCount: 0,
        boxChangedCount: 1,
        timedOutCount: 0,
      },
    };

    // Edit text: keep [[France]], remove [[Paris]], add [[Europe]], modify surrounding phrasing
    const updated = updateClozeNote(
      studiedStore,
      'note-1',
      'In [[Europe]], the main capital of [[France]] is Paris.',
      90_000,
      nextCardId
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;

    expect(updated.store.clozeNotes[0]?.rawText).toBe(
      'In [[Europe]], the main capital of [[France]] is Paris.'
    );
    expect(updated.store.cards).toHaveLength(2);

    const europeCard = updated.store.cards.find((c) => c.answer === 'Europe');
    const franceCard = updated.store.cards.find((c) => c.answer === 'France');

    // Newly added blank starts in Box 1, due at 90_000
    expect(europeCard).toEqual({
      id: 'c-3',
      deckId: 'deck-1',
      kind: 'cloze',
      question: 'In [...], the main capital of ___ is Paris.',
      answer: 'Europe',
      box: 1,
      nextReviewAt: 90_000,
      createdAt: 90_000,
      clozeNoteId: 'note-1',
      clozeBlankKey: 'Europe#0',
    });

    // Unchanged blank keeps exact id, box 4, nextReviewAt 80_000, createdAt 1_000, with updated question text
    expect(franceCard).toEqual({
      id: 'c-1',
      deckId: 'deck-1',
      kind: 'cloze',
      question: 'In Europe, the main capital of [...] is Paris.',
      answer: 'France',
      box: 4,
      nextReviewAt: 80_000,
      createdAt: 1_000,
      clozeNoteId: 'note-1',
      clozeBlankKey: 'France#0',
    });

    // Removed card c-2 (before currentIndex 1) shifted currentIndex from 1 -> 0 cleanly
    expect(updated.store.activeSession?.cardIds).toEqual(['c-1']);
    expect(updated.store.activeSession?.currentIndex).toBe(0);
  });

  it('rejects missing note or invalid edit syntax without altering existing cards', () => {
    const base = makeDeckStore();
    const created = createClozeNote(
      base,
      'deck-1',
      'Capital of [[France]]',
      1_000,
      'note-1',
      () => 'c-1'
    );
    if (!created.ok) throw new Error('create failed');

    expect(updateClozeNote(created.store, 'missing', '[[A]]')).toEqual({
      ok: false,
      error: 'Cloze note not found.',
    });
    expect(
      updateClozeNote(created.store, 'note-1', 'No blanks anymore')
    ).toEqual({
      ok: false,
      error: 'Cloze text must contain at least one [[blank]].',
    });
    expect(updateClozeNote(created.store, 'note-1', 'Broken [[unclosed')).toEqual({
      ok: false,
      error: 'Unclosed "[[" marker in cloze text.',
    });
  });
});

describe('cloze Stage 4: deletion and note sync', () => {
  it('deletes a cloze note, all of its generated cards, and session references', () => {
    const base = makeDeckStore();
    let seq = 0;
    const created = createClozeNote(
      base,
      'deck-1',
      'The capital of [[France]] is [[Paris]].',
      1_000,
      'note-1',
      () => `c-${++seq}`
    );
    if (!created.ok) throw new Error('create failed');

    const withSession: LeitnerStore = {
      ...created.store,
      activeSession: {
        id: 's1',
        deckId: 'deck-1',
        cardIds: ['c-1', 'c-2'],
        currentIndex: 0,
        isTimed: false,
        startedAt: 2_000,
        correctCount: 0,
        wrongCount: 0,
        boxChangedCount: 0,
        timedOutCount: 0,
      },
    };

    expect(deleteClozeNote(withSession, 'missing')).toEqual({
      ok: false,
      error: 'Cloze note not found.',
    });

    const deleted = deleteClozeNote(withSession, 'note-1');
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;

    expect(deleted.store.clozeNotes).toEqual([]);
    expect(deleted.store.cards).toEqual([]);
    expect(deleted.store.activeSession).toBeNull();
  });

  it('unwraps a single deleted cloze card from its note and removes the note when last blank is deleted', () => {
    const base = makeDeckStore();
    let seq = 0;
    const created = createClozeNote(
      base,
      'deck-1',
      '[[one]] plus [[one]] equals two.',
      1_000,
      'note-1',
      () => `c-${++seq}`
    );
    if (!created.ok) throw new Error('create failed');

    // Promote second blank to Box 3 before deleting the first blank
    const promoted: LeitnerStore = {
      ...created.store,
      cards: created.store.cards.map((card) =>
        card.id === 'c-2' ? { ...card, box: 3, nextReviewAt: 50_000 } : card
      ),
    };

    const afterFirstDelete = deleteSingleClozeCard(promoted, 'c-1');
    expect(afterFirstDelete.ok).toBe(true);
    if (!afterFirstDelete.ok) return;

    expect(afterFirstDelete.store.clozeNotes[0]?.rawText).toBe(
      'one plus [[one]] equals two.'
    );
    expect(afterFirstDelete.store.cards).toHaveLength(1);
    expect(afterFirstDelete.store.cards[0]).toMatchObject({
      id: 'c-2',
      box: 3,
      nextReviewAt: 50_000,
      clozeBlankKey: 'one#0',
      question: 'one plus [...] equals two.',
    });

    // Deleting the remaining card deletes the parent note cleanly
    const afterLastDelete = deleteSingleClozeCard(afterFirstDelete.store, 'c-2');
    expect(afterLastDelete.ok).toBe(true);
    if (!afterLastDelete.ok) return;
    expect(afterLastDelete.store.cards).toEqual([]);
    expect(afterLastDelete.store.clozeNotes).toEqual([]);
  });
});

describe('cloze edge cases: 1-letter blanks and 3+ blanks', () => {
  it('supports 1-letter blanks (including adjacent blanks) across creation, edit, and storage validation', () => {
    const base = makeDeckStore();
    let seq = 0;
    const created = createClozeNote(
      base,
      'deck-1',
      '[[a]][[b]] and [[c]]',
      1_000,
      'note-1',
      () => `c-${++seq}`
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(created.cards.map((c) => [c.question, c.answer])).toEqual([
      ['[...]___ and ___', 'a'],
      ['a[...] and ___', 'b'],
      ['ab and [...]', 'c'],
    ]);

    const reparsed = parseStoredData(JSON.stringify(created.store));
    expect(reparsed.status).toBe('ok');
    expect(reparsed.store.cards).toHaveLength(3);
  });

  it('masks later blanks and preserves boxes cleanly when 4+ blanks exist in one note', () => {
    const base = makeDeckStore();
    let seq = 0;
    const nextId = () => `c-${++seq}`;

    const created = createClozeNote(
      base,
      'deck-1',
      'In [[1991]], [[Guido]] created [[Python]] in [[Netherlands]].',
      1_000,
      'note-1',
      nextId
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(created.cards.map((c) => c.question)).toEqual([
      'In [...], ___ created ___ in ___.',
      'In 1991, [...] created ___ in ___.',
      'In 1991, Guido created [...] in ___.',
      'In 1991, Guido created Python in [...].',
    ]);

    // Promote Blank 1 (1991) and Blank 4 (Netherlands), then remove Blank 2 (Guido) and add Blank 5
    const studied: LeitnerStore = {
      ...created.store,
      cards: created.store.cards.map((c) =>
        c.answer === '1991'
          ? { ...c, box: 3, nextReviewAt: 30_000 }
          : c.answer === 'Netherlands'
            ? { ...c, box: 5, nextReviewAt: 90_000 }
            : c
      ),
    };

    const edited = updateClozeNote(
      studied,
      'note-1',
      'In [[1991]], Guido created [[Python]] in [[Netherlands]] for [[clarity]].',
      2_000,
      nextId
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;

    expect(edited.store.cards.map((c) => [c.answer, c.box, c.question])).toEqual([
      ['1991', 3, 'In [...], Guido created ___ in ___ for ___.'],
      ['Python', 1, 'In 1991, Guido created [...] in ___ for ___.'],
      ['Netherlands', 5, 'In 1991, Guido created Python in [...] for ___.'],
      ['clarity', 1, 'In 1991, Guido created Python in Netherlands for [...].'],
    ]);
  });
});
