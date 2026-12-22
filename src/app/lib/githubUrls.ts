import type { RepoMeta, RepoRef } from '../../core/types.ts';

const encodePath = (path: string): string => path.split('/').map(encodeURIComponent).join('/');
const repoPath = (ref: RepoRef): string => `${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}`;

const repoUrl = (ref: RepoRef): string => `https://github.com/${repoPath(ref)}`;

export const sourceUrl = (meta: RepoMeta, path: string): string =>
  `${repoUrl(meta)}/blob/${encodeURIComponent(meta.commitSha)}/${encodePath(path)}`;

export const rawFileUrl = (meta: RepoMeta, path: string): string =>
  `https://raw.githubusercontent.com/${repoPath(meta)}/${encodeURIComponent(meta.commitSha)}/${encodePath(path)}`;

export const pullUrl = (ref: RepoRef, number: number): string => `${repoUrl(ref)}/pull/${number}`;
