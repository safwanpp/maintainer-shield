import { runSignals } from './signals.js';
import { DEFAULT_CONFIG } from './config.js';
import type { Config, Contribution, Result, Verdict } from './types.js';

export function evaluate(c: Contribution, config: Config = DEFAULT_CONFIG): Result {
  if (c.author.isBot && config.allowlist.includes(c.author.login)) {
    return { score: 0, verdict: 'ok', signals: [], skipped: 'allowlisted bot' };
  }
  if (config.allowlist.includes(c.author.login)) {
    return { score: 0, verdict: 'ok', signals: [], skipped: 'allowlisted author' };
  }
  if (c.author.association && config.trusted_associations.includes(c.author.association)) {
    return { score: 0, verdict: 'ok', signals: [], skipped: `trusted (${c.author.association})` };
  }

  const signals = runSignals(c, config);
  const raw = signals.reduce((s, x) => s + x.points, 0);
  const score = Math.max(0, Math.min(100, raw));

  let verdict: Verdict = 'ok';
  if (score >= config.thresholds.low_effort) verdict = 'low_effort';
  else if (score >= config.thresholds.review) verdict = 'review';

  return { score, verdict, signals };
}
