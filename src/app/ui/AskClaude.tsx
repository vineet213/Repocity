import { useEffect, useRef, useState } from 'react';
import { showInvisible } from '../../core/pr/invisible.ts';
import type { RepoMeta } from '../../core/types.ts';
import { askClaude, AskClaudeError, MAX_FILE_BYTES, type AiExplanation } from '../lib/askClaude.ts';
import { useApp } from '../state/store.ts';

type Answer =
  | { status: 'none' }
  | { status: 'waiting' }
  | { status: 'done'; explanation: AiExplanation }
  | { status: 'failed'; message: string };

/** Give it a key per file, so an answer never outlives the file it describes. */
export function AskClaude({ meta, path }: { meta: RepoMeta; path: string }) {
  const apiKey = useApp((state) => state.anthropicKey);
  const [answer, setAnswer] = useState<Answer>({ status: 'none' });
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const ask = async (): Promise<void> => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setAnswer({ status: 'waiting' });
    try {
      const explanation = await askClaude(meta, path, apiKey, controller.signal);
      if (!controller.signal.aborted) setAnswer({ status: 'done', explanation });
    } catch (error) {
      if (controller.signal.aborted) return;
      setAnswer({ status: 'failed', message: error instanceof AskClaudeError ? error.message : 'The explanation could not be read. Try again.' });
    }
  };

  return (
    <section className="block">
      <h3>AI explanation</h3>
      {apiKey ? (
        <>
          <p className="quiet">
            Sends <code>{showInvisible(path)}</code>{answer.status === 'none' ? ` (the first ${MAX_FILE_BYTES / 1024} KB at most)` : ''} to Anthropic. The cost is billed to your key.
          </p>
          <button type="button" className="button" disabled={answer.status === 'waiting'} onClick={() => void ask()}>
            {answer.status === 'waiting' ? 'Waiting for Claude' : answer.status === 'none' ? 'Send file and explain' : 'Send again'}
          </button>
        </>
      ) : (
        <p className="quiet">
          Optional, with your own Anthropic key.{' '}
          <button type="button" className="text-button" onClick={() => useApp.getState().openPanel('settings')}>Add a key in settings</button>
        </p>
      )}
      <div aria-live="polite">
        {answer.status === 'failed' && <p className="problem">{answer.message}</p>}
        {answer.status === 'done' && (
          <figure className="ai-answer">
            <figcaption>Written by AI and possibly wrong. Check it against the source.</figcaption>
            <p>{answer.explanation.text}</p>
            {answer.explanation.fileWasCut && <p className="quiet">Only the first {MAX_FILE_BYTES / 1024} KB of the file was sent.</p>}
            {answer.explanation.answerWasCut && <p className="quiet">The answer reached its length limit and stops early.</p>}
          </figure>
        )}
      </div>
    </section>
  );
}
