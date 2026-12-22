import { useId, useState, type SubmitEvent } from 'react';
import { useIsWide } from '../lib/useMediaQuery.ts';
import { navigateToText } from '../state/loader.ts';

export function AddressForm() {
  const [text, setText] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);
  const id = useId();
  const isWide = useIsWide();

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (!text.trim()) return;
    const opened = navigateToText(text.trim());
    setIsInvalid(!opened);
    if (!opened) return;
    setText('');
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };

  return (
    <form className="address" onSubmit={submit} role="search" aria-label="Open a repository">
      <label className="visually-hidden" htmlFor={id}>Repository or pull request, as owner/name or a GitHub URL</label>
      <input
        id={id}
        type="text"
        inputMode="url"
        enterKeyHint="go"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={500}
        placeholder={isWide ? 'owner/name or a GitHub URL' : 'owner/name or URL'}
        aria-invalid={isInvalid}
        aria-describedby={isInvalid ? `${id}-problem` : undefined}
        value={text}
        onChange={(event) => { setText(event.target.value); setIsInvalid(false); }}
      />
      <button type="submit" className="button button-primary">Open</button>
      {isInvalid && <p id={`${id}-problem`} role="alert" className="address-problem">Not a GitHub address. Use owner/name, a repository URL or a pull request URL.</p>}
    </form>
  );
}
