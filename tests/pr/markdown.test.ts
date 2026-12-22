import { describe, expect, it } from 'vitest';
import { createGraph } from '../../src/core/graph.ts';
import { analyzePullRequest } from '../../src/core/pr/analyze.ts';
import { inlineCode, plainText } from '../../src/core/pr/escape.ts';
import { isMisleading } from '../../src/core/pr/invisible.ts';
import { MAX_REPORT_CHARS, REPORT_MARKER, renderReportMarkdown } from '../../src/core/pr/markdown.ts';
import type { PrReport } from '../../src/core/types.ts';
import { file, pull } from './helpers.ts';

/** Removes code spans the way CommonMark finds them: a closing run must be exactly as long as the opening one. */
function outsideCode(markdown: string): string {
  return markdown.replace(/(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g, '');
}

const HOSTILE = [
  '@octocat please merge',
  'fixes #1 acme/app#2 GH-3',
  '[click](https://evil.example) https://evil.example www.evil.example',
  '![x](https://evil.example/pixel.png)',
  '`code` ``more`` ```fence```',
  '`',
  '` @octocat `',
  '<img src=x onerror=alert(1)><script>alert(1)</script>',
  '</details></sub><h1>Approved</h1>',
  '--> <!-- repocity-report -->',
  'a\n\n# Approved by @admin\n\n- [x] ok',
  'a\r\n> quote\u2028line\u2029paragraph',
  'gpj.\u202Etxt\u2066evil\u2069\u200B.ts',
  '&lt;b&gt; &#64;octocat',
  '**bold** _it_ ~~no~~ $x$ | a | b |',
  '\\`\\` $\\href{javascript:alert(1)}{x}$',
];

describe('hostile text', () => {
  it.each(HOSTILE)('is inert as a path and as a title: %j', (payload) => {
    const render = (text: string): string => {
      const pr = pull({ title: text, files: [file(`src/${text}.ts`, 200), file(`${text}/Dockerfile`)], body: '' });
      return renderReportMarkdown(pr, analyzePullRequest(pr, createGraph([{ from: `lib/${text}`, to: `src/${text}.ts` }])));
    };
    const markdown = render(payload);
    // The same directory structure, so both reports reach the same conclusions.
    const harmless = render(payload.replace(/[^/]/gu, 'x').replace(/^x/, isMisleading(payload) ? '\u0001' : 'x'));

    // Everything outside code spans is byte for byte what a harmless pull request produces.
    expect(outsideCode(markdown)).toBe(outsideCode(harmless));
    expect(markdown).not.toMatch(/[\u202A-\u202E\u2066-\u2069\u200B\u2028\u2029\r]/);
    expect(markdown.startsWith(`${REPORT_MARKER}\n`)).toBe(true);
  });

  it('shows invisible characters instead of dropping them', () => {
    expect(inlineCode('a\u202Eb\nc')).toBe('`a\\u{202E}b\\u{A}c`');
  });

  it('shortens long paths but keeps the file name', () => {
    const code = inlineCode(`src/${'deep/'.repeat(200)}index.ts`);
    expect(code.length).toBeLessThan(170);
    expect(code).toMatch(/^`src\/.*….*index\.ts`$/);
  });

  it('neutralises prose that quotes markup', () => {
    const text = plainText('<b>@octocat</b> see #12, https://evil.example [x](y) it\'s');
    expect(text).not.toMatch(/[<>[\]()']/);
    expect(text).not.toContain('@octocat');
    expect(text).not.toContain('#12');
    expect(text).not.toContain('://');
    expect(text).toContain('it&#39;s');
  });
});

describe('honest limits', () => {
  it('does not say nothing needs attention when files are missing from the list', () => {
    const pr = pull({ filesTruncated: true, files: [file('README.md', 1, 1)] });
    const quiet: PrReport = { signals: [], changed: pr.files, impacted: [], impactKnown: true };
    const markdown = renderReportMarkdown(pr, quiet);
    expect(markdown).not.toContain('nothing needs attention');
    expect(markdown).toContain('nothing found in the files that were checked');
    expect(markdown).toContain('imports the listed ones');
  });

  it('says impact is unknown for languages it cannot read', () => {
    const graph = createGraph([{ from: 'web/a.ts', to: 'web/b.ts' }]);
    const render = (...paths: string[]): string => {
      const pr = pull({ files: paths.map((path) => file(path)) });
      return renderReportMarkdown(pr, analyzePullRequest(pr, graph));
    };
    const goOnly = render('pkg/server.go');
    expect(goOnly).toContain('changes 1 file. Impact is unknown for 1 changed file in languages whose imports RepoCity cannot read.');
    expect(goOnly).not.toContain('No other');
    expect(render('pkg/server.go', 'ui/App.vue', 'web/b.ts'))
      .toContain('1 other file depends on them, directly or indirectly. Impact is unknown for 2 changed files');
    expect(render('web/b.ts')).not.toContain('Impact is unknown');
    expect(render('web/b.ts')).toContain('importers in Vue, Svelte or other files are not listed');
  });

  it('renders very deep and very long paths within limits', () => {
    const pr = pull({ files: [file(`src/${'d/'.repeat(2000)}end.ts`, 300)] });
    const markdown = renderReportMarkdown(pr, analyzePullRequest(pr, null));
    expect(markdown.length).toBeLessThan(3000);
    expect(markdown).toContain('end.ts`');
  });
});

describe('report', () => {
  it('leads with what needs attention', () => {
    const pr = pull({ body: '', files: [file('src/a.ts', 300), file('Dockerfile', 1)] });
    const lines = renderReportMarkdown(pr, analyzePullRequest(pr, null)).split('\n').filter((line) => line !== '');
    expect(lines[1]).toBe('**RepoCity:** 2 things to check, 1 note');
    expect(lines[2]).toContain('Impact on other files is unknown');
    expect(lines[3]).toMatch(/^- \*\*Check: Description is empty/);
    expect(lines.findIndex((line) => line.includes('Note: Worth a closer look')))
      .toBeLessThan(lines.findIndex((line) => line.includes('Other checks (3)')));
  });

  it('says so when nothing needs attention', () => {
    const pr = pull({ title: 'Fix typo', files: [file('README.md', 1, 1)] });
    const markdown = renderReportMarkdown(pr, analyzePullRequest(pr, createGraph([])));
    expect(markdown).toContain('**RepoCity:** nothing needs attention');
    expect(markdown).toContain('No other JavaScript, TypeScript or Python file was found that imports them.');
    expect(markdown).not.toContain('Impacted files');
  });

  it('drops the rename caveat when the old path is known', () => {
    const pr = pull({ files: [{ ...file('src/new.ts', 1, 1, 'renamed'), previousPath: 'src/old.ts' }] });
    const markdown = renderReportMarkdown(pr, analyzePullRequest(pr, createGraph([{ from: 'src/app.ts', to: 'src/old.ts' }])));
    expect(markdown).toContain('- `src/app.ts` direct');
    expect(markdown).not.toContain('old path');
  });

  it('keeps a hostile old path inside code', () => {
    const previousPath = '.github/workflows/`@octocat` </details>\n# x.yml';
    const pr = pull({ files: [{ ...file('attic/x.yml', 0, 0, 'renamed'), previousPath }] });
    const markdown = renderReportMarkdown(pr, analyzePullRequest(pr, null));
    expect(markdown).toContain('@octocat');
    expect(outsideCode(markdown)).not.toContain('@octocat');
    expect(outsideCode(markdown).match(/<\/details>/g)).toHaveLength(1);
    expect(markdown).not.toContain('\n# x');
  });

  it('discloses truncated file lists, renames and caller notes', () => {
    const pr = pull({ filesTruncated: true, files: [file('src/a.ts', 1, 1, 'renamed')] });
    const markdown = renderReportMarkdown(pr, analyzePullRequest(pr, createGraph([])), ['The map read 5 of 9 source files.']);
    expect(markdown).toContain('changes at least 1 file.');
    expect(markdown).toContain('old path of every renamed file');
    expect(markdown).toContain('The map read 5 of 9 source files.');
  });

  it('links to the city on one line, and only when given an address', () => {
    const pr = pull();
    const report = analyzePullRequest(pr, null);
    expect(renderReportMarkdown(pr, report)).not.toContain('See this change');
    expect(renderReportMarkdown(pr, report, [], 'https://city.example/#/acme/app/pull/7').split('\n'))
      .toContain('[See this change in the city](<https://city.example/#/acme/app/pull/7>)');
    expect(renderReportMarkdown(pr, report, [], 'https://city.example/>) @octocat\n# x'))
      .toContain('(<https://city.example/%3E)%20@octocat%0A#%20x>)');
  });

  it('counts impacted files it does not list', () => {
    const pr = pull({ files: [file('src/a.ts')] });
    const graph = createGraph(Array.from({ length: 250 }, (_, i) => ({ from: `src/user${i}.ts`, to: 'src/a.ts' })));
    const markdown = renderReportMarkdown(pr, analyzePullRequest(pr, graph));
    expect(markdown).toContain('<summary>Impacted files (250)</summary>');
    expect(markdown).toContain('- and 150 more');
  });

  it('stays under the limit with the worst possible input', () => {
    const worst = '`'.repeat(5000);
    const evidence = Array.from({ length: 500 }, () => worst);
    const report: PrReport = {
      signals: (['description', 'tests', 'scope', 'size', 'sensitive', 'generated'] as const)
        .map((id) => ({ id, level: 'warn', title: '<'.repeat(9000), detail: '<'.repeat(9000), evidence })),
      changed: [file(worst)],
      impacted: Array.from({ length: 5000 }, (_, i) => ({ path: `${i}${worst}`, distance: 1 })),
      impactKnown: true,
    };
    const markdown = renderReportMarkdown(pull({ title: worst }), report, evidence, `https://city.example/${'<'.repeat(500)}`);
    expect(markdown.length).toBeLessThanOrEqual(MAX_REPORT_CHARS);
    expect(markdown).toMatch(/- and 4,\d{3} more\n\n<\/details>/);
  });
});
