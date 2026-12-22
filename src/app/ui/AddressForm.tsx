import { useEffect, useId, useRef, useState, type KeyboardEvent, type SubmitEvent } from 'react';
import { showInvisible } from '../../core/pr/invisible.ts';
import { formatCount } from '../lib/format.ts';
import { clearRecent, readRecent } from '../lib/recent.ts';
import { parseAddress } from '../lib/route.ts';
import { useIsWide } from '../lib/useMediaQuery.ts';
import { openAddress } from '../state/loader.ts';
import { useApp } from '../state/store.ts';
import { useRepositorySearch, type SearchState } from './useRepositorySearch.ts';

interface Choice { owner: string; name: string; description?: string | null; stars?: number }

/** Opens an address, or searches GitHub for anything that is not one. Before anyone types, it offers what was opened last. */
export function AddressForm() {
  const [text, setText] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  /** Null until someone points at a result. */
  const [picked, setPicked] = useState<number | null>(null);
  const [recent, setRecent] = useState(readRecent);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const searchFor = useApp((state) => state.searchFor);
  const id = useId();
  const isWide = useIsWide();
  const search = useRepositorySearch(text);
  const isBlank = text.trim() === '';
  const found: readonly Choice[] = isBlank ? recent : search.status === 'done' ? search.found : [];
  const showsResults = isOpen && (isBlank ? recent.length > 0 : search.status !== 'off');
  // Enter opens a complete address as typed. For anything else it takes the best match.
  const active = picked ?? (isBlank || parseAddress(text.trim()) ? -1 : 0);

  useEffect(() => {
    const closeOutside = (event: PointerEvent): void => {
      if (event.target instanceof Node && !form.current?.contains(event.target)) setIsOpen(false);
    };
    window.addEventListener('pointerdown', closeOutside);
    return () => window.removeEventListener('pointerdown', closeOutside);
  }, []);

  useEffect(() => {
    if (searchFor === null) return;
    setText(searchFor);
    setPicked(null);
    input.current?.focus();
    setIsOpen(true);
    useApp.setState({ searchFor: null });
  }, [searchFor]);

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
    const choice = found[active];
    if (choice) open(`${choice.owner}/${choice.name}`);
    else if (!address) return;
    else if (search.status === 'off' || active === -1) open(address);
    else setIsOpen(true);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!showsResults) return;
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (event.key === 'Escape') setIsOpen(false);
    else if (step !== 0 && found.length > 0) setPicked(active < 0 && step < 0 ? found.length - 1 : (active + step + found.length) % found.length);
    else return;
    event.preventDefault();
  };

  return (
    <form ref={form} className="address" onSubmit={submit} role="search" aria-label="Open a repository" onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setIsOpen(false); }}>
      <label className="visually-hidden" htmlFor={id}>Search GitHub, or enter owner/name or a GitHub URL</label>
      <input
        ref={input}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={showsResults}
        aria-controls={`${id}-results`}
        aria-autocomplete="list"
        aria-activedescendant={showsResults && found[active] ? `${id}-${active}` : undefined}
        enterKeyHint="go"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={500}
        placeholder={isWide ? 'Search GitHub or paste a URL' : 'Search GitHub'}
        aria-invalid={isInvalid}
        aria-describedby={isInvalid ? `${id}-problem` : undefined}
        value={text}
        onChange={(event) => { setText(event.target.value); setIsInvalid(false); setIsOpen(true); setPicked(null); }}
        onFocus={() => { setRecent(readRecent()); setPicked(null); setIsOpen(true); }}
        onKeyDown={onKeyDown}
      />
      <button type="submit" className="button button-primary">Open</button>
      {isInvalid && <p id={`${id}-problem`} role="alert" className="address-problem">Not a GitHub address. Use owner/name, a repository URL or a pull request URL.</p>}
      {showsResults && (
        <div className="results">
          <div className="results-note">
            <p role="status">{isBlank ? 'Recent' : noteFor(search)}</p>
            {isBlank && <button type="button" className="text-button" onClick={() => { clearRecent(); setRecent([]); }}>Clear</button>}
          </div>
          <ul id={`${id}-results`} role="listbox" aria-label={isBlank ? 'Recent repositories' : 'Repositories on GitHub'}>
            {found.map((repository, index) => (
              <Result
                key={`${repository.owner}/${repository.name}`}
                id={`${id}-${index}`}
                repository={repository}
                isActive={index === active}
                onPoint={() => setPicked(index)}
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

interface ResultProps { id: string; repository: Choice; isActive: boolean; onPoint: () => void; onPick: () => void }

function Result({ id, repository: { owner, name, description, stars }, isActive, onPoint, onPick }: ResultProps) {
  return (
    <li id={id} role="option" aria-selected={isActive} className="result" onPointerMove={onPoint} onClick={onPick}>
      <span className="result-name"><span className="result-owner">{owner}/</span>{name}</span>
      {stars !== undefined && <span className="result-stars">{formatCount(stars)} {stars === 1 ? 'star' : 'stars'}</span>}
      {description && <span className="result-description">{showInvisible(description)}</span>}
    </li>
  );
}
