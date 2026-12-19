import { describe, expect, it } from 'vitest';
import { parseClozeText } from './cloze';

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
      questionText: 'The capital of [...] is Paris.',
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
    expect(repeated.blanks[0]?.questionText).toBe('[...] plus one equals two.');
    expect(repeated.blanks[1]?.questionText).toBe('one plus [...] equals two.');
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
