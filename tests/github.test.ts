import { describe, it, expect } from 'vitest';
import { getOctokit } from '@actions/github';
import { buildContribution, fetchConfigText, parseEvent, type ShieldEvent } from '../src/github.js';
import { evaluate, loadConfig } from '../src/index.js';

/** Path (without query) -> JSON body, or a number for an error status. Unlisted paths are 404. */
type Routes = Record<string, unknown>;

const R = '/repos/acme/widget';
const SECRET = 'contributor-words';
const b64 = (s: string) => Buffer.from(s).toString('base64');

/** The real Octokit client over a fake network. */
function fakeGitHub(routes: Routes) {
  const calls: { method: string; path: string; query: URLSearchParams }[] = [];
  const fetch = async (url: string, init: { method?: string }) => {
    const u = new URL(url);
    const path = decodeURIComponent(u.pathname);
    calls.push({ method: init.method ?? 'GET', path, query: u.searchParams });
    const hit = routes[path] ?? 404;
    const status = typeof hit === 'number' ? hit : 200;
    const body = typeof hit === 'number' ? { message: `${SECRET} ${hit}` } : hit;
    const response = new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
    // A real fetch sets this, and Octokit's pagination reads it.
    Object.defineProperty(response, 'url', { value: url });
    return response;
  };
  return { octokit: getOctokit('token', { request: { fetch } }), calls };
}

const prPayload = (over: Record<string, unknown> = {}) => ({
  action: 'opened',
  repository: { name: 'widget', owner: { login: 'acme' }, default_branch: 'main' },
  pull_request: {
    number: 7,
    title: 'Fix paging',
    body: 'Fixes #12.\r\nUpdated `src/new.ts`.',
    user: { login: 'alice', type: 'User' },
    author_association: 'NONE',
    changed_files: 2,
    base: { ref: 'release/1.x' },
    head: { sha: 'headsha' },
    ...over,
  },
});

const issuePayload = (over: Record<string, unknown> = {}) => ({
  action: 'opened',
  repository: { name: 'widget', owner: { login: 'acme' }, default_branch: 'main' },
  issue: {
    number: 8,
    title: 'Broken',
    body: '## Steps\r\n## Expected\r\n## Version',
    user: { login: 'alice', type: 'User' },
    author_association: 'NONE',
    ...over,
  },
});

const prRoutes = (over: Routes = {}): Routes => ({
  [`${R}/collaborators/alice/permission`]: { permission: 'read' },
  '/users/alice': { created_at: '2026-12-01T00:00:00Z' },
  '/search/issues': { total_count: 4, incomplete_results: false, items: [] },
  [`${R}/pulls/7/files`]: [
    { filename: 'src/new.ts', additions: 5, deletions: 0 },
    { filename: 'src/old.ts', additions: 1, deletions: 2 },
  ],
  [`${R}/git/trees/release/1.x`]: {
    truncated: false,
    tree: [
      { path: 'src', type: 'tree', sha: 't1' },
      { path: 'src/old.ts', type: 'blob', sha: 'b1' },
      { path: '.github/PULL_REQUEST_TEMPLATE.md', type: 'blob', sha: 'tpl' },
    ],
  },
  [`${R}/git/blobs/tpl`]: { encoding: 'base64', content: b64('Fixes #12.\r\n## Why') },
  [`${R}/commits/headsha/check-runs`]: {
    total_count: 1,
    check_runs: [{ name: 'test', status: 'completed', conclusion: 'failure', details_url: null }],
  },
  [`${R}/commits/headsha/status`]: { state: 'pending', total_count: 0, statuses: [] },
  ...over,
});

const prEvent = (over: Record<string, unknown> = {}) =>
  parseEvent('pull_request_target', prPayload(over)) as ShieldEvent;
const issueEvent = (over: Record<string, unknown> = {}) =>
  parseEvent('issues', issuePayload(over)) as ShieldEvent;

async function build(event: ShieldEvent, routes: Routes, config = loadConfig()) {
  const { octokit, calls } = fakeGitHub(routes);
  const warnings: string[] = [];
  const contribution = await buildContribution(octokit, event, config, {
    now: new Date('2026-12-16T12:00:00Z'),
    warn: (m) => warnings.push(m),
  });
  return { contribution, calls, warnings };
}

describe('parseEvent', () => {
  it('accepts the supported PR and issue actions', () => {
    for (const action of ['opened', 'edited', 'synchronize']) {
      expect(parseEvent('pull_request_target', { ...prPayload(), action })?.kind).toBe('pr');
    }
    expect(parseEvent('issues', issuePayload())?.kind).toBe('issue');
  });
  it('returns null for anything else', () => {
    expect(parseEvent('push', {})).toBeNull();
    expect(parseEvent('pull_request_target', { ...prPayload(), action: 'closed' })).toBeNull();
    expect(parseEvent('issues', { ...issuePayload(), action: 'edited' })).toBeNull();
  });
  it('ignores edits to a PR that is already merged or closed', () => {
    const payload = { ...prPayload({ state: 'closed' }), action: 'edited' };
    expect(parseEvent('pull_request_target', payload)).toBeNull();
  });
  it('survives a null body and a deleted author', () => {
    const e = prEvent({ body: null, user: null });
    expect(e.body).toBe('');
    expect(e.author.login).toBe('ghost');
  });
});

describe('buildContribution for a PR', () => {
  it('fills in every field', async () => {
    const { contribution, warnings } = await build(prEvent(), prRoutes());
    expect(contribution).toEqual({
      kind: 'pr',
      title: 'Fix paging',
      body: 'Fixes #12.\nUpdated `src/new.ts`.',
      author: { login: 'alice', isBot: false, association: 'NONE', accountAgeDays: 15, priorMergedPrs: 4 },
      changedFiles: [
        { path: 'src/new.ts', additions: 5, deletions: 0 },
        { path: 'src/old.ts', additions: 1, deletions: 2 },
      ],
      repoFiles: new Set(['src/old.ts', '.github/PULL_REQUEST_TEMPLATE.md']),
      templateBody: 'Fixes #12.\n## Why',
      ciPassed: false,
      linkedIssues: [12],
    });
    expect(warnings).toEqual([]);
  });

  it('only reads, and counts merged PRs in this repo only', async () => {
    const { calls } = await build(prEvent(), prRoutes());
    expect(new Set(calls.map((c) => c.method))).toEqual(new Set(['GET']));
    const search = calls.find((c) => c.path === '/search/issues')!;
    expect(search.query.get('q')).toBe('repo:acme/widget is:pr is:merged author:alice');
  });

  it('treats write access as COLLABORATOR and skips the remaining fetches', async () => {
    const routes = prRoutes({ [`${R}/collaborators/alice/permission`]: { permission: 'write' } });
    const { contribution, calls } = await build(prEvent(), routes);
    expect(contribution.author.association).toBe('COLLABORATOR');
    expect(evaluate(contribution).skipped).toBeDefined();
    expect(calls).toHaveLength(1);
  });

  it('makes no requests for authors already trusted or allowlisted', async () => {
    const member = await build(prEvent({ author_association: 'MEMBER' }), prRoutes());
    expect(member.calls).toEqual([]);
    const allowed = await build(prEvent(), prRoutes(), loadConfig('allowlist: [alice]'));
    expect(allowed.calls).toEqual([]);
  });

  it('leaves fields unknown when fetches fail, without logging contributor text', async () => {
    const failing = Object.fromEntries(Object.keys(prRoutes()).map((k) => [k, 500]));
    const { contribution, warnings } = await build(prEvent({ body: SECRET }), failing);
    expect(contribution).toEqual({
      kind: 'pr',
      title: 'Fix paging',
      body: SECRET,
      author: { login: 'alice', isBot: false, association: 'NONE' },
      linkedIssues: [],
    });
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings.join('\n')).toContain('500');
    expect(warnings.join('\n')).not.toContain(SECRET);
  });

  it('does not call new files hallucinated when the changed-file list is missing', async () => {
    const { contribution } = await build(prEvent(), prRoutes({ [`${R}/pulls/7/files`]: 500 }));
    expect(evaluate(contribution).signals.map((s) => s.id)).not.toContain('hallucinated_paths');
  });

  it('treats an incomplete changed-file list as unknown', async () => {
    const { contribution, warnings } = await build(prEvent({ changed_files: 3001 }), prRoutes());
    expect(contribution.changedFiles).toBeUndefined();
    expect(warnings).toHaveLength(1);
  });

  it('treats a truncated repo tree as unknown', async () => {
    const tree = { truncated: true, tree: [{ path: 'a.ts', type: 'blob', sha: 'x' }] };
    const { contribution } = await build(prEvent(), prRoutes({ [`${R}/git/trees/release/1.x`]: tree }));
    expect(contribution.repoFiles).toBeUndefined();
  });

  it('does not look up a deleted author', async () => {
    const { contribution, calls } = await build(prEvent({ user: null, body: null }), prRoutes());
    expect(contribution.author.accountAgeDays).toBeUndefined();
    expect(calls.some((c) => c.path.includes('ghost') || c.path === '/search/issues')).toBe(false);
  });
});

describe('buildContribution for an issue', () => {
  it('uses the default branch and the closest markdown template, and fetches nothing PR-only', async () => {
    const { contribution, calls } = await build(issueEvent(), {
      ...prRoutes(),
      [`${R}/git/trees/main`]: {
        truncated: false,
        tree: [
          { path: '.github/ISSUE_TEMPLATE/bug.md', type: 'blob', sha: 'bug' },
          { path: '.github/ISSUE_TEMPLATE/feature.md', type: 'blob', sha: 'feature' },
          { path: '.github/ISSUE_TEMPLATE/form.yml', type: 'blob', sha: 'form' },
        ],
      },
      [`${R}/git/blobs/bug`]: { encoding: 'base64', content: b64('---\nname: Bug\n---\n## Steps\n## Expected\n## Version') },
      [`${R}/git/blobs/feature`]: { encoding: 'base64', content: b64('---\nname: Idea\n---\n## Problem') },
    });
    expect(contribution.templateBody).toBe('## Steps\n## Expected\n## Version');
    expect(evaluate(contribution).signals.map((s) => s.id)).toContain('template_unfilled');
    expect(contribution).not.toHaveProperty('changedFiles');
    expect(contribution).not.toHaveProperty('linkedIssues');
    expect(calls.some((c) => /pulls|commits|blobs\/form/.test(c.path))).toBe(false);
  });
});

describe('fetchConfigText', () => {
  const path = `${R}/contents/.shield.yml`;
  it('reads the config from the base branch', async () => {
    const { octokit, calls } = fakeGitHub({ [path]: { type: 'file', encoding: 'base64', content: b64('dry_run: false') } });
    expect(await fetchConfigText(octokit, prEvent(), '.shield.yml')).toBe('dry_run: false');
    expect(calls[0].query.get('ref')).toBe('release/1.x');
  });
  it('returns undefined when there is no config file', async () => {
    expect(await fetchConfigText(fakeGitHub({}).octokit, prEvent(), '.shield.yml')).toBeUndefined();
  });
  it('throws on other errors rather than silently ignoring the config', async () => {
    const { octokit } = fakeGitHub({ [path]: 500 });
    await expect(fetchConfigText(octokit, prEvent(), '.shield.yml')).rejects.toThrow();
  });
});
