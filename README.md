# maintainer-shield

**Transparent triage for low-effort pull requests and issues.** A GitHub Action that helps maintainers drown less in AI-generated and drive-by noise, without punishing real contributors.

## How it works

For every new PR or issue, maintainer-shield scores *completeness and effort* using simple, explainable signals:

- Template left untouched, empty description
- Mentions files that don't exist in your repo
- Large code change with no tests, failing CI
- Brand-new account + huge diff
- Generic boilerplate phrasing (one weak signal among many)

Then it applies a label and, optionally, a polite comment telling the contributor exactly what would help. **It never auto-closes by default**, and it **never claims to detect AI**; it measures effort.

```
score 72/100 -> low_effort
  +15  empty_body: Description is empty or almost empty.
  +15  huge_diff_new_contributor: Large change (910 lines) from a first-time contributor.
  +10  no_tests: 900 lines of code added with no test changes.
  +10  ci_failing: CI is failing.
  +8   new_account: Author account is 2 day(s) old.
  ...
```

## What it does to your repo

With `dry_run: true` (the default) it only logs, including the exact comment it would post. With `dry_run: false`:

- It adds the label for the verdict, and removes it again once the contribution improves.
- It keeps one comment, updated in place. When nothing is left to ask for, the comment becomes a short thank-you.
- **People outrank the bot.** It never removes a label someone else added or edits someone else's comment. If you remove one of its labels, it stops flagging that contribution.
- It never closes anything.

## Principles

1. Effort, not authorship.
2. False positives are worse than false negatives. Label and ask, never silently reject.
3. Every flag is explainable and every weight is configurable.
4. Zero API keys needed. Deterministic core.
5. Maintainers, trusted contributors and allowlisted bots are never scored.
6. Dry-run by default.

## Status

Early. Scoring, labels and comments work, but the Action is not published yet, so it cannot be installed with `uses:` for now. See `CLAUDE.md` for the roadmap and `docs/SIGNALS.md` for every signal and its false-positive risk.

## Config

Optional. Copy `.shield.yml.example` to `.shield.yml` and change what you need; anything you leave out keeps its default. Mistakes such as an unknown key or a wrong type stop the run with an error listing each one.

## Develop

```
npm install
npm test
```

## License

MIT
