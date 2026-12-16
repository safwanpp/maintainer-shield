import { describe, it, expect } from 'vitest';
import { getOctokit } from '@actions/github';
import { applyVerdict, describeDryRun } from '../src/apply.js';
import { COMMENT_MARKER, buildContributorComment, buildResolvedComment, loadConfig, parseEvent, type Result } from '../src/index.js';

const ME = 'github-actions[bot]';
const ISSUE = '/repos/acme/widget/issues/7';
const config = loadConfig('dry_run: false');

const result = (verdict: Result['verdict'], over: Partial<Result> = {}): Result => ({
  score: { ok: 0, review: 40, low_effort: 70 }[verdict],
  verdict,
  signals: verdict === 'ok' ? [] : [{ id: 'no_tests', points: 40, detail: 'd', fix: 'Add tests.' }],
  ...over,
});

const event = parseEvent('pull_request_target', {
  action: 'opened',
  repository: { name: 'widget', owner: { login: 'acme' }, default_branch: 'main' },
  pull_request: {
    number: 7, title: 't', body: 'b', user: { login: 'alice', type: 'User' },
    author_association: 'NONE', changed_files: 1, base: { ref: 'main' }, head: { sha: 'h' },
  },
})!;

interface LabelEvent { event: string; label: { name: string }; actor: { login: string } | null }
interface Comment { id: number; body: string; user: { login: string } }

/** A small in-memory issue behind the real Octokit client. `fail` lists "METHOD /path" prefixes that return 403. */
function fakeIssue(start: { labels?: string[]; events?: LabelEvent[]; comments?: Comment[]; fail?: string[] } = {}) {
  const state = { labels: [...(start.labels ?? [])], events: [...(start.events ?? [])], comments: [...(start.comments ?? [])] };
  const writes: string[] = [];
  const fetch = async (url: string, init: { method?: string; body?: string }) => {
    const method = init.method ?? 'GET';
    const path = decodeURIComponent(new URL(url).pathname);
    const body = init.body ? JSON.parse(init.body) : undefined;
    const reply = (data: unknown, status = 200) => {
      const r = new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
      Object.defineProperty(r, 'url', { value: url });
      return r;
    };
    if (start.fail?.some((f) => `${method} ${path}`.startsWith(f))) return reply({ message: 'no' }, 403);
    if (path === '/graphql') return reply({ data: { viewer: { login: ME } } });
    if (method !== 'GET') writes.push(`${method} ${path}`);
    if (path === `${ISSUE}/labels`) {
      if (method === 'POST') state.labels.push(...body.labels);
      return reply(state.labels.map((name) => ({ name })));
    }
    if (path.startsWith(`${ISSUE}/labels/`) && method === 'DELETE') {
      state.labels = state.labels.filter((l) => l !== path.slice(`${ISSUE}/labels/`.length));
      return reply([]);
    }
    if (path === `${ISSUE}/events`) return reply(state.events);
    if (path === `${ISSUE}/comments`) {
      if (method === 'POST') state.comments.push({ id: 100 + state.comments.length, body: body.body, user: { login: ME } });
      return reply(state.comments);
    }
    const id = Number(path.match(/\/issues\/comments\/(\d+)$/)?.[1]);
    const comment = state.comments.find((c) => c.id === id);
    if (comment && method === 'PATCH') comment.body = body.body;
    return comment ? reply(comment) : reply({ message: 'Not Found' }, 404);
  };
  return { octokit: getOctokit('token', { request: { fetch } }), state, writes };
}

const labelEvent = (kind: 'labeled' | 'unlabeled', name: string, login: string): LabelEvent => ({
  event: kind, label: { name }, actor: { login },
});
const ask = buildContributorComment(result('review'), 'pr')!;

describe('applyVerdict labels', () => {
  it.each([['review', 'needs-human-review'], ['low_effort', 'low-effort']] as const)('labels a %s verdict', async (verdict, label) => {
    const gh = fakeIssue({ labels: ['bug'] });
    await applyVerdict(gh.octokit, event, result(verdict), config);
    expect(gh.state.labels).toEqual(['bug', label]);
  });

  it('swaps its own label when the verdict changes', async () => {
    const gh = fakeIssue({ labels: ['low-effort'], events: [labelEvent('labeled', 'low-effort', ME)] });
    await applyVerdict(gh.octokit, event, result('review'), config);
    expect(gh.state.labels).toEqual(['needs-human-review']);
  });

  it('removes its own label once the verdict is ok', async () => {
    const gh = fakeIssue({ labels: ['bug', 'low-effort'], events: [labelEvent('labeled', 'low-effort', ME)] });
    await applyVerdict(gh.octokit, event, result('ok'), config);
    expect(gh.state.labels).toEqual(['bug']);
  });

  it('keeps a label that a person added', async () => {
    const gh = fakeIssue({ labels: ['needs-human-review'], events: [labelEvent('labeled', 'needs-human-review', 'maint')] });
    await applyVerdict(gh.octokit, event, result('ok'), config);
    expect(gh.state.labels).toEqual(['needs-human-review']);
  });

  it('stays out entirely after a person removed either label', async () => {
    const gh = fakeIssue({ events: [labelEvent('labeled', 'needs-human-review', ME), labelEvent('unlabeled', 'needs-human-review', 'maint')] });
    await applyVerdict(gh.octokit, event, result('low_effort'), config);
    expect(gh.writes).toEqual([]);
  });

  it('labels again after removing its own label earlier', async () => {
    const gh = fakeIssue({ events: [labelEvent('labeled', 'low-effort', ME), labelEvent('unlabeled', 'low-effort', ME)] });
    await applyVerdict(gh.octokit, event, result('low_effort'), config);
    expect(gh.state.labels).toEqual(['low-effort']);
  });

  it('compares label names regardless of case', async () => {
    const gh = fakeIssue({ labels: ['Low-Effort'], comments: [{ id: 1, body: ask, user: { login: ME } }] });
    await applyVerdict(gh.octokit, event, result('low_effort'), config);
    expect(gh.writes).toEqual([]);
  });
});

describe('applyVerdict comment', () => {
  it('posts one comment and changes nothing on an identical second run', async () => {
    const gh = fakeIssue();
    await applyVerdict(gh.octokit, event, result('review'), config);
    expect(gh.state.comments.map((c) => c.body)).toEqual([ask]);
    gh.writes.length = 0;
    await applyVerdict(gh.octokit, event, result('review'), config);
    expect(gh.writes).toEqual([]);
  });

  it('updates its comment in place when the advice changes', async () => {
    const gh = fakeIssue({ comments: [{ id: 1, body: `${COMMENT_MARKER}\nold`, user: { login: ME } }] });
    await applyVerdict(gh.octokit, event, result('review'), config);
    expect(gh.state.comments).toEqual([{ id: 1, body: ask, user: { login: ME } }]);
  });

  it('turns its comment into a thank-you once everything is fixed', async () => {
    const gh = fakeIssue({ comments: [{ id: 1, body: ask, user: { login: ME } }] });
    await applyVerdict(gh.octokit, event, result('ok'), config);
    expect(gh.state.comments.map((c) => c.body)).toEqual([buildResolvedComment()]);
  });

  it('does not comment on a contribution that was fine from the start', async () => {
    const gh = fakeIssue();
    await applyVerdict(gh.octokit, event, result('ok'), config);
    expect(gh.writes).toEqual([]);
  });

  it('never edits someone else’s comment, even with the marker in it', async () => {
    const spoof = { id: 1, body: `${COMMENT_MARKER}\nmine`, user: { login: 'alice' } };
    const gh = fakeIssue({ comments: [spoof] });
    await applyVerdict(gh.octokit, event, result('review'), config);
    expect(gh.state.comments).toHaveLength(2);
    expect(gh.state.comments[0].body).toBe(`${COMMENT_MARKER}\nmine`);
  });
});

describe('applyVerdict limits', () => {
  it('makes no requests for skipped authors', async () => {
    const gh = fakeIssue({ fail: ['GET', 'POST'] });
    expect(await applyVerdict(gh.octokit, event, result('ok', { skipped: 'trusted' }), config)).toEqual([]);
  });

  it('refuses to write in dry-run mode', async () => {
    const gh = fakeIssue();
    await expect(applyVerdict(gh.octokit, event, result('review'), loadConfig())).rejects.toThrow(/dry_run/);
    expect(gh.writes).toEqual([]);
  });

  it('still comments when labelling fails, and names the missing permission', async () => {
    const gh = fakeIssue({ fail: [`POST ${ISSUE}/labels`] });
    await expect(applyVerdict(gh.octokit, event, result('review'), config)).rejects.toThrow(/labels \(status 403\).*pull-requests: write/);
    expect(gh.state.comments).toHaveLength(1);
  });
});

describe('describeDryRun', () => {
  it('shows the label and the exact comment', () => {
    const text = describeDryRun(result('review'), 'pr', config);
    expect(text).toContain('needs-human-review');
    expect(text).toContain('Add tests.');
  });
  it('says when nothing would happen', () => {
    expect(describeDryRun(result('ok'), 'pr', config)).toMatch(/no label or comment/);
  });
});
