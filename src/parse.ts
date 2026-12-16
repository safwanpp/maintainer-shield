/** Pure helpers that interpret raw GitHub data. No network. */

export interface CheckRun {
  name: string;
  status: string;
  conclusion: string | null;
  details_url?: string | null;
}

export function stripFrontMatter(text: string): string {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '');
}

/** The template the author most likely started from: most shared lines, then highest share matched. */
export function pickTemplate(templates: string[], body: string): string | undefined {
  let best: { template: string; shared: number; share: number } | undefined;
  for (const template of templates) {
    const lines = template
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('<!--'));
    const shared = lines.filter((l) => body.includes(l)).length;
    if (shared === 0) continue;
    const share = shared / lines.length;
    if (!best || shared > best.shared || (shared === best.shared && share > best.share)) {
      best = { template, shared, share };
    }
  }
  return best?.template;
}

const CLOSING_REF =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+(?:([\w.-]+\/[\w.-]+)?#(\d+)|https?:\/\/[^/\s]+\/([\w.-]+\/[\w.-]+)\/issues\/(\d+))/gi;

/** Issues in this repo that the body says it closes. */
export function parseLinkedIssues(body: string, owner: string, repo: string): number[] {
  const here = `${owner}/${repo}`.toLowerCase();
  const found = new Set<number>();
  for (const m of body.replace(/<!--[\s\S]*?-->/g, '').matchAll(CLOSING_REF)) {
    const target = m[1] ?? m[3];
    if (target && target.toLowerCase() !== here) continue;
    found.add(Number(m[2] ?? m[4]));
  }
  return [...found];
}

const FAILED = new Set(['failure', 'timed_out']);
const PASSED = new Set(['success', 'neutral', 'skipped']);

/**
 * false = something definitely failed, true = everything passed, null = unknown.
 * Cancelled runs and runs awaiting approval are unknown: neither is the contributor's fault.
 */
export function summarizeCi(
  runs: CheckRun[],
  statuses: { state: string }[],
  ownRunId?: number,
): boolean | null {
  const isThisRun = (r: CheckRun) =>
    ownRunId !== undefined && (r.details_url ?? '').includes(`/actions/runs/${ownRunId}/`);
  const ownNames = new Set(runs.filter(isThisRun).map((r) => r.name));
  const outcomes = [
    ...runs
      .filter((r) => !ownNames.has(r.name))
      .map((r) => (r.status === 'completed' ? (r.conclusion ?? 'unknown') : 'pending')),
    ...statuses.map((s) => s.state),
  ];
  if (outcomes.some((o) => FAILED.has(o))) return false;
  if (outcomes.length === 0 || !outcomes.every((o) => PASSED.has(o))) return null;
  return true;
}
