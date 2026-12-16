import { describe, it, expect } from 'vitest';
import { parseLinkedIssues, pickTemplate, stripFrontMatter, summarizeCi, type CheckRun } from '../src/parse.js';

describe('stripFrontMatter', () => {
  it('removes leading YAML front matter', () => {
    expect(stripFrontMatter('---\nname: Bug\nabout: x\n---\n\n## Steps\n')).toBe('\n## Steps\n');
  });
  it('handles CRLF', () => {
    expect(stripFrontMatter('---\r\nname: Bug\r\n---\r\n## Steps')).toBe('## Steps');
  });
  it('leaves a horizontal rule later in the text alone', () => {
    const text = '## A\n---\n## B\n---\n';
    expect(stripFrontMatter(text)).toBe(text);
  });
});

describe('pickTemplate', () => {
  const bug = '## Steps\n## Expected\n## Version';
  const feature = '## Problem\n## Proposal\n## Alternatives';
  it('picks the template sharing the most lines with the body', () => {
    expect(pickTemplate([bug, feature], '## Problem\nslow\n## Proposal\ncache')).toBe(feature);
  });
  it('breaks ties by the share of the template that matches', () => {
    const longer = `${bug}\n## Logs\n## Config`;
    expect(pickTemplate([longer, bug], bug)).toBe(bug);
  });
  it('returns undefined when nothing matches', () => {
    expect(pickTemplate([bug, feature], 'It broke.')).toBeUndefined();
    expect(pickTemplate([], bug)).toBeUndefined();
  });
});

describe('parseLinkedIssues', () => {
  const parse = (body: string) => parseLinkedIssues(body, 'acme', 'widget');
  it('reads closing keywords in their usual forms', () => {
    expect(parse('Fixes #1, closes: #2\nResolved Acme/Widget#3')).toEqual([1, 2, 3]);
    expect(parse('close https://github.com/acme/widget/issues/4')).toEqual([4]);
  });
  it('removes duplicates', () => {
    expect(parse('Fixes #1. Fixes #1.')).toEqual([1]);
  });
  it('ignores other repos, plain mentions and words that merely end in a keyword', () => {
    expect(parse('Fixes other/repo#5, see #6, prefixes #7')).toEqual([]);
    expect(parse('Fixes https://github.com/other/repo/issues/8')).toEqual([]);
  });
  it('ignores HTML comments left over from a template', () => {
    expect(parse('<!-- e.g.\nFixes #123 -->\nSome change')).toEqual([]);
  });
});

describe('summarizeCi', () => {
  const run = (over: Partial<CheckRun> = {}): CheckRun => ({
    name: 'test',
    status: 'completed',
    conclusion: 'success',
    details_url: 'https://github.com/acme/widget/actions/runs/1/job/10',
    ...over,
  });
  it('is true when everything passed', () => {
    expect(summarizeCi([run(), run({ conclusion: 'skipped' })], [{ state: 'success' }])).toBe(true);
  });
  it('is false on any failure, even with others pending', () => {
    expect(summarizeCi([run({ conclusion: 'failure' }), run({ status: 'queued', conclusion: null })], [])).toBe(false);
    expect(summarizeCi([run({ conclusion: 'timed_out' })], [])).toBe(false);
    expect(summarizeCi([run()], [{ state: 'failure' }])).toBe(false);
  });
  it('is null when pending or when there are no checks', () => {
    expect(summarizeCi([run(), run({ status: 'in_progress', conclusion: null })], [])).toBeNull();
    expect(summarizeCi([run()], [{ state: 'pending' }])).toBeNull();
    expect(summarizeCi([], [])).toBeNull();
  });
  it('is null when workflows await approval or were cancelled', () => {
    expect(summarizeCi([run({ conclusion: 'action_required' })], [])).toBeNull();
    expect(summarizeCi([run({ conclusion: 'cancelled' })], [])).toBeNull();
  });
  it('ignores its own check, including earlier runs of it', () => {
    const own = run({ name: 'shield', status: 'in_progress', conclusion: null, details_url: 'https://github.com/acme/widget/actions/runs/99/job/5' });
    const earlier = run({ name: 'shield', conclusion: 'failure' });
    expect(summarizeCi([own, earlier, run()], [], 99)).toBe(true);
  });
});
