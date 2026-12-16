import { COMMENT_MARKER, buildContributorComment, buildResolvedComment } from './comment.js';
import type { Octokit, ShieldEvent } from './github.js';
import type { Config, Result } from './types.js';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function labelFor(result: Result, config: Config): string | null {
  return result.verdict === 'ok' ? null : config.labels[result.verdict];
}

/** What a live run would do, for the logs. Makes no requests. */
export function describeDryRun(result: Result, kind: 'pr' | 'issue', config: Config): string {
  const label = labelFor(result, config);
  if (!label) return 'Dry run: no label or comment needed.';
  const comment = buildContributorComment(result, kind);
  return `Dry run: would add label "${label}"${comment ? ` and post this comment:\n${comment}` : ' and no comment.'}`;
}

/**
 * Makes the labels and the single comment match the verdict. Returns what was changed.
 *
 * People outrank the bot: it only removes labels and edits comments that it made itself, and once
 * someone else removes one of its labels it stops flagging that contribution.
 */
export async function applyVerdict(
  octokit: Octokit,
  event: ShieldEvent,
  result: Result,
  config: Config,
): Promise<string[]> {
  if (config.dry_run) throw new Error('applyVerdict must not be called when dry_run is on.');
  if (result.skipped) return [];

  const target = { owner: event.owner, repo: event.repo, issue_number: event.number };
  const done: string[] = [];
  const problems: string[] = [];

  /** Labels and the comment are independent: one failing must not block the other. */
  async function attempt(what: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (e) {
      const status = (e as { status?: number } | null)?.status ?? 'unknown';
      problems.push(`Could not update ${what} (status ${status}).`);
    }
  }

  const { viewer } = await octokit.graphql<{ viewer: { login: string } }>('{ viewer { login } }');
  const isMe = (login?: string) => login !== undefined && same(login, viewer.login);

  const [labels, events] = await Promise.all([
    octokit.paginate(octokit.rest.issues.listLabelsOnIssue, { ...target, per_page: 100 }),
    octokit.paginate(octokit.rest.issues.listEvents, { ...target, per_page: 100 }),
  ]);

  /** The latest time this label was added or removed; events arrive oldest first. */
  const lastChange = (name: string) =>
    (events as { event: string; label?: { name?: string }; actor: { login: string } | null }[])
      .filter((e) => (e.event === 'labeled' || e.event === 'unlabeled') && same(e.label?.name ?? '', name))
      .at(-1);

  const managed = [config.labels.review, config.labels.low_effort];
  const overruled = managed.some((name) => {
    const last = lastChange(name);
    return last?.event === 'unlabeled' && !isMe(last.actor?.login);
  });
  const wanted = labelFor(result, config);
  if (wanted && overruled) return ['left alone: someone removed a shield label'];

  await attempt('labels', async () => {
    if (wanted && !labels.some((l) => same(l.name, wanted))) {
      await octokit.rest.issues.addLabels({ ...target, labels: [wanted] });
      done.push(`added label "${wanted}"`);
    }
    for (const { name } of labels) {
      const stale = managed.some((m) => same(m, name)) && !(wanted && same(name, wanted));
      if (!stale || !isMe(lastChange(name)?.actor?.login)) continue;
      await octokit.rest.issues.removeLabel({ ...target, name });
      done.push(`removed label "${name}"`);
    }
  });

  await attempt('the comment', async () => {
    const comments = await octokit.paginate(octokit.rest.issues.listComments, { ...target, per_page: 100 });
    // Anyone can paste the marker, so the author has to match too.
    const mine = comments.find((c) => isMe(c.user?.login) && c.body?.startsWith(COMMENT_MARKER));
    const body = buildContributorComment(result, event.kind) ?? (mine ? buildResolvedComment() : null);
    if (!body || mine?.body === body) return;
    if (mine) {
      await octokit.rest.issues.updateComment({ owner: event.owner, repo: event.repo, comment_id: mine.id, body });
      done.push('updated the comment');
    } else {
      await octokit.rest.issues.createComment({ ...target, body });
      done.push('posted a comment');
    }
  });

  if (problems.length > 0) {
    throw new Error(`${problems.join(' ')} The workflow needs "issues: write" and "pull-requests: write".`);
  }
  return done;
}
