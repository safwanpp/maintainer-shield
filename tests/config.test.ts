import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG, DEFAULT_WEIGHTS, evaluate, loadConfig, type Contribution } from '../src/index.js';

describe('loadConfig defaults', () => {
  it('uses the defaults for missing, empty or comment-only config', () => {
    for (const text of [undefined, '', '# nothing here\n']) expect(loadConfig(text)).toEqual(DEFAULT_CONFIG);
  });

  it('uses the default for keys left blank', () => {
    const text = 'allowlist:\ntrusted_associations:\nthresholds:\n  review:\nlabels:\nweights:\ndry_run:\n';
    expect(loadConfig(text)).toEqual(DEFAULT_CONFIG);
  });

  it('never hands out the shared default objects', () => {
    loadConfig('dry_run: true').allowlist.push('mallory');
    expect(DEFAULT_CONFIG.allowlist).toEqual([]);
  });
});

describe('loadConfig overrides', () => {
  it('merges partial sections over the defaults', () => {
    const cfg = loadConfig(
      'thresholds:\n  review: 40\nlabels:\n  review: triage\nweights:\n  no_tests: 0\nallowlist: [bob]\ndry_run: false',
    );
    expect(cfg).toEqual({
      ...DEFAULT_CONFIG,
      thresholds: { review: 40, low_effort: 60 },
      labels: { review: 'triage', low_effort: 'low-effort' },
      weights: { no_tests: 0 },
      allowlist: ['bob'],
      dry_run: false,
    });
  });

  it('allows an explicitly empty list', () => {
    expect(loadConfig('trusted_associations: []').trusted_associations).toEqual([]);
  });
});

describe('loadConfig validation', () => {
  const rejected: [string, string, RegExp][] = [
    ['a top-level list', '- a', /must be a mapping/],
    ['an unknown key', 'dryrun: false', /unknown key "dryrun"/],
    ['an unknown nested key', 'thresholds:\n  low: 50', /unknown key "thresholds.low"/],
    ['a word instead of a boolean', 'dry_run: no', /dry_run must be true or false/],
    ['a quoted boolean', 'auto_close: "false"', /auto_close must be true or false/],
    ['a string instead of a list', 'allowlist: bob', /allowlist must be a list/],
    ['a numeric login', 'allowlist: [123]', /allowlist must be a list/],
    ['an unknown association', 'trusted_associations: [FRIEND]', /trusted_associations.*OWNER/],
    ['a section that is not a mapping', 'labels: spam', /labels must be a mapping/],
    ['an empty label', 'labels:\n  review: ""', /labels.review must be/],
    ['a non-numeric threshold', 'thresholds:\n  review: high', /thresholds.review must be/],
    ['a threshold that would flag everyone', 'thresholds:\n  review: 0', /thresholds.review must be/],
    ['thresholds in the wrong order', 'thresholds:\n  review: 70', /thresholds.review.*thresholds.low_effort/],
    ['an unknown signal', 'weights:\n  no_test: 5', /unknown key "weights.no_test"/],
    ['a non-numeric weight', 'weights:\n  no_tests: .nan', /weights.no_tests must be/],
  ];
  it.each(rejected)('rejects %s', (_name, text, message) => {
    expect(() => loadConfig(text)).toThrow(message);
  });

  it('reports every problem at once', () => {
    expect(() => loadConfig('dry_run: no\nallowlist: bob')).toThrow(/dry_run[\s\S]*allowlist/);
  });
});

describe('allowlist', () => {
  it('matches logins regardless of case, and only whole logins', () => {
    const by = (login: string): Contribution => ({ kind: 'issue', title: 't', body: '', author: { login } });
    const cfg = loadConfig('allowlist: [Bobby]');
    expect(evaluate(by('bobby'), cfg).skipped).toBeDefined();
    expect(evaluate(by('bob'), cfg).skipped).toBeUndefined();
  });
});

describe('.shield.yml.example', () => {
  const text = readFileSync(new URL('../.shield.yml.example', import.meta.url), 'utf8');
  it('is valid and equal to the defaults', () => {
    expect(loadConfig(text)).toEqual(DEFAULT_CONFIG);
  });
  it('lists every signal with its current default weight', () => {
    const listed = [...text.matchAll(/^# {2}(\w+): (-?\d+)/gm)].map((m) => [m[1], Number(m[2])]);
    expect(Object.fromEntries(listed)).toEqual(DEFAULT_WEIGHTS);
  });
});
