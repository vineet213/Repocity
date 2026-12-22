/**
 * Shared contracts. Everything in src/core is pure TypeScript: it runs in the
 * browser, in Node and in the GitHub Action, and never touches the DOM.
 */

export interface RepoRef { owner: string; name: string }

export interface RepoMeta extends RepoRef {
  description: string | null;
  defaultBranch: string;
  /** The commit this city was built from. All source links pin to it. */
  commitSha: string;
  source: 'live' | 'snapshot';
  /** ISO 8601. */
  fetchedAt: string;
}

/** How many exported names are kept per file, and how long each may be. */
export const MAX_EXPORTS = 40;
export const MAX_EXPORT_LENGTH = 100;

export interface FileNode {
  /** Repo-relative POSIX path. */
  path: string;
  /** Bytes. */
  size: number;
  /** Display name such as "TypeScript", or "Other". */
  language: string;
  /** Commits touching this file within coverage.commitsSampled. */
  changes: number;
  /** Null when the contents were not read. */
  lines: number | null;
  /** Day (YYYY-MM-DD) this path, or the one git says it was renamed from, first appeared. Bundled cities only: the API can't supply it cheaply. */
  addedOn?: string;
  /** Top-level exported names, at most MAX_EXPORTS. Empty when not analysed. */
  exports: string[];
}

/** `from` imports `to`. Both are paths present in `files`. */
export interface DependencyEdge { from: string; to: string }

/** What was and was not looked at. The UI must show this rather than imply completeness. */
export interface Coverage {
  /** GitHub truncated the tree listing. */
  treeTruncated: boolean;
  /** Files dropped by the city-size cap. */
  filesOmitted: number;
  /** Source files in languages whose imports can be read. */
  sourceFiles: number;
  /** How many of those were actually read. */
  sourceFilesAnalysed: number;
  commitsSampled: number;
}

export interface CitySnapshot {
  schemaVersion: 1;
  meta: RepoMeta;
  files: FileNode[];
  edges: DependencyEdge[];
  coverage: Coverage;
}

/** Ground plane is x/z, y is up. x and z are centres. The city is centred on the origin. */
export interface Building { path: string; x: number; z: number; width: number; depth: number; height: number }
export interface District {
  /** Directory path; '' is the root. */
  path: string;
  x: number; z: number; width: number; depth: number;
  /** 0 for the root, +1 per nesting level. */
  level: number;
  fileCount: number;
}
export interface CityLayout { buildings: Building[]; districts: District[]; width: number; depth: number }

/** A statement plus the files that back it up. Nothing is claimed without evidence. */
export interface Fact { text: string; evidence: string[] }

export interface FileExplanation {
  path: string;
  /** One plain sentence, derived from path, exports and graph position. */
  summary: string;
  facts: Fact[];
  imports: string[];
  importedBy: string[];
  /** Files that depend on this one directly or transitively. */
  reach: number;
}

export interface TourStop {
  id: string;
  title: string;
  /** Two or three plain sentences. */
  body: string;
  /** Buildings to light up; the first is the camera target. May be empty for the overview. */
  focus: string[];
}

export type PullFileStatus = 'added' | 'modified' | 'removed' | 'renamed' | 'other';
export interface PullFile {
  path: string; status: PullFileStatus; additions: number; deletions: number;
  /** For renames: the old path, which is the one the base branch's dependency graph knows. */
  previousPath?: string;
}
export interface PullRequest {
  number: number; title: string; body: string; author: string; draft: boolean;
  files: PullFile[];
  /** True when GitHub reported more files than were fetched. */
  filesTruncated: boolean;
}

export type SignalLevel = 'ok' | 'note' | 'warn';
export type SignalId = 'description' | 'tests' | 'scope' | 'size' | 'sensitive' | 'generated';
export interface PrSignal { id: SignalId; level: SignalLevel; title: string; detail: string; evidence: string[] }
export interface PrReport {
  signals: PrSignal[];
  changed: PullFile[];
  /** Unchanged files that depend on a changed file, nearest first. */
  impacted: { path: string; distance: number }[];
  /** False when no dependency graph was available, so `impacted` being empty means "unknown". */
  impactKnown: boolean;
}

export type LoadStage = 'repository' | 'tree' | 'history' | 'sources' | 'graph';
export interface LoadProgress { stage: LoadStage; done: number; total: number }

export type RepoCityErrorCode =
  | 'invalid-input' | 'not-found' | 'rate-limited' | 'unauthorized'
  | 'empty-repository' | 'network' | 'bad-response' | 'aborted';
export class RepoCityError extends Error {
  readonly code: RepoCityErrorCode;
  /** For rate-limited: when the limit resets. */
  readonly retryAt: Date | null;
  constructor(code: RepoCityErrorCode, message: string, retryAt: Date | null = null) {
    super(message);
    this.name = 'RepoCityError';
    this.code = code;
    this.retryAt = retryAt;
  }
}
