export * from './types.js';
export { evaluate } from './score.js';
export { loadConfig, DEFAULT_CONFIG } from './config.js';
export { runSignals, buildSignals, DEFAULT_WEIGHTS } from './signals.js';
export { buildContributorComment, buildResolvedComment, buildMaintainerSummary, COMMENT_MARKER } from './comment.js';
export { parseEvent, fetchConfigText, buildContribution } from './github.js';
export type { ShieldEvent, BuildOptions, Octokit } from './github.js';
export { applyVerdict, describeDryRun } from './apply.js';
