import type { PrReport, PrSignal, PullFile, PullRequest, SignalId } from '../../src/core/types.ts';

export function file(path: string, additions = 20, deletions = 5, status: PullFile['status'] = 'modified'): PullFile {
  return { path, additions, deletions, status };
}

export function pull(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number: 7, title: 'Retry failed uploads', body: 'Uploads fail on flaky networks, so retry them three times.',
    author: 'octocat', draft: false, url: 'https://github.com/acme/app/pull/7', files: [file('src/upload.ts')],
    filesTruncated: false, ...overrides,
  };
}

export function find(report: PrReport, id: SignalId): PrSignal {
  const signal = report.signals.find((candidate) => candidate.id === id);
  if (!signal) throw new Error(`missing signal ${id}`);
  return signal;
}

/** Signals that need attention, as "id:level". */
export function raised(report: PrReport): string[] {
  return report.signals.filter(({ level }) => level !== 'ok').map(({ id, level }) => `${id}:${level}`);
}
