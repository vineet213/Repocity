import type { ParsedInput } from '../../core/parseInput.ts';
import type { RepoRef } from '../../core/types.ts';
import { formatDay, plural } from '../lib/format.ts';
import { formatRoute, sameRepo } from '../lib/route.ts';
import type { CityModel, PullModel } from '../state/cityModel.ts';
import { load } from '../state/loader.ts';
import { useApp } from '../state/store.ts';

/** The city's name on a street sign, with the other bundled cities below it. */
export function NamePlate({ city, pull }: { city: CityModel; pull: PullModel | null }) {
  const { meta, files } = city.snapshot;
  return (
    <div className="place" data-covers-signs>
      <h1 className="name-plate">
        <span className="name-owner">{meta.owner}/</span>
        {meta.name}
      </h1>
      <div className="place-details">
        {meta.description && <p className="place-description">{meta.description}</p>}
        <p className="place-facts">
          {plural(files.length - (pull?.planned.size ?? 0), 'file')}, {meta.source === 'snapshot' ? 'bundled copy from' : 'fetched'} {formatDay(meta.fetchedAt)}.{' '}
          <ReloadButton city={city} pull={pull} />
        </p>
        <BundledCities except={meta} label="Also ready to open" />
      </div>
    </div>
  );
}

export function ReloadButton({ city, pull }: { city: CityModel; pull: PullModel | null }) {
  const { meta } = city.snapshot;
  const target: ParsedInput = pull ? { kind: 'pull', ref: meta, number: pull.pr.number } : { kind: 'repo', ref: meta };
  const selected = useApp((state) => state.selected);
  return <button type="button" className="text-button" onClick={() => void load({ target, files: selected ? [selected] : [], source: 'github' })}>Reload from GitHub</button>;
}

/** These open without spending any GitHub requests. */
export function BundledCities({ except, label }: { except: RepoRef | null; label: string }) {
  const bundled = useApp((state) => state.bundled);
  const others = bundled.filter((city) => !except || !sameRepo(city, except));
  if (others.length === 0) return null;
  return (
    <nav className="other-cities" aria-label="Bundled cities">
      <span className="other-cities-label">{label}</span>
      <ul>
        {others.map((city) => (
          <li key={city.file}><a href={formatRoute({ kind: 'repo', ref: city })}>{city.owner}/{city.name}</a></li>
        ))}
      </ul>
    </nav>
  );
}
