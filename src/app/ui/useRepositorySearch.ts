import { useEffect, useState } from 'react';
import { searchRepositories, type FoundRepository } from '../../core/github/search.ts';
import { RepoCityError } from '../../core/types.ts';
import { useApp } from '../state/store.ts';

const PAUSE_MS = 350;
const MIN_LENGTH = 2;

export type SearchState =
  | { status: 'off' }
  | { status: 'searching' }
  | { status: 'done'; found: FoundRepository[] }
  | { status: 'failed'; isLimited: boolean };

/** Plain words and owner/name, finished or not. Anything longer is an address. */
const isSearch = (text: string): boolean => text.length >= MIN_LENGTH && /^[^/:@]+(?:\/[\w.-]*)?$/.test(text);

/** Asks GitHub once typing pauses. Earlier answers are dropped. */
export function useRepositorySearch(text: string): SearchState {
  const words = isSearch(text.trim()) ? text.trim() : '';
  const [answer, setAnswer] = useState<{ words: string; state: SearchState } | null>(null);

  useEffect(() => {
    if (!words) return;
    const aborter = new AbortController();
    const timer = setTimeout(() => {
      searchRepositories(words, { token: useApp.getState().githubToken, signal: aborter.signal })
        .then((found) => setAnswer({ words, state: { status: 'done', found } }))
        .catch((error: unknown) => {
          if (aborter.signal.aborted) return;
          setAnswer({ words, state: { status: 'failed', isLimited: error instanceof RepoCityError && error.code === 'rate-limited' } });
        });
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      aborter.abort();
    };
  }, [words]);

  if (!words) return { status: 'off' };
  return answer?.words === words ? answer.state : { status: 'searching' };
}
