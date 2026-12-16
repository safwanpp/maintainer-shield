import { parse as parseYaml } from 'yaml';
import { DEFAULT_WEIGHTS } from './signals.js';
import type { AuthorAssociation, Config } from './types.js';

export const DEFAULT_CONFIG: Config = {
  thresholds: { review: 30, low_effort: 60 },
  allowlist: [],
  trusted_associations: ['OWNER', 'MEMBER', 'COLLABORATOR'],
  weights: {},
  dry_run: true,
  labels: { review: 'needs-human-review', low_effort: 'low-effort' },
  auto_close: false,
};

const ASSOCIATIONS: AuthorAssociation[] = [
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
  'CONTRIBUTOR',
  'FIRST_TIME_CONTRIBUTOR',
  'FIRST_TIMER',
  'NONE',
];

type Mapping = Record<string, unknown>;
const isMapping = (v: unknown): v is Mapping => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Parses config text over the defaults. Keys left blank keep their default.
 * Throws one error listing every problem: a typo must not silently change who gets flagged.
 */
export function loadConfig(yamlText?: string): Config {
  const config = structuredClone(DEFAULT_CONFIG);
  const user: unknown = parseYaml(yamlText ?? '') ?? {};
  if (!isMapping(user)) throw new Error('Invalid config: it must be a mapping of settings, like "dry_run: true".');

  const problems: string[] = [];

  /** Copies each valid, non-blank value of `source` onto `target`. */
  function merge(source: Mapping, target: object, known: string[], prefix: string, check: (v: unknown, key: string) => string | null) {
    for (const [key, value] of Object.entries(source)) {
      if (!known.includes(key)) {
        problems.push(`unknown key "${prefix}${key}" (expected one of: ${known.join(', ')})`);
        continue;
      }
      if (value === null) continue;
      const expected = check(value, key);
      if (expected) problems.push(`${prefix}${key} must be ${expected}`);
      else (target as Mapping)[key] = value;
    }
  }

  const sections: Record<string, (value: Mapping) => void> = {
    thresholds: (v) =>
      merge(v, config.thresholds, Object.keys(config.thresholds), 'thresholds.', (x) =>
        isFiniteNumber(x) && x > 0 ? null : 'a number above 0',
      ),
    labels: (v) =>
      merge(v, config.labels, Object.keys(config.labels), 'labels.', (x) => (isText(x) ? null : 'a non-empty label name')),
    weights: (v) =>
      merge(v, config.weights, Object.keys(DEFAULT_WEIGHTS), 'weights.', (x) => (isFiniteNumber(x) ? null : 'a number')),
  };

  const topLevel = Object.fromEntries(Object.entries(user).filter(([key]) => !Object.hasOwn(sections, key)));
  merge(topLevel, config, Object.keys(DEFAULT_CONFIG), '', (value, key) => {
    switch (key) {
      case 'allowlist':
        return Array.isArray(value) && value.every(isText) ? null : 'a list of logins, like [alice, "123"]';
      case 'trusted_associations':
        return Array.isArray(value) && value.every((v) => ASSOCIATIONS.includes(v))
          ? null
          : `a list using only: ${ASSOCIATIONS.join(', ')}`;
      default:
        return typeof value === 'boolean' ? null : 'true or false, without quotes';
    }
  });

  for (const [key, apply] of Object.entries(sections)) {
    const value = user[key] ?? {};
    if (isMapping(value)) apply(value);
    else problems.push(`${key} must be a mapping`);
  }

  const { review, low_effort } = config.thresholds;
  if (review > low_effort) {
    problems.push(`thresholds.review (${review}) must not be higher than thresholds.low_effort (${low_effort})`);
  }

  if (problems.length > 0) throw new Error(`Invalid config:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  return config;
}
