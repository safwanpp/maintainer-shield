import type { Config, Contribution, Signal } from './types.js';

type SignalFn = (c: Contribution) => Signal | null;

export const DEFAULT_WEIGHTS: Record<string, number> = {
  empty_body: 15,
  template_unfilled: 20,
  boilerplate_phrases: 12, // per phrase, capped in the signal
  hallucinated_paths: 8, // per path, capped in the signal
  no_tests: 10,
  new_account: 8,
  huge_diff_new_contributor: 15,
  ci_failing: 10,
  emoji_heavy: 6,
  no_linked_issue: 5,
  prior_merged_prs: -20,
  linked_issue: -10,
};

const TEST_PATH = /(^|\/)(tests?|__tests__|spec)(\/|$)|\.(test|spec)\.[a-z]+$/i;
const CODE_PATH = /\.(ts|tsx|js|jsx|py|go|rs|java|kt|rb|php|c|cc|cpp|h|cs|swift)$/i;

const BOILERPLATE: RegExp[] = [
  /as an ai (language )?model/i,
  /i hope this (helps|message finds you)/i,
  /^\s*certainly[!,.]/im,
  /here(?:'s| is) a (?:comprehensive|detailed) (?:overview|summary|breakdown)/i,
  /let me know if you (?:need|have|would like|want)/i,
  /\bdelve (?:into|deeper)\b/i,
  /in (?:conclusion|summary), this (?:pr|pull request|change|fix)/i,
];

function clampPoints(w: number, n: number, cap: number): number {
  return Math.min(w * n, cap);
}

export function buildSignals(w: Record<string, number>): SignalFn[] {
  const W = (id: string) => w[id] ?? DEFAULT_WEIGHTS[id] ?? 0;

  return [
    // --- empty_body -------------------------------------------------
    (c) => {
      if (c.body.trim().length >= 20) return null;
      return {
        id: 'empty_body',
        points: W('empty_body'),
        detail: 'Description is empty or almost empty.',
        fix: 'Add a short description of what this changes and why.',
      };
    },

    // --- template_unfilled -----------------------------------------
    (c) => {
      if (!c.templateBody) return null;
      const lines = c.templateBody
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('<!--'));
      if (lines.length < 3) return null;
      const body = c.body;
      const kept = lines.filter((l) => body.includes(l)).length;
      const unchanged = kept / lines.length >= 0.8;
      const noGrowth = c.body.length <= c.templateBody.length * 1.25;
      if (!(unchanged && noGrowth)) return null;
      return {
        id: 'template_unfilled',
        points: W('template_unfilled'),
        detail: 'The issue/PR template looks untouched.',
        fix: 'Fill in each section of the template.',
      };
    },

    // --- boilerplate_phrases (weak; style only) ---------------------
    (c) => {
      const hits = BOILERPLATE.filter((re) => re.test(c.body)).length;
      if (hits === 0) return null;
      return {
        id: 'boilerplate_phrases',
        points: clampPoints(W('boilerplate_phrases'), hits, W('boilerplate_phrases') * 2),
        detail: `Description contains ${hits} generic boilerplate phrase(s).`,
        fix: 'Describe the change in your own words, with specifics about this repo.',
      };
    },

    // --- hallucinated_paths ----------------------------------------
    (c) => {
      if (!c.repoFiles || c.repoFiles.size === 0) return null;
      const mentioned = new Set<string>();
      for (const m of c.body.matchAll(/`([\w@./-]+\/[\w@./-]+\.[A-Za-z0-9]+)`/g)) mentioned.add(m[1]);
      const touched = new Set((c.changedFiles ?? []).map((f) => f.path));
      const missing = [...mentioned].filter((p) => !c.repoFiles!.has(p) && !touched.has(p));
      if (missing.length === 0) return null;
      return {
        id: 'hallucinated_paths',
        points: clampPoints(W('hallucinated_paths'), missing.length, W('hallucinated_paths') * 3),
        detail: `Mentions file path(s) that do not exist in the repo: ${missing.slice(0, 3).join(', ')}.`,
        fix: 'Check the file paths referenced in the description.',
      };
    },

    // --- no_tests --------------------------------------------------
    (c) => {
      if (c.kind !== 'pr' || !c.changedFiles) return null;
      const code = c.changedFiles.filter((f) => CODE_PATH.test(f.path) && !TEST_PATH.test(f.path));
      const added = code.reduce((s, f) => s + f.additions, 0);
      const hasTests = c.changedFiles.some((f) => TEST_PATH.test(f.path));
      if (added < 50 || hasTests) return null;
      return {
        id: 'no_tests',
        points: W('no_tests'),
        detail: `${added} lines of code added with no test changes.`,
        fix: 'Add or update tests covering the change.',
      };
    },

    // --- new_account -----------------------------------------------
    (c) => {
      const age = c.author.accountAgeDays;
      if (age === undefined || age >= 30) return null;
      return {
        id: 'new_account',
        points: W('new_account'),
        detail: `Author account is ${age} day(s) old.`,
      };
    },

    // --- huge_diff_new_contributor ---------------------------------
    (c) => {
      if (c.kind !== 'pr' || !c.changedFiles) return null;
      const first =
        c.author.association === 'FIRST_TIME_CONTRIBUTOR' ||
        c.author.association === 'FIRST_TIMER' ||
        c.author.association === 'NONE';
      const total = c.changedFiles.reduce((s, f) => s + f.additions + f.deletions, 0);
      if (!first || total < 800) return null;
      return {
        id: 'huge_diff_new_contributor',
        points: W('huge_diff_new_contributor'),
        detail: `Large change (${total} lines) from a first-time contributor.`,
        fix: 'Consider opening an issue first and splitting this into smaller PRs.',
      };
    },

    // --- ci_failing ------------------------------------------------
    (c) => {
      if (c.ciPassed !== false) return null;
      return {
        id: 'ci_failing',
        points: W('ci_failing'),
        detail: 'CI is failing.',
        fix: 'Fix the failing checks.',
      };
    },

    // --- emoji_heavy -----------------------------------------------
    (c) => {
      const n = (c.body.match(/\p{Extended_Pictographic}/gu) ?? []).length;
      if (n < 6) return null;
      return {
        id: 'emoji_heavy',
        points: W('emoji_heavy'),
        detail: `Description uses ${n} emoji.`,
      };
    },

    // --- no_linked_issue (PR only, mild) ---------------------------
    (c) => {
      if (c.kind !== 'pr') return null;
      if (c.linkedIssues && c.linkedIssues.length > 0) return null;
      return {
        id: 'no_linked_issue',
        points: W('no_linked_issue'),
        detail: 'No linked issue.',
        fix: 'Link the issue this addresses (e.g. "Fixes #123").',
      };
    },

    // --- trust bonuses ---------------------------------------------
    (c) => {
      if ((c.author.priorMergedPrs ?? 0) < 3) return null;
      return {
        id: 'prior_merged_prs',
        points: W('prior_merged_prs'),
        detail: `Author has ${c.author.priorMergedPrs} previously merged PRs here.`,
      };
    },
    (c) => {
      if (!c.linkedIssues || c.linkedIssues.length === 0) return null;
      return {
        id: 'linked_issue',
        points: W('linked_issue'),
        detail: 'Links an issue.',
      };
    },
  ];
}

export function runSignals(c: Contribution, cfg: Pick<Config, 'weights'>): Signal[] {
  return buildSignals(cfg.weights)
    .map((fn) => fn(c))
    .filter((s): s is Signal => s !== null);
}
