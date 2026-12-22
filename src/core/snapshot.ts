import { isRepoPath } from './files.ts';
import { isCount, isObject, type JsonObject } from './json.ts';
import { isCommitSha, isRepoRef } from './parseInput.ts';
import { RepoCityError, type CitySnapshot, type Coverage, type DependencyEdge, type FileNode, type RepoMeta } from './types.ts';

const MAX_FILES = 5000;
const MAX_EDGES = 200_000;
const MAX_EXPORTS = 40;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function fail(where: string): never {
  throw new RepoCityError('bad-response', `This snapshot file is not valid: ${where}.`);
}

function object(value: unknown, where: string): JsonObject {
  return isObject(value) ? value : fail(where);
}

function list(value: unknown, maxLength: number, where: string): unknown[] {
  return Array.isArray(value) && value.length <= maxLength ? value : fail(where);
}

function text(value: unknown, maxLength: number, where: string): string {
  return typeof value === 'string' && value.length <= maxLength ? value : fail(where);
}

function count(value: unknown, where: string): number {
  return isCount(value) ? value : fail(where);
}

function repoPath(value: unknown, where: string): string {
  return typeof value === 'string' && isRepoPath(value) ? value : fail(where);
}

/** A date that exists: Date.parse alone accepts 30 February in some engines and moves it to March. */
function calendarDay(value: unknown, where: string): string {
  const day = text(value, 10, where);
  const date = new Date(`${day}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(date.getTime()) || !date.toISOString().startsWith(day)) fail(where);
  return day;
}

function readMeta(value: unknown): RepoMeta {
  const meta = object(value, 'meta');
  const ref = { owner: text(meta['owner'], 39, 'meta.owner'), name: text(meta['name'], 100, 'meta.name') };
  if (!isRepoRef(ref)) fail('meta.owner or meta.name');
  const source = meta['source'];
  if (source !== 'live' && source !== 'snapshot') fail('meta.source');
  const commitSha = text(meta['commitSha'], 64, 'meta.commitSha');
  if (!isCommitSha(commitSha)) fail('meta.commitSha');
  const fetchedAt = text(meta['fetchedAt'], 30, 'meta.fetchedAt');
  if (!ISO_DATE.test(fetchedAt) || Number.isNaN(Date.parse(fetchedAt))) fail('meta.fetchedAt');
  return {
    ...ref,
    description: meta['description'] === null ? null : text(meta['description'], 1000, 'meta.description'),
    defaultBranch: text(meta['defaultBranch'], 255, 'meta.defaultBranch'),
    commitSha,
    stars: meta['stars'] === null ? null : count(meta['stars'], 'meta.stars'),
    source,
    fetchedAt,
  };
}

function readFile(value: unknown, index: number): FileNode {
  const where = `files[${index}]`;
  const file = object(value, where);
  return {
    path: repoPath(file['path'], `${where}.path`),
    size: count(file['size'], `${where}.size`),
    language: text(file['language'], 40, `${where}.language`),
    changes: count(file['changes'], `${where}.changes`),
    lines: file['lines'] === null ? null : count(file['lines'], `${where}.lines`),
    ...(file['addedOn'] === undefined ? {} : { addedOn: calendarDay(file['addedOn'], `${where}.addedOn`) }),
    exports: list(file['exports'], MAX_EXPORTS, `${where}.exports`).map((name) => text(name, 100, `${where}.exports`)),
  };
}

function readCoverage(value: unknown): Coverage {
  const coverage = object(value, 'coverage');
  const treeTruncated = coverage['treeTruncated'];
  if (typeof treeTruncated !== 'boolean') fail('coverage.treeTruncated');
  const sourceFiles = count(coverage['sourceFiles'], 'coverage.sourceFiles');
  const sourceFilesAnalysed = count(coverage['sourceFilesAnalysed'], 'coverage.sourceFilesAnalysed');
  if (sourceFilesAnalysed > sourceFiles) fail('coverage.sourceFilesAnalysed');
  return {
    treeTruncated,
    filesOmitted: count(coverage['filesOmitted'], 'coverage.filesOmitted'),
    sourceFiles,
    sourceFilesAnalysed,
    commitsSampled: count(coverage['commitsSampled'], 'coverage.commitsSampled'),
  };
}

/** Validates untrusted JSON. Throws RepoCityError('bad-response') on any mismatch. */
export function parseSnapshot(json: unknown): CitySnapshot {
  const snapshot = object(json, 'not an object');
  if (snapshot['schemaVersion'] !== 1) fail('unsupported schemaVersion');
  const files = list(snapshot['files'], MAX_FILES, 'files').map(readFile);
  const paths = new Set(files.map(({ path }) => path));
  if (paths.size !== files.length) fail('duplicate file paths');

  const edges = list(snapshot['edges'], MAX_EDGES, 'edges').map((value, index): DependencyEdge => {
    const edge = object(value, `edges[${index}]`);
    const { from, to } = edge;
    if (typeof from !== 'string' || typeof to !== 'string' || from === to || !paths.has(from) || !paths.has(to)) {
      return fail(`edges[${index}]`);
    }
    return { from, to };
  });
  return { schemaVersion: 1, meta: readMeta(snapshot['meta']), files, edges, coverage: readCoverage(snapshot['coverage']) };
}
