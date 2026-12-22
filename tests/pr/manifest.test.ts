import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const WORKFLOWS = '.github/workflows';
const files = ['action.yml', ...readdirSync(WORKFLOWS).map((name) => `${WORKFLOWS}/${name}`)];

describe('action.yml and workflows', () => {
  // GitHub rejects the whole file for this, and nothing else here would notice before a release.
  it.each(files)('%s has no unquoted value that contains ": "', (file) => {
    const broken = readFileSync(file, 'utf8').split('\n').filter((line) => {
      const value = /^\s*(?:- )?[\w-]+: +(?!['"|>[{#])(.+)$/.exec(line)?.[1]?.replace(/ #.*$/, '') ?? '';
      return /:( |$)/.test(value);
    });
    expect(broken).toEqual([]);
  });

  it.each(files)('%s pins every third-party action to a full commit', (file) => {
    const used = [...readFileSync(file, 'utf8').matchAll(/uses: (\S+)/g)].map((match) => match[1]);
    for (const action of used.filter((name) => name !== './')) expect(action).toMatch(/^[\w./-]+@[0-9a-f]{40}$/);
  });
});
