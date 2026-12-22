import { showInvisible } from '../../core/pr/invisible.ts';
import { useState, type ReactNode } from 'react';
import { baseName, dirName, formatCount } from '../lib/format.ts';
import { useApp } from '../state/store.ts';

const FIRST_PAGE = 6;
/** Pull requests can list a thousand files, so long lists open in steps. */
const NEXT_PAGE = 100;

/** Splits a path so the file name survives when the folder part has to be cut. Read out as one piece. */
export function PathText({ path: rawPath }: { path: string }) {
  const path = showInvisible(rawPath);
  const directory = dirName(path);
  return (
    <>
      <span className="visually-hidden">{path}</span>
      <span className="path" title={path} aria-hidden="true">
        {directory && <span className="path-directory">{directory}/</span>}
        <span className="path-name">{baseName(path)}</span>
      </span>
    </>
  );
}

function FileButton({ path, aside }: { path: string; aside?: ReactNode }) {
  const isInCity = useApp((state) => state.city?.buildings.has(path) ?? false);
  if (!isInCity) {
    return <span className="file-row file-row-static"><PathText path={path} />{aside}</span>;
  }
  return (
    <button type="button" className="file-row" onClick={() => useApp.getState().select(path)}>
      <PathText path={path} />{aside}
    </button>
  );
}

interface FileListProps { paths: readonly string[]; label: string; aside?: (path: string) => ReactNode }

export function FileList({ paths, label, aside }: FileListProps) {
  const [limit, setLimit] = useState(FIRST_PAGE);
  const shown = paths.slice(0, limit);
  const hidden = paths.length - shown.length;
  return (
    <>
      <ul className="file-list" aria-label={showInvisible(label)}>
        {shown.map((path) => <li key={path}><FileButton path={path} aside={aside?.(path)} /></li>)}
      </ul>
      {hidden > 0 && (
        <button type="button" className="text-button" onClick={() => setLimit(limit + NEXT_PAGE)}>
          {hidden <= NEXT_PAGE ? `Show ${formatCount(hidden)} more` : `Show ${NEXT_PAGE} more of ${formatCount(hidden)}`}
        </button>
      )}
    </>
  );
}
