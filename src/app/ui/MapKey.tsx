import type { Coverage } from '../../core/types.ts';
import { formatCount, formatDay, plural } from '../lib/format.ts';
import type { CityModel, PullModel } from '../state/cityModel.ts';
import { ReloadButton } from './NamePlate.tsx';
import { FormIcon } from './icons.tsx';
import { Panel } from './Panel.tsx';
import { Swatch } from './PullMarkLine.tsx';

interface Props { city: CityModel; pull: PullModel | null }

export function MapKeyPanel({ city, pull }: Props) {
  return (
    <Panel title="Map key" subject="key">
      <ColourKey city={city} pull={pull} />
      <ShapeKey />
      <Gaps coverage={city.snapshot.coverage} />
      <Origin city={city} />
      <ReloadButton city={city} pull={pull} />
    </Panel>
  );
}

/** Colours stay in view. The rest folds away, except gaps in what was read, which are never hidden. */
export function MapKeyCard({ city, pull }: Props) {
  return (
    <>
      <ColourKey city={city} pull={pull} />
      <Gaps coverage={city.snapshot.coverage} />
      <details>
        <summary><span>Shapes and sources</span></summary>
        <ShapeKey />
        <Origin city={city} />
      </details>
    </>
  );
}

function ColourKey({ city, pull }: Props) {
  return pull
    ? <PullKey planned={pull.planned.size} impactKnown={pull.report.impactKnown} />
    : <HeatKey maxChanges={city.maxChanges} commits={city.snapshot.coverage.commitsSampled} />;
}

const FORMS = [
  { form: 'tower', meaning: 'Large source file, in limestone' },
  { form: 'block', meaning: 'Source file, in brick' },
  { form: 'hall', meaning: 'Test, with a copper roof' },
  { form: 'shed', meaning: 'Docs, config or styles, with a slate roof' },
  { form: 'plain', meaning: 'Generated, lock, image or other file, in concrete' },
] as const;

function ShapeKey() {
  return (
    <div className="shape-key">
      <p>Each building is a file and each raised slab is a folder. Shape and material say what kind of file it is.</p>
      <ul>
        {FORMS.map(({ form, meaning }) => <li key={form}><FormIcon form={form} /> {meaning}</li>)}
      </ul>
      <p>Larger files are wider and taller, but height levels off and has a limit. Docs, data, lock and generated files stay low. At night, more lit windows means more changes. Trees and street lamps are decoration.</p>
    </div>
  );
}

/** The colours alone, for screens without room for the full key. */
export function CompactKey({ city, pull }: Props) {
  const { commitsSampled } = city.snapshot.coverage;
  if (pull) {
    return (
      <ul className="compact-key compact-pull-key" aria-label="Colours">
        <li><Swatch kind="added" /> Added</li>
        <li><Swatch kind="modified" /> Modified</li>
        <li><Swatch kind="removed" /> Removed</li>
        <li><Swatch kind="impacted" /> {pull.report.impactKnown ? 'Impacted' : 'Impact unknown'}</li>
      </ul>
    );
  }
  if (commitsSampled === 0) return null;
  return (
    <div className="compact-key">
      <p>Changes in the last {plural(commitsSampled, 'commit')}</p>
      <div className="heat-ramp" aria-hidden="true" />
      <p className="heat-ends"><span>Rarely</span><span>{formatCount(city.maxChanges)}</span></p>
    </div>
  );
}

function HeatKey({ maxChanges, commits }: { maxChanges: number; commits: number }) {
  if (commits === 0) return <p className="quiet">Commit history was not read, so no building is coloured.</p>;
  return (
    <div className="heat-key">
      <p>How often a file changed in the last {plural(commits, 'commit')}</p>
      <div className="heat-ramp" aria-hidden="true" />
      <p className="heat-ends"><span>Rarely or never</span><span>{plural(maxChanges, 'time')}</span></p>
    </div>
  );
}

function PullKey({ planned, impactKnown }: { planned: number; impactKnown: boolean }) {
  return (
    <ul className="pull-key">
      <li><Swatch kind="added" /> Added{planned > 0 && '. Stands where it would land, with a size estimated from its lines'}</li>
      <li><Swatch kind="modified" /> Modified or renamed</li>
      <li><Swatch kind="removed" /> Removed</li>
      <li><Swatch kind="impacted" /> {impactKnown ? 'Depends on a changed file, paler when further away' : 'Dependents: unknown here'}</li>
    </ul>
  );
}

/** What is missing from the picture. Nothing when everything was read. */
function Gaps({ coverage }: { coverage: Coverage }) {
  const { sourceFiles, sourceFilesAnalysed, filesOmitted, treeTruncated } = coverage;
  const gaps = [
    treeTruncated && 'GitHub cut the file list short, so some files are missing.',
    filesOmitted > 0 && `${plural(filesOmitted, 'file')} left out, over the size limit or with an unusual path.`,
    sourceFiles === 0 && 'Imports not read. RepoCity reads them only in JavaScript, TypeScript and Python.',
    sourceFilesAnalysed < sourceFiles && `Imports read from ${formatCount(sourceFilesAnalysed)} of ${plural(sourceFiles, 'source file')}, so some connections are missing.`,
  ].filter((gap) => gap !== false);
  if (gaps.length === 0) return null;
  return (
    <section className="gaps">
      <h3>Not the whole picture</h3>
      <ul>{gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul>
    </section>
  );
}

function Origin({ city }: { city: CityModel }) {
  const { meta, coverage } = city.snapshot;
  const isComplete = coverage.sourceFiles > 0 && coverage.sourceFilesAnalysed === coverage.sourceFiles;
  return (
    <p>
      {meta.source === 'snapshot' ? 'Bundled copy made on' : 'Fetched from GitHub on'} {formatDay(meta.fetchedAt)} at commit <code>{meta.commitSha.slice(0, 7)}</code>.
      {isComplete && ` Imports read from all ${plural(coverage.sourceFiles, 'JavaScript, TypeScript and Python file')}.`}{' '}
    </p>
  );
}
