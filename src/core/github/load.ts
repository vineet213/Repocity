import type { CitySnapshot, LoadProgress, PullRequest, RepoRef } from '../types.ts';
export interface LoadOptions {
  /** Only ever sent to https://api.github.com. */
  token?: string;
  signal?: AbortSignal;
  onProgress?: (p: LoadProgress) => void;
  fetch?: typeof globalThis.fetch;
}
export function loadRepository(_ref: RepoRef, _options?: LoadOptions): Promise<CitySnapshot> { throw new Error('not implemented'); }
export function loadPullRequest(_ref: RepoRef, _number: number, _options?: LoadOptions): Promise<PullRequest> { throw new Error('not implemented'); }
