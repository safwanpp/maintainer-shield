import type { Result } from './types.js';

/** Hidden marker so the bot can find and update its own comment instead of posting duplicates. */
export const COMMENT_MARKER = '<!-- maintainer-shield -->';

/** Contributor-facing comment: friendly, specific, never accusatory. */
export function buildContributorComment(r: Result, kind: 'pr' | 'issue'): string | null {
  if (r.verdict === 'ok') return null;
  const fixes = r.signals.filter((s) => s.fix && s.points > 0).map((s) => `- ${s.fix}`);
  if (fixes.length === 0) return null;

  const what = kind === 'pr' ? 'pull request' : 'issue';
  return [
    COMMENT_MARKER,
    `Thanks for the ${what}! A maintainer will take a look. To help it get reviewed faster, could you:`,
    '',
    ...fixes,
    '',
    '_This is an automated check on completeness, not a judgement about you or how this was written. If it is wrong, just reply and a maintainer will sort it out._',
  ].join('\n');
}

/** Maintainer-facing summary for logs / job summary. */
export function buildMaintainerSummary(r: Result): string {
  if (r.skipped) return `skipped: ${r.skipped}`;
  const lines = r.signals.map((s) => `  ${s.points >= 0 ? '+' : ''}${s.points}  ${s.id}: ${s.detail}`);
  return [`score ${r.score}/100 -> ${r.verdict}`, ...lines].join('\n');
}

/** Replaces an earlier request once nothing is left to ask for. */
export function buildResolvedComment(): string {
  return [COMMENT_MARKER, 'Thanks for the update! This automated check has nothing more to ask for. A maintainer will take a look.'].join('\n');
}
