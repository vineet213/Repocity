import { loadRepository } from '../src/core/github/load.ts';
import { createGraph, type DependencyGraph } from '../src/core/graph.ts';
import { RepoCityError } from '../src/core/types.ts';
import type { Config, PullRequestEvent } from './config.ts';

const GRAPH_TIMEOUT_MS = 180_000;

interface Impact {
  /** Null when impact cannot be determined. */
  graph: DependencyGraph | null;
  /** What readers need to know about how complete the graph is. */
  notes: string[];
}

const unknown = (reason: string): Impact => ({ graph: null, notes: [reason] });

/** Builds the graph from the base repository. Pull request code is never read here. */
export async function loadImpact({ repository, token }: Config, event: PullRequestEvent, fetch: typeof globalThis.fetch): Promise<Impact> {
  if (event.isPrivate) return unknown('Dependency maps are available for public repositories only.');
  try {
    const { meta, edges, coverage } = await loadRepository(repository, { token, fetch, history: false, signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
    if (coverage.sourceFiles === 0) return unknown('No source file in a language RepoCity can read imports from was found.');
    if (coverage.sourceFilesAnalysed === 0) return unknown('The source files could not be read, so no dependency map was built.');
    const notes = [`Dependencies come from ${meta.defaultBranch} at ${meta.commitSha.slice(0, 7)}, before this change.`];
    if (event.baseBranch !== meta.defaultBranch) notes.push('This pull request targets another branch, so some links may differ.');
    if (coverage.sourceFilesAnalysed < coverage.sourceFiles || coverage.treeTruncated || coverage.filesOmitted > 0) {
      notes.push(`The map covers ${coverage.sourceFilesAnalysed.toLocaleString('en-US')} of at least ${coverage.sourceFiles.toLocaleString('en-US')} source files, so the impact list may be incomplete.`);
    }
    return { graph: createGraph(edges), notes };
  } catch (error) {
    return unknown(`The dependency map could not be built (${error instanceof RepoCityError ? error.code : 'unexpected error'}).`);
  }
}
