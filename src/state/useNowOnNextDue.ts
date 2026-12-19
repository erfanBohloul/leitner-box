import { useEffect, useState } from 'react';
import type { Flashcard } from '../domain/types';

const MAX_TIMEOUT_MS = 86_400_000;

/**
 * Return a live timestamp that is always current on every render and triggers a
 * wake-up re-render when the earliest future card reaches its nextReviewAt.
 */
export function useNowOnNextDue(cards: readonly Flashcard[]): number {
  const [, setWakeTick] = useState(0);
  const now = Date.now();

  let earliestFuture: number | null = null;
  for (const card of cards) {
    if (card.nextReviewAt > now) {
      if (earliestFuture === null || card.nextReviewAt < earliestFuture) {
        earliestFuture = card.nextReviewAt;
      }
    }
  }

  useEffect(() => {
    function wakeUp() {
      setWakeTick((tick) => tick + 1);
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        wakeUp();
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (earliestFuture === null) {
      return () => {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      };
    }

    const delayMs = Math.min(
      Math.max(0, earliestFuture - Date.now()) + 25,
      MAX_TIMEOUT_MS
    );
    const timeoutId = window.setTimeout(wakeUp, delayMs);

    return () => {
      window.clearTimeout(timeoutId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [earliestFuture]);

  return now;
}
