import { describe, it, expect } from 'vitest';
import { evaluate, loadConfig, buildContributorComment, type Contribution } from '../src/index.js';

const base = (over: Partial<Contribution> = {}): Contribution => ({
  kind: 'pr',
  title: 'Fix off-by-one in pagination',
  body: 'Fixes #12. The last page was skipped when total % size === 0. Added a regression test.',
  author: { login: 'alice', accountAgeDays: 900, priorMergedPrs: 0, association: 'CONTRIBUTOR' },
  changedFiles: [
    { path: 'src/paginate.ts', additions: 6, deletions: 2 },
    { path: 'tests/paginate.test.ts', additions: 20, deletions: 0 },
  ],
  ciPassed: true,
  linkedIssues: [12],
  ...over,
});

const ids = (c: Contribution, cfg = loadConfig()) => evaluate(c, cfg).signals.map((s) => s.id);

describe('good contribution', () => {
  it('scores ok and gets no comment', () => {
    const r = evaluate(base());
    expect(r.verdict).toBe('ok');
    expect(buildContributorComment(r, 'pr')).toBeNull();
  });
});

describe('signals', () => {
  it('empty_body fires on empty description', () => {
    expect(ids(base({ body: '' }))).toContain('empty_body');
    expect(ids(base())).not.toContain('empty_body');
  });

  it('template_unfilled fires when template is untouched', () => {
    const template = '## Summary\n## Why\n## How tested\n- [ ] Tests added\n- [ ] Docs updated';
    expect(ids(base({ body: template, templateBody: template }))).toContain('template_unfilled');
    const filled = template + '\nFixed pagination bug when total divides evenly. Tested manually and with new unit test.';
    expect(ids(base({ body: filled, templateBody: template }))).not.toContain('template_unfilled');
  });

  it('boilerplate_phrases fires on stock phrasing', () => {
    const body = 'Certainly! Here is a comprehensive overview of the change. Let me know if you need anything else.';
    expect(ids(base({ body }))).toContain('boilerplate_phrases');
    expect(ids(base())).not.toContain('boilerplate_phrases');
  });

  it('hallucinated_paths fires for nonexistent files, not for touched or real ones', () => {
    const repoFiles = new Set(['src/paginate.ts', 'README.md']);
    const bad = base({ body: 'Updated `src/utils/magic.ts` to handle this.', repoFiles });
    expect(ids(bad)).toContain('hallucinated_paths');
    const real = base({ body: 'Updated `src/paginate.ts` to handle this.', repoFiles });
    expect(ids(real)).not.toContain('hallucinated_paths');
  });

  it('no_tests fires for big code changes without tests', () => {
    const c = base({ changedFiles: [{ path: 'src/a.ts', additions: 120, deletions: 0 }] });
    expect(ids(c)).toContain('no_tests');
    expect(ids(base())).not.toContain('no_tests');
  });

  it('ci_failing fires only when CI is explicitly false', () => {
    expect(ids(base({ ciPassed: false }))).toContain('ci_failing');
    expect(ids(base({ ciPassed: null }))).not.toContain('ci_failing');
  });

  it('prior_merged_prs reduces the score', () => {
    const a = evaluate(base({ body: '', author: { login: 'x', priorMergedPrs: 0, association: 'CONTRIBUTOR' } })).score;
    const b = evaluate(base({ body: '', author: { login: 'x', priorMergedPrs: 5, association: 'CONTRIBUTOR' } })).score;
    expect(b).toBeLessThan(a);
  });
});

describe('verdicts', () => {
  const sloppy = base({
    body: '',
    author: { login: 'newbie', accountAgeDays: 2, association: 'FIRST_TIME_CONTRIBUTOR' },
    changedFiles: [{ path: 'src/big.ts', additions: 900, deletions: 10 }],
    ciPassed: false,
    linkedIssues: [],
  });

  it('flags a clearly low-effort PR as low_effort and produces a polite comment', () => {
    const r = evaluate(sloppy);
    expect(r.verdict).toBe('low_effort');
    const comment = buildContributorComment(r, 'pr')!;
    expect(comment).toContain('<!-- maintainer-shield -->');
    expect(comment).toContain('not a judgement');
  });

  it('never scores maintainers', () => {
    const r = evaluate({ ...sloppy, author: { login: 'maint', association: 'MEMBER' } });
    expect(r.verdict).toBe('ok');
    expect(r.skipped).toBeDefined();
  });

  it('never scores allowlisted logins', () => {
    const cfg = loadConfig('allowlist: [newbie]');
    expect(evaluate(sloppy, cfg).verdict).toBe('ok');
  });

  it('config defaults are safe', () => {
    const cfg = loadConfig();
    expect(cfg.dry_run).toBe(true);
    expect(cfg.auto_close).toBe(false);
  });

  it('weight overrides apply', () => {
    const cfg = loadConfig('weights:\n  empty_body: 0');
    const s = evaluate(base({ body: '' }), cfg).signals.find((x) => x.id === 'empty_body');
    expect(s?.points).toBe(0);
  });
});
