import { parse as parseYaml } from 'yaml';
import type { Config } from './types.js';

export const DEFAULT_CONFIG: Config = {
  thresholds: { review: 30, low_effort: 60 },
  allowlist: [],
  trusted_associations: ['OWNER', 'MEMBER', 'COLLABORATOR'],
  weights: {},
  dry_run: true,
  labels: { review: 'needs-human-review', low_effort: 'low-effort' },
  auto_close: false,
};

export function loadConfig(yamlText?: string): Config {
  if (!yamlText) return structuredClone(DEFAULT_CONFIG);
  const user = (parseYaml(yamlText) ?? {}) as Partial<Config>;
  return {
    ...DEFAULT_CONFIG,
    ...user,
    thresholds: { ...DEFAULT_CONFIG.thresholds, ...(user.thresholds ?? {}) },
    labels: { ...DEFAULT_CONFIG.labels, ...(user.labels ?? {}) },
    weights: { ...(user.weights ?? {}) },
  };
}
