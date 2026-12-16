import type { getOctokit } from '@actions/github';
import { evaluate } from './score.js';
import { parseLinkedIssues, pickTemplate, stripFrontMatter, summarizeCi } from './parse.js';
import type { AuthorAssociation, ChangedFile, Config, Contribution } from './types.js';

export type Octokit = ReturnType<typeof getOctokit>;

/** The parts of a webhook payload we use. Anything from the contributor is untrusted text. */
export interface ShieldEvent {
  kind: 'pr' | 'issue';
  owner: string;
  repo: string;
  number: number;
  title: string;
  body: string;
  author: { login: string; isBot: boolean; association?: AuthorAssociation; deleted: boolean };
  /** Branch that config, templates and the file list are read from. Never the PR's own branch. */
  baseRef: string;
  /** PR only */
  headSha?: string;
  changedFileCount?: number;
}

export interface BuildOptions {
  /** Workflow run id of this Action, so its own check is not counted as CI. */
  ownRunId?: number;
  now?: Date;
  warn?: (message: string) => void;
}

const PR_ACTIONS = new Set(['opened', 'edited', 'synchronize']);
const ISSUE_ACTIONS = new Set(['opened']);
const PR_TEMPLATE = /^(\.github\/|docs\/)?pull_request_template(\.(md|txt)|\/[^/]+\.md)?$/i;
const ISSUE_TEMPLATE = /^(\.github\/|docs\/)?issue_template(\.md|\/[^/]+\.md)?$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

const toLf = (text: string) => text.replace(/\r\n/g, '\n');
const statusOf = (e: unknown) => (e as { status?: number } | null)?.status;

/** Returns null for events and actions we do not handle, and for closed items. */
export function parseEvent(name: string, payload: any): ShieldEvent | null {
  const isPr = name === 'pull_request_target' && PR_ACTIONS.has(payload.action);
  const isIssue = name === 'issues' && ISSUE_ACTIONS.has(payload.action);
  if (!isPr && !isIssue) return null;

  const item = isPr ? payload.pull_request : payload.issue;
  if (item.state === 'closed') return null; // merged or closed PRs can still be edited
  const common = {
    owner: payload.repository.owner.login,
    repo: payload.repository.name,
    number: item.number,
    title: item.title ?? '',
    body: toLf(item.body ?? ''),
    author: {
      login: item.user?.login ?? 'ghost',
      isBot: item.user?.type === 'Bot',
      association: item.author_association,
      deleted: !item.user,
    },
  };
  if (isIssue) return { kind: 'issue', ...common, baseRef: payload.repository.default_branch };
  return {
    kind: 'pr',
    ...common,
    baseRef: item.base.ref,
    headSha: item.head.sha,
    changedFileCount: item.changed_files,
  };
}

/** Config text from the base branch, or undefined if the repo has none. Other errors throw. */
export async function fetchConfigText(
  octokit: Octokit,
  event: ShieldEvent,
  path: string,
): Promise<string | undefined> {
  const { owner, repo, baseRef } = event;
  try {
    const { data } = await octokit.rest.repos.getContent({ owner, repo, path, ref: baseRef });
    if (Array.isArray(data) || data.type !== 'file') throw new Error(`${path} is not a file`);
    return Buffer.from(data.content, 'base64').toString('utf8');
  } catch (e) {
    if (statusOf(e) === 404) return undefined;
    throw e;
  }
}

/**
 * Builds the plain-data Contribution the core scores. Read-only.
 * Anything that cannot be fetched completely stays undefined, so no signal fires on missing data.
 */
export async function buildContribution(
  octokit: Octokit,
  event: ShieldEvent,
  config: Config,
  opts: BuildOptions = {},
): Promise<Contribution> {
  const { owner, repo } = event;
  const { login, isBot, association, deleted } = event.author;
  const warn = opts.warn ?? (() => {});
  const isPr = event.kind === 'pr';

  const contribution: Contribution = {
    kind: event.kind,
    title: event.title,
    body: event.body,
    author: { login, isBot, association },
  };
  const isSkipped = () => evaluate(contribution, config).skipped !== undefined;

  /** Only the field name and HTTP status are logged: API messages could echo contribution text. */
  async function attempt<T>(what: string, fn: () => Promise<T>): Promise<T | undefined> {
    try {
      return await fn();
    } catch (e) {
      warn(`Could not read ${what} (status ${statusOf(e) ?? 'unknown'}); treating it as unknown.`);
      return undefined;
    }
  }

  if (isSkipped()) return contribution;

  if (!deleted) {
    const canWrite = await attempt('author permission', () => hasWriteAccess(octokit, owner, repo, login));
    if (canWrite) contribution.author.association = 'COLLABORATOR';
    if (isSkipped()) return contribution;
  }

  const lookUpAuthor = !deleted && !isBot;
  const [createdAt, priorMergedPrs, changedFiles, tree, ciPassed] = await Promise.all([
    lookUpAuthor
      ? attempt('author account age', async () => (await octokit.rest.users.getByUsername({ username: login })).data.created_at)
      : undefined,
    lookUpAuthor ? attempt('prior merged PRs', () => countMergedPrs(octokit, owner, repo, login)) : undefined,
    isPr ? attempt('changed files', () => fetchChangedFiles(octokit, event)) : undefined,
    attempt('repo file list', () => fetchTree(octokit, event)),
    isPr ? attempt('CI status', () => fetchCi(octokit, event, opts.ownRunId)) : undefined,
  ]);

  if (createdAt) {
    const ageMs = (opts.now ?? new Date()).getTime() - new Date(createdAt).getTime();
    contribution.author.accountAgeDays = Math.floor(ageMs / DAY_MS);
  }
  contribution.author.priorMergedPrs = priorMergedPrs;

  if (tree === null) warn('Repo file list is truncated; treating it as unknown.');
  if (tree) {
    contribution.templateBody = await attempt('template', () => fetchTemplate(octokit, event, tree));
  }

  if (isPr) {
    if (changedFiles === null) warn('Changed-file list is incomplete; treating it as unknown.');
    contribution.changedFiles = changedFiles ?? undefined;
    contribution.ciPassed = ciPassed;
    contribution.linkedIssues = parseLinkedIssues(event.body, owner, repo);
  }
  // Without the diff, a file the PR adds would look like one that does not exist.
  if (tree && (!isPr || changedFiles)) {
    contribution.repoFiles = new Set(tree.map((f) => f.path));
  }
  return contribution;
}

/** Private org members can show up as CONTRIBUTOR or NONE in the payload, so ask directly. */
async function hasWriteAccess(octokit: Octokit, owner: string, repo: string, username: string): Promise<boolean> {
  try {
    const { data } = await octokit.rest.repos.getCollaboratorPermissionLevel({ owner, repo, username });
    return data.permission === 'admin' || data.permission === 'write';
  } catch (e) {
    if (statusOf(e) === 404) return false;
    throw e;
  }
}

async function countMergedPrs(octokit: Octokit, owner: string, repo: string, login: string): Promise<number | undefined> {
  const { data } = await octokit.request('GET /search/issues', {
    q: `repo:${owner}/${repo} is:pr is:merged author:${login}`,
    per_page: 1,
  });
  return data.incomplete_results ? undefined : data.total_count;
}

/** null when GitHub returned fewer files than the PR has (the API stops at 3000). */
async function fetchChangedFiles(octokit: Octokit, event: ShieldEvent): Promise<ChangedFile[] | null> {
  const files = await octokit.paginate(octokit.rest.pulls.listFiles, {
    owner: event.owner,
    repo: event.repo,
    pull_number: event.number,
    per_page: 100,
  });
  if (event.changedFileCount !== undefined && files.length < event.changedFileCount) return null;
  return files.map((f) => ({ path: f.filename, additions: f.additions, deletions: f.deletions }));
}

interface RepoFile {
  path: string;
  sha: string;
}

/** Files on the base branch; null when the repo is too large for one response. */
async function fetchTree(octokit: Octokit, event: ShieldEvent): Promise<RepoFile[] | null> {
  const { data } = await octokit.rest.git.getTree({
    owner: event.owner,
    repo: event.repo,
    tree_sha: event.baseRef,
    recursive: 'true',
  });
  if (data.truncated) return null;
  return data.tree.filter((f) => f.type === 'blob').map((f) => ({ path: f.path, sha: f.sha }));
}

async function fetchTemplate(octokit: Octokit, event: ShieldEvent, tree: RepoFile[]): Promise<string | undefined> {
  const pattern = event.kind === 'pr' ? PR_TEMPLATE : ISSUE_TEMPLATE;
  const templates = await Promise.all(
    tree
      .filter((f) => pattern.test(f.path))
      .map(async (f) => {
        const { data } = await octokit.rest.git.getBlob({ owner: event.owner, repo: event.repo, file_sha: f.sha });
        return stripFrontMatter(toLf(Buffer.from(data.content, 'base64').toString('utf8')));
      }),
  );
  return pickTemplate(templates, event.body);
}

async function fetchCi(octokit: Octokit, event: ShieldEvent, ownRunId?: number): Promise<boolean | null> {
  const params = { owner: event.owner, repo: event.repo, ref: event.headSha!, per_page: 100 };
  const [runs, combined] = await Promise.all([
    octokit.paginate(octokit.rest.checks.listForRef, params),
    octokit.rest.repos.getCombinedStatusForRef(params),
  ]);
  return summarizeCi(runs, combined.data.statuses, ownRunId);
}
