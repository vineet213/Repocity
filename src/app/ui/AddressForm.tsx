import { useEffect, useId, useRef, useState, type KeyboardEvent, type SubmitEvent } from 'react';
import type { FoundRepository } from '../../core/github/search.ts';
import { showInvisible } from '../../core/pr/invisible.ts';
import { formatCount } from '../lib/format.ts';
import { useIsWide } from '../lib/useMediaQuery.ts';
import { openAddress } from '../state/loader.ts';
import { isSearch, useRepositorySearch, type SearchState } from './useRepositorySearch.ts';

/** Opens an address, or searches GitHub for anything that is not one. */
export function AddressForm() {
  const [text, setText] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const isWide = useIsWide();
  const search = useRepositorySearch(text);
  const found = search.status === 'done' ? search.found : [];
  const showsResults = isOpen && search.status !== 'off';

  useEffect(() => {
    const closeOutside = (event: PointerEvent): void => {
      if (event.target instanceof Node && !form.current?.contains(event.target)) setIsOpen(false);
    };
    window.addEventListener('pointerdown', closeOutside);
    return () => window.removeEventListener('pointerdown', closeOutside);
  }, []);

  const open = (address: string): void => {
    const opened = openAddress(address);
    setIsInvalid(!opened);
    if (!opened) return;
    setText('');
    setIsOpen(false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const address = text.trim();
    if (!address) return;
    if (!isSearch(address)) {
      open(address);
      return;
    }
    const choice = found[active];
    if (choice) open(`${choice.owner}/${choice.name}`);
    else setIsOpen(true);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!showsResults) return;
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (event.key === 'Escape') setIsOpen(false);
    else if (step !== 0 && found.length > 0) setActive((active + step + found.length) % found.length);
    else return;
    event.preventDefault();
  };

  return (
    <form ref={form} className="address" onSubmit={submit} role="search" aria-label="Open a repository">
      <label className="visually-hidden" htmlFor={id}>Search GitHub, or enter owner/name or a GitHub URL</label>
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={showsResults}
        aria-controls={`${id}-results`}
        aria-autocomplete="list"
        aria-activedescendant={showsResults && found.length > 0 ? `${id}-${active}` : undefined}
        enterKeyHint="go"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={500}
        placeholder={isWide ? 'Search GitHub or paste a URL' : 'Search GitHub'}
        aria-invalid={isInvalid}
        aria-describedby={isInvalid ? `${id}-problem` : undefined}
        value={text}
        onChange={(event) => { setText(event.target.value); setIsInvalid(false); setIsOpen(true); setActive(0); }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={onKeyDown}
      />
      <button type="submit" className="button button-primary">Open</button>
      {isInvalid && <p id={`${id}-problem`} role="alert" className="address-problem">Not a GitHub address. Use owner/name, a repository URL or a pull request URL.</p>}
      {showsResults && (
        <div className="results">
          <p className="results-note" role="status">{noteFor(search)}</p>
          <ul id={`${id}-results`} role="listbox" aria-label="Repositories on GitHub">
            {found.map((repository, index) => (
              <Result
                key={`${repository.owner}/${repository.name}`}
                id={`${id}-${index}`}
                repository={repository}
                isActive={index === active}
                onPoint={() => setActive(index)}
                onPick={() => open(`${repository.owner}/${repository.name}`)}
              />
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}

function noteFor(search: SearchState): string {
  switch (search.status) {
    case 'off': return '';
    case 'searching': return 'Searching GitHub';
    case 'failed': return search.isLimited
      ? 'GitHub allows only a few searches a minute. Wait a moment, or type owner/name.'
      : 'Could not search GitHub. You can still type owner/name.';
    case 'done': return search.found.length === 0 ? 'No public repository matches.' : 'From GitHub';
  }
}

interface ResultProps { id: string; repository: FoundRepository; isActive: boolean; onPoint: () => void; onPick: () => void }

function Result({ id, repository: { owner, name, description, stars }, isActive, onPoint, onPick }: ResultProps) {
  return (
    <li id={id} role="option" aria-selected={isActive} className="result" onPointerMove={onPoint} onClick={onPick}>
      <span className="result-name"><span className="result-owner">{owner}/</span>{name}</span>
      <span className="result-stars">{formatCount(stars)} {stars === 1 ? 'star' : 'stars'}</span>
      {description && <span className="result-description">{showInvisible(description)}</span>}
    </li>
  );
}
