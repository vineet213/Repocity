import { showInvisible } from '../../core/pr/invisible.ts';
import type { PrSignal, PullFile } from '../../core/types.ts';
import { formatCount, plural } from '../lib/format.ts';
import { pullUrl } from '../lib/githubUrls.ts';
import type { CityModel, PullModel } from '../state/cityModel.ts';
import { ExternalLink } from './ExternalLink.tsx';
import { FileList } from './FileList.tsx';
import { SignalIcon } from './icons.tsx';
import { Panel } from './Panel.tsx';
import { LineCounts, Swatch } from './PullMarkLine.tsx';

export function PullPanel({ city, pull }: { city: CityModel; pull: PullModel }) {
  const { pr, report, missing } = pull;
  const { meta, coverage } = city.snapshot;
  const missingPaths = new Set(missing.map((file) => file.path));
  const present = report.changed.filter((file) => !missingPaths.has(file.path));
  return (
    <Panel title={pr.title || `Pull request ${pr.number}`} subject={`pull ${pr.number}`}>
      <p className="quiet">
        {pr.draft ? 'Draft pull request' : 'Pull request'} {pr.number} by {showInvisible(pr.author)}.{' '}
        <ExternalLink href={pullUrl(meta, pr.number)}>Open on GitHub</ExternalLink>
      </p>
      <Signals signals={report.signals} />
      <Impact pull={pull} analysed={coverage.sourceFilesAnalysed} />
      <section className="block">
        <h3>Changed files {formatCount(report.changed.length)}</h3>
        {pr.filesTruncated && <p className="quiet">GitHub reports more files than were fetched. This list is incomplete.</p>}
        <ChangedFiles files={present} label="Changed files in the city" />
      </section>
      {missing.length > 0 && (
        <section className="block">
          <h3>Not in this city {formatCount(missing.length)}</h3>
          <p className="quiet">The city shows the default branch at one commit. These files are not there, because they were removed, renamed or left out.</p>
          <ChangedFiles files={missing} label="Changed files not in the city" />
        </section>
      )}
    </Panel>
  );
}

function ChangedFiles({ files, label }: { files: readonly PullFile[]; label: string }) {
  if (files.length === 0) return <p className="quiet">None.</p>;
  const byPath = new Map(files.map((file) => [file.path, file]));
  return (
    <FileList
      paths={[...byPath.keys()]}
      label={label}
      aside={(path) => {
        const file = byPath.get(path);
        return file && (
          <>
            <LineCounts additions={file.additions} deletions={file.deletions} />
            <span className="file-status">
              <Swatch kind={file.status === 'added' || file.status === 'removed' ? file.status : 'modified'} />
              {file.status === 'other' ? 'changed' : file.status}
            </span>
          </>
        );
      }}
    />
  );
}

const LEVEL_LABEL = { warn: 'Look closely', note: 'Note', ok: 'Fine' } as const;

function Signals({ signals }: { signals: readonly PrSignal[] }) {
  const flagged = [...signals.filter(({ level }) => level === 'warn'), ...signals.filter(({ level }) => level === 'note')];
  const fine = signals.filter(({ level }) => level === 'ok');
  return (
    <section className="block">
      <h3>What to check</h3>
      {flagged.length === 0 && <p>Nothing flagged. That is not a review: these checks only look at file names, sizes and the description.</p>}
      <ul className="signals">{flagged.map((signal) => <SignalItem key={signal.id} signal={signal} />)}</ul>
      {fine.length > 0 && (
        <details className="fine">
          <summary><span>{plural(fine.length, 'other check')} found nothing to flag</span></summary>
          <ul className="signals">{fine.map((signal) => <SignalItem key={signal.id} signal={signal} />)}</ul>
        </details>
      )}
    </section>
  );
}

function SignalItem({ signal }: { signal: PrSignal }) {
  return (
    <li className="signal">
      <p className="signal-title"><SignalIcon level={signal.level} />{signal.title} <span className="signal-level">{LEVEL_LABEL[signal.level]}</span></p>
      <p>{showInvisible(signal.detail)}</p>
      {signal.evidence.length > 0 && (
        <details>
          <summary><span>{plural(signal.evidence.length, 'file')}</span></summary>
          <FileList paths={signal.evidence} label={`Files behind: ${signal.title}`} />
        </details>
      )}
    </li>
  );
}

function Impact({ pull: { report, impact }, analysed }: { pull: PullModel; analysed: number }) {
  if (impact === 'unknown') {
    return (
      <section className="block">
        <h3>Impact unknown</h3>
        <p className="quiet">RepoCity reads imports only in JavaScript, TypeScript and Python, and could not read any for this change. Other files may depend on it.</p>
      </section>
    );
  }
  const byDistance = new Map<number, string[]>();
  for (const { path, distance } of report.impacted) byDistance.set(distance, [...(byDistance.get(distance) ?? []), path]);
  return (
    <section className="block">
      <h3>Impacted files {formatCount(report.impacted.length)}</h3>
      {report.impacted.length === 0
        ? <p className="quiet">None of the {plural(analysed, 'file')} read for imports depends on the changed files.</p>
        : <p className="quiet">Unchanged files that depend on a changed one.</p>}
      {impact === 'partial' && <p>Some changed files are in languages whose imports are not read. What depends on those is unknown.</p>}
      {[...byDistance].map(([distance, paths]) => (
        <div key={distance}>
          <h4><Swatch kind="impacted" /> {distance === 1 ? 'Imports a changed file' : `${distance} imports away`} ({formatCount(paths.length)})</h4>
          <FileList paths={paths} label={`Impacted files at distance ${distance}`} />
        </div>
      ))}
    </section>
  );
}
