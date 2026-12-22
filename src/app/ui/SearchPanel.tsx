import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { formatCount, plural } from '../lib/format.ts';
import { searchFiles } from '../lib/searchFiles.ts';
import type { CityModel } from '../state/cityModel.ts';
import { useApp } from '../state/store.ts';
import { PathText } from './FileList.tsx';
import { Panel } from './Panel.tsx';

const MAX_SHOWN = 100;

/** A combobox over every file. It is also the way to any building without using the 3D view. */
export function SearchPanel({ city }: { city: CityModel }) {
  const query = useApp((state) => state.query);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const paths = useMemo(() => city.snapshot.files.map((file) => file.path), [city]);
  const matches = useMemo(() => searchFiles(paths, query), [paths, query]);
  const shown = matches.slice(0, MAX_SHOWN);

  // Selected, so typing starts a new search and the last one is still there to go on with.
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, []);
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const onKeyDown = (event: KeyboardEvent): void => {
    const moves: Record<string, number> = { ArrowDown: active + 1, ArrowUp: active - 1, PageDown: active + 8, PageUp: active - 8 };
    const next = moves[event.key];
    if (next !== undefined) {
      event.preventDefault();
      setActive(Math.max(0, Math.min(shown.length - 1, next)));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const path = shown[active];
      if (path) useApp.getState().select(path);
    }
  };

  return (
    <Panel title="Find a file" subject="search" keepsFocus tall>
      <div className="search-field">
        <label htmlFor={`${id}-input`}>Part of a file name or path</label>
        <input
          ref={input}
          id={`${id}-input`}
          type="text"
          role="combobox"
          aria-expanded={shown.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={shown.length > 0 ? `${id}-${active}` : undefined}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={200}
          value={query}
          onChange={(event) => { useApp.setState({ query: event.target.value }); setActive(0); }}
          onKeyDown={onKeyDown}
        />
        <p className="quiet" aria-live="polite">
          {matches.length > MAX_SHOWN ? `Showing ${MAX_SHOWN} of ${formatCount(matches.length)}. Type more to narrow it down.` : plural(matches.length, 'file')}
        </p>
      </div>
      {shown.length === 0 && (
        <p>No path in this city contains “{query}”. Try part of a folder or file name.{city.snapshot.coverage.filesOmitted > 0 ? ` ${plural(city.snapshot.coverage.filesOmitted, 'file')} did not fit in the city and cannot be found here.` : ''}</p>
      )}
      <ul ref={list} id={`${id}-list`} className="file-list" role="listbox" aria-label="Files">
        {shown.map((path, index) => (
          <li
            key={path}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === active}
            className="file-row"
            onClick={() => useApp.getState().select(path)}
            onPointerMove={() => { if (index !== active) setActive(index); }}
          >
            <PathText path={path} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}
