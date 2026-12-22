import { showInvisible } from '../../core/pr/invisible.ts';
import { formatCount, plural } from '../lib/format.ts';
import type { PullMark } from '../state/cityModel.ts';

type SwatchKind = PullMark['kind'];

/** Each status has its own shape as well as its own colour. */
export function Swatch({ kind }: { kind: SwatchKind }) {
  return <span className={`swatch swatch-${kind}`} aria-hidden="true" />;
}

export function LineCounts({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="line-counts">
      <span className="visually-hidden">{plural(additions, 'line')} added, {plural(deletions, 'line')} removed</span>
      <span aria-hidden="true">+{formatCount(additions)} −{formatCount(deletions)}</span>
    </span>
  );
}

export function PullMarkLine({ mark }: { mark: PullMark }) {
  if (mark.kind === 'impacted') {
    return (
      <p className="mark-line">
        <Swatch kind="impacted" />
        {mark.distance === 1 ? 'Imports a file changed by this pull request' : `${mark.distance} imports away from a changed file`}
      </p>
    );
  }
  const { status, previousPath } = mark.file;
  const verb = { added: 'Added', modified: status === 'renamed' ? 'Renamed' : 'Modified', removed: 'Removed' }[mark.kind];
  return (
    <p className="mark-line">
      <Swatch kind={mark.kind} />
      {verb} by this pull request <LineCounts additions={mark.file.additions} deletions={mark.file.deletions} />
      {previousPath !== undefined && <span className="quiet">From <code>{showInvisible(previousPath)}</code> to <code>{showInvisible(mark.file.path)}</code></span>}
    </p>
  );
}
