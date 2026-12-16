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

## Install

> Not released yet: this will work once `v1` is tagged.

Add `.github/workflows/shield.yml` to your default branch:

```yaml
name: maintainer-shield
on:
  pull_request_target:
    types: [opened, edited, synchronize]
  issues:
    types: [opened]
permissions:
  contents: read
  checks: read
  statuses: read
  issues: write
  pull-requests: write
concurrency:
  group: shield-${{ github.event.pull_request.number || github.event.issue.number }}
jobs:
  shield:
    runs-on: ubuntu-latest
    steps:
      - uses: safwanpp/maintainer-shield@v1
```

It starts in dry-run mode: open the workflow run's log to see each verdict. When you agree with them, add a `.shield.yml` containing `dry_run: false`.

**Security:** `pull_request_target` runs with write access, even for PRs from forks. That is safe here because the Action only reads PR data through the API. Do not add a step to this workflow that checks out or runs the PR's code.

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

Early. Scoring, labels and comments work, but there is no release yet. See `CLAUDE.md` for the roadmap and `docs/SIGNALS.md` for every signal and its false-positive risk.

## Config

Optional. Copy `.shield.yml.example` to `.shield.yml` and change what you need; anything you leave out keeps its default. Mistakes such as an unknown key or a wrong type stop the run with an error listing each one.

## Develop

```
npm install
npm test
npm run build
```

To release, run the **Release** workflow from the Actions tab with a version such as `1.0.0`. It tags a commit that includes the built `dist/` and moves the major tag (`v1`) to it. `dist/` is never committed to `master`.

## License

MIT
