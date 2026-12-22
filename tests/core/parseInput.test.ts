import { describe, expect, it } from 'vitest';
import { parseGitHubInput } from '../../src/core/parseInput.ts';

const honoRepo = { kind: 'repo', ref: { owner: 'honojs', name: 'hono' } };

describe('parseGitHubInput', () => {
  it.each([
    'honojs/hono',
    '  honojs/hono  ',
    'honojs/hono/',
    'honojs/hono.git',
    'github.com/honojs/hono',
    'https://github.com/honojs/hono',
    'https://www.github.com/honojs/hono/',
    'HTTPS://GitHub.com/honojs/hono.git',
    'https://github.com/honojs/hono?tab=readme-ov-file#install',
    'https://github.com/honojs/hono/tree/main/src/client',
    'git@github.com:honojs/hono.git',
    'git@github.com:honojs/hono',
    'https://github.com/honojs/hono/blob/main',
    'https://github.com/honojs/hono/pulls',
  ])('reads %s as a repository', (input) => {
    expect(parseGitHubInput(input)).toEqual(honoRepo);
  });

  it.each([
    'https://github.com/honojs/hono/pull/4321',
    'github.com/honojs/hono/pull/4321/files',
    'https://github.com/honojs/hono/pull/4321?diff=split#discussion_r1',
  ])('reads %s as a pull request', (input) => {
    expect(parseGitHubInput(input)).toEqual({ kind: 'pull', ref: honoRepo.ref, number: 4321 });
  });

  it('keeps the branch and path of a file URL', () => {
    expect(parseGitHubInput('https://github.com/honojs/hono/blob/main/src/a%20b.ts#L10-L20')).toEqual({ ...honoRepo, branchAndPath: 'main/src/a b.ts' });
    expect(parseGitHubInput('https://github.com/honojs/hono/blob/main/src/%E0%A4%A')).toEqual(honoRepo);
  });

  it('keeps dots, dashes and underscores in repository names', () => {
    expect(parseGitHubInput('vercel/next.js')).toMatchObject({ ref: { name: 'next.js' } });
    expect(parseGitHubInput('a/.github')).toMatchObject({ ref: { name: '.github' } });
  });

  it.each([
    ['nothing', ''],
    ['an owner alone', 'honojs'],
    ['an owner page', 'https://github.com/honojs'],
    ['another host', 'https://gitlab.com/honojs/hono'],
    ['a lookalike suffix', 'https://github.com.evil.com/honojs/hono'],
    ['a lookalike prefix', 'https://evilgithub.com/honojs/hono'],
    ['a subdomain', 'https://gist.github.com/honojs/hono'],
    ['user info', 'https://github.com@evil.com/honojs/hono'],
    ['user info before the host', 'https://user:pass@github.com/honojs/hono'],
    ['a port', 'https://github.com:8443/honojs/hono'],
    ['an SSH address elsewhere', 'git@github.com.evil.com:honojs/hono'],
    ['another scheme', 'javascript://github.com/honojs/hono'],
    ['a dot-dot name', 'honojs/..'],
    ['dot-dot in a URL', 'https://github.com/honojs/hono/../../evil/repo'],
    ['encoded dot-dot', 'https://github.com/honojs/%2e%2E/evil'],
    ['a backslash', 'https://github.com\\@evil.com/honojs/hono'],
    ['a line break', 'honojs/ho\nno'],
    ['an owner with a leading hyphen', '-honojs/hono'],
    ['an owner with a double hyphen', 'hono--js/hono'],
    ['an owner over 39 characters', `${'a'.repeat(40)}/hono`],
    ['a name over 100 characters', `honojs/${'a'.repeat(101)}`],
    ['a name that is only .git', 'honojs/.git'],
    ['markup', 'honojs/<script>'],
    ['a deeper short path', 'honojs/hono/src'],
    ['a GitHub page', 'https://github.com/topics/typescript'],
    ['pull request zero', 'https://github.com/honojs/hono/pull/0'],
    ['a pull request without a number', 'https://github.com/honojs/hono/pull/new'],
  ])('rejects %s', (_label, input) => {
    expect(parseGitHubInput(input)).toBeNull();
  });
});
