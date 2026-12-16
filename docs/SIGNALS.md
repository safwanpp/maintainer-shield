# Signals

Each signal is a pure function in `src/signals.ts`. Points are added to a 0-100 score. Thresholds (default): **30 = needs review, 60 = low effort**. All weights are overridable in `.shield.yml`.

We score **effort and completeness**, not authorship. No signal claims "this was written by AI".

| id | Points | Fires when | False-positive risk |
|---|---|---|---|
| `empty_body` | +15 | Description under 20 chars | Tiny typo fixes legitimately have short bodies. Trust bonuses and low weight offset this. |
| `template_unfilled` | +20 | 80%+ of the PR/issue template lines are untouched and body hasn't grown | Repos with very short templates. Requires 3+ template lines. |
| `boilerplate_phrases` | +12 each, cap 24 | Stock phrases ("Certainly!", "I hope this helps", "delve into") | Humans use some of these. Weak signal; never decisive alone. |
| `hallucinated_paths` | +8 each, cap 24 | Body mentions a backticked file path that doesn't exist in the repo and isn't in the diff | Renamed/deleted files; paths on other branches. |
| `no_tests` | +10 | 50+ code lines added, no test files changed | Docs-adjacent code, config, generated code. |
| `new_account` | +8 | Account under 30 days old | Many real newcomers. Low weight. |
| `huge_diff_new_contributor` | +15 | 800+ changed lines from a first-timer | Legit large contributions are possible. Comment asks to split, doesn't accuse. |
| `ci_failing` | +10 | CI explicitly failing | Flaky CI. |
| `emoji_heavy` | +6 | 6+ emoji in description | Some projects love emoji. |
| `no_linked_issue` | +5 | PR links no issue | Many repos don't use issues for small fixes. |
| `prior_merged_prs` | -20 | Author has 3+ merged PRs in this repo | n/a (trust bonus) |
| `linked_issue` | -10 | PR links an issue | n/a (trust bonus) |

## Skipped entirely

OWNER / MEMBER / COLLABORATOR authors and anyone in `allowlist`.

## Planned (need GitHub API)

`issue_ref_invalid`, `burst_author` (many PRs across repos in 24h), `duplicate_of_open_pr`, `whitespace_only_change`, issue-specific `no_repro_steps`, `no_version_info`.

## Adding a signal

1. Add a function to `buildSignals` and a default weight in `DEFAULT_WEIGHTS`.
2. Add a test where it fires and one where it doesn't.
3. Add a row above, including the false-positive risk.
