import { useMemo } from 'react';
import { explainFile } from '../../core/explain.ts';
import { hasReadableImports } from '../../core/files.ts';
import { showInvisible } from '../../core/pr/invisible.ts';
import type { Fact, FileExplanation, FileNode } from '../../core/types.ts';
import { baseName, dirName, formatCount, plural } from '../lib/format.ts';
import { pullUrl, sourceUrl } from '../lib/githubUrls.ts';
import { fileLink } from '../lib/route.ts';
import { MAX_ARCS_EACH_WAY } from '../lib/limits.ts';
import type { CityModel, PullModel } from '../state/cityModel.ts';
import { useApp } from '../state/store.ts';
import { AskClaude } from './AskClaude.tsx';
import { CopyButton } from './CopyButton.tsx';
import { ExternalLink } from './ExternalLink.tsx';
import { FileList } from './FileList.tsx';
import { LineSample } from './icons.tsx';
import { Panel } from './Panel.tsx';
import { PullMarkLine } from './PullMarkLine.tsx';

interface Props { city: CityModel; pull: PullModel | null; path: string }

export function FilePanel({ city, pull, path }: Props) {
  const { meta } = city.snapshot;
  const file = city.files.get(path);
  const explanation = useMemo(() => explainFile(city.snapshot, city.graph, path), [city, path]);
  if (!file || !explanation) return null;
  const directory = dirName(path);
  const isPlanned = pull?.planned.has(path) ?? false;
  const mark = pull?.marks.get(path);

  return (
    <Panel title={baseName(path)} prefix={directory && `${directory}/`} subject={path} back={<BackButton />}>
      {mark && <PullMarkLine mark={mark} />}
      {isPlanned && pull ? (
        <>
          <p>This pull request adds the file, so it is not in the commit this city was built from. Its imports have not been read.</p>
          <p><ExternalLink href={`${pullUrl(meta, pull.pr.number)}/files`}>See it in the pull request</ExternalLink></p>
        </>
      ) : (
        <>
          <p>{showInvisible(explanation.summary)}</p>
          <div className="link-row">
            <ExternalLink href={sourceUrl(meta, path)}>Open the source at commit {meta.commitSha.slice(0, 7)}</ExternalLink>
            <CopyButton key={path} label="link" text={fileLink(meta, path)} />
          </div>
          <Facts explanation={explanation} />
          <Connections explanation={explanation} file={file} city={city} />
          <AskClaude key={path} meta={meta} path={path} />
        </>
      )}
    </Panel>
  );
}

/** Leads back to the tour, the search or the file this one was opened from. */
function BackButton() {
  const place = useApp((state) => state.trail.at(-1));
  if (!place) return null;
  const names = { tour: 'the tour', search: 'search', pull: 'the pull request' } as const;
  const name = place.panel === 'tour' || place.panel === 'search' || place.panel === 'pull' ? names[place.panel] : showInvisible(baseName(place.selected ?? ''));
  return <button type="button" className="text-button back-button" onClick={() => useApp.getState().goBack()}>Back to {name}</button>;
}

/** Imports and reach have their own sections with the same files, so these two facts would repeat them. */
function isStatedBelow(fact: Fact, { imports, importedBy, reach }: FileExplanation): boolean {
  return fact.evidence === imports || (reach > importedBy.length && fact.evidence.length === reach);
}

function Facts({ explanation }: { explanation: FileExplanation }) {
  const { path } = explanation;
  const facts = explanation.facts.filter((fact) => !isStatedBelow(fact, explanation));
  return (
    <ul className="facts">
      {facts.map((fact) => {
        const others = fact.evidence.filter((evidence) => evidence !== path);
        return (
          <li key={fact.text}>
            {others.length === 0 ? fact.text : (
              <details>
                <summary><span>{fact.text}</span></summary>
                <FileList paths={others} label={fact.text} />
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Connections({ explanation, file, city }: { explanation: FileExplanation; file: FileNode; city: CityModel }) {
  const { imports, importedBy, reach } = explanation;
  if (imports.length === 0 && importedBy.length === 0) {
    return (
      <section className="block">
        <h3>Connections</h3>
        <p className="quiet">
          {hasReadableImports(file.path)
            ? file.lines === null
              ? 'Unknown. This file was not read, because of the reading limit.'
              : 'It imports no file in this city, and no file that was read imports it.'
            : 'Imports not read. RepoCity reads them only in JavaScript, TypeScript and Python files.'}
        </p>
      </section>
    );
  }
  const total = city.snapshot.files.length;
  return (
    <>
      <section className="block">
        <h3><LineSample dashed={false} /> Imports {plural(imports.length, 'file')}</h3>
        {imports.length > 0
          ? <FileList key={explanation.path} paths={imports} label="Imports" />
          : <p className="quiet">It imports no other file in this city.</p>}
        <TooManyLines count={imports.length} />
      </section>
      <section className="block">
        <h3><LineSample dashed /> Imported by {plural(importedBy.length, 'file')}</h3>
        {importedBy.length > 0
          ? <FileList key={explanation.path} paths={importedBy} label="Imported by" />
          : <p className="quiet">No file that was read imports it.</p>}
        <TooManyLines count={importedBy.length} />
      </section>
      {reach > 0 && (
        <section className="block">
          <h3>Reach</h3>
          <p>{plural(reach, 'file')} of {formatCount(total)} {reach === 1 ? 'depends' : 'depend'} on this one, directly or through other files.</p>
          <meter min={0} max={total} value={reach} aria-label="Share of files that depend on this one" />
          {reach > importedBy.length && (
            <details>
              <summary><span>Show them, nearest first</span></summary>
              <FileList key={explanation.path} paths={city.graph.dependents([explanation.path]).map((dependent) => dependent.path)} label="Files that depend on this one" />
            </details>
          )}
        </section>
      )}
    </>
  );
}

function TooManyLines({ count }: { count: number }) {
  return count > MAX_ARCS_EACH_WAY ? <p className="quiet">The city draws the first {MAX_ARCS_EACH_WAY} lines.</p> : null;
}
