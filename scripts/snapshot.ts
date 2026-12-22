/**
 * Builds a city from a local git clone, without the GitHub API and without running repository code.
 * Usage: npm run snapshot -- <local clone path> owner/name [out.json]
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { assembleCity } from '../src/core/assemble.ts';
import { isObject, parseJson } from '../src/core/json.ts';
import { parseGitHubInput } from '../src/core/parseInput.ts';
import { parseSnapshot } from '../src/core/snapshot.ts';
import type { CitySnapshot } from '../src/core/types.ts';
import { readClone } from './clone.ts';

/** Adds or replaces this snapshot's line in the index.json next to it. */
async function updateIndex(outputPath: string, { meta, files }: CitySnapshot): Promise<void> {
  const indexPath = join(dirname(outputPath), 'index.json');
  const current = parseJson(await readFile(indexPath, 'utf8').catch(() => '[]'));
  if (!Array.isArray(current)) throw new Error(`${indexPath} does not contain a list.`);
  const file = basename(outputPath);
  const entry = { file, owner: meta.owner, name: meta.name, description: meta.description, files: files.length };
  // The site lists the cities in this order, so an updated one keeps its place and a new one goes last.
  const place = current.findIndex((known: unknown) => isObject(known) && known['file'] === file);
  const index: unknown[] = place < 0 ? [...current, entry] : current.with(place, entry);
  await writeFile(indexPath, `${JSON.stringify(index, null, 2)}\n`);
}

async function main([clonePath, repository, output]: string[]): Promise<void> {
  const parsed = parseGitHubInput(repository ?? '');
  if (!clonePath || parsed?.kind !== 'repo') {
    throw new Error('Usage: npm run snapshot -- <local clone path> owner/name [out.json]');
  }
  const { owner, name } = parsed.ref;
  const outputPath = resolve(output ?? join('public', 'snapshots', `${owner}-${name}.json`.toLowerCase()));
  const city = assembleCity(await readClone(resolve(clonePath), { owner, name }));
  const json = JSON.stringify(city);
  parseSnapshot(JSON.parse(json));

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${json}\n`);
  await updateIndex(outputPath, city);
  const { sourceFiles, sourceFilesAnalysed, commitsSampled } = city.coverage;
  console.log(
    `${outputPath}: ${city.files.length} files, ${city.edges.length} imports, ` +
    `${sourceFilesAnalysed}/${sourceFiles} source files read, ${commitsSampled} commits, ${Math.ceil(json.length / 1000)} KB`,
  );
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
