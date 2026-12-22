import { useId, useState, type ReactNode, type SubmitEvent } from 'react';
import { useApp } from '../state/store.ts';
import { ExternalLink } from './ExternalLink.tsx';
import { Panel } from './Panel.tsx';

export function SettingsPanel() {
  const githubToken = useApp((state) => state.githubToken);
  const anthropicKey = useApp((state) => state.anthropicKey);
  return (
    <Panel title="Settings" subject="settings">
      <p>Both are optional. They stay in this tab’s memory and disappear when you reload or close it.</p>
      <SecretField
        title="GitHub token"
        saved={githubToken !== ''}
        onSave={(value) => useApp.setState({ githubToken: value })}
      >
        Raises GitHub’s limit from 60 to 5,000 requests an hour. Use a{' '}
        <ExternalLink href="https://github.com/settings/personal-access-tokens/new">fine-grained token</ExternalLink>{' '}
        with public read-only access and no other permissions. It is sent only to api.github.com.
      </SecretField>
      <SecretField
        title="Anthropic API key"
        saved={anthropicKey !== ''}
        onSave={(value) => useApp.setState({ anthropicKey: value })}
      >
        Lets you ask Claude to explain a file. Nothing is sent until you press the button on that file, and the cost is billed to your key. It is sent only to api.anthropic.com.
      </SecretField>
    </Panel>
  );
}

const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;

interface SecretFieldProps { title: string; saved: boolean; onSave: (value: string) => void; children: ReactNode }

/** Never shows a saved value again. It can only be replaced or removed. */
function SecretField({ title, saved, onSave, children }: SecretFieldProps) {
  const [draft, setDraft] = useState('');
  const [isUnusable, setIsUnusable] = useState(false);
  const id = useId();
  const save = (event: SubmitEvent): void => {
    event.preventDefault();
    const value = draft.trim();
    if (!value) return;
    // Anything else cannot be sent in a request header, and is most likely a copying mistake.
    if (!PRINTABLE_ASCII.test(value)) {
      setIsUnusable(true);
      return;
    }
    onSave(value);
    setDraft('');
  };
  return (
    <section className="block">
      <h3><label htmlFor={id}>{title}</label></h3>
      <p className="quiet" id={`${id}-help`}>{children}</p>
      <form className="field-row" onSubmit={save} autoComplete="off">
        <input
          id={id}
          type="password"
          autoComplete="off"
          spellCheck={false}
          maxLength={4096}
          aria-describedby={`${id}-help`}
          placeholder={saved ? 'Paste a replacement' : ''}
          value={draft}
          aria-invalid={isUnusable}
          onChange={(event) => { setDraft(event.target.value); setIsUnusable(false); }}
        />
        <button type="submit" className="button" disabled={!draft.trim()}>{saved ? 'Replace' : 'Use'}</button>
      </form>
      <p aria-live="polite" className="saved-line">
        {isUnusable && <span className="problem">This has a space or a special character that no key contains. Copy it again.</span>}
        {saved && !isUnusable && <>In use until you reload. <button type="button" className="text-button" onClick={() => onSave('')}>Remove</button></>}
      </p>
    </section>
  );
}
