export type AuthorAssociation =
  | 'OWNER'
  | 'MEMBER'
  | 'COLLABORATOR'
  | 'CONTRIBUTOR'
  | 'FIRST_TIME_CONTRIBUTOR'
  | 'FIRST_TIMER'
  | 'NONE';

export interface ChangedFile {
  path: string;
  additions: number;
  deletions: number;
}

/** Everything the core needs. Built by the GitHub adapter; plain data so it is trivially testable. */
export interface Contribution {
  kind: 'pr' | 'issue';
  title: string;
  body: string;
  author: {
    login: string;
    isBot?: boolean;
    accountAgeDays?: number;
    priorMergedPrs?: number;
    association?: AuthorAssociation;
  };
  /** PR only */
  changedFiles?: ChangedFile[];
  /** Paths that exist in the repo's default branch (for hallucinated-path checks). Optional. */
  repoFiles?: Set<string>;
  /** Raw PR / issue template text, if the repo has one. */
  templateBody?: string;
  /** null/undefined = unknown */
  ciPassed?: boolean | null;
  linkedIssues?: number[];
}

export interface Signal {
  id: string;
  /** Points added to the score (negative = trust bonus) */
  points: number;
  /** Human-readable explanation shown to maintainers */
  detail: string;
  /** What the contributor can do to fix it. Used in the comment. */
  fix?: string;
}

export type Verdict = 'ok' | 'review' | 'low_effort';

export interface Result {
  score: number; // 0-100
  verdict: Verdict;
  signals: Signal[];
  skipped?: string; // reason the contribution was not scored (trusted author etc.)
}

export interface Config {
  /** score >= review -> "review", >= low_effort -> "low_effort" */
  thresholds: { review: number; low_effort: number };
  /** Logins never scored (maintainers, trusted bots) */
  allowlist: string[];
  /** Author associations that are never scored */
  trusted_associations: string[];
  /** Per-signal weight overrides, by signal id */
  weights: Record<string, number>;
  /** Do nothing but log. Default true. */
  dry_run: boolean;
  labels: { review: string; low_effort: string };
  /** Never true by default. Closing is opt-in. */
  auto_close: boolean;
}
