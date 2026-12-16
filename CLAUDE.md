# CLAUDE.md

Guidance for Claude Code when working in this repo.

## What this is

`maintainer-shield` (working name) is an open-source **GitHub Action / bot that helps maintainers triage low-effort pull requests and issues**, including the flood of AI-generated slop. It scores each contribution with transparent heuristics, then labels it and (optionally) leaves a polite comment asking for what is missing.

## Principles (read these first)

1. **Measure effort and quality, never authorship.** We do NOT claim to detect "AI-written" text. Signals are things like: unfilled template, no linked issue, references to files that don't exist, no tests, failing CI. AI-boilerplate phrases are one weak signal among many.
2. **False positives hurt real people.** A first-time contributor wrongly flagged leaves forever. Default behaviour is **label + gentle comment, never auto-close.** Auto-close is opt-in and off by default.
3. **Every flag is explainable.** Each fired signal has an id, a point weight and a human-readable detail. The comment tells the contributor exactly what would fix it. No black-box scores.
4. **Deterministic core, optional AI.** The core runs with zero network calls and zero API keys (pure functions over a `Contribution` object). An optional LLM "second opinion" may be added later as bring-your-own-key and must never be required.
5. **Trusted users are skipped.** OWNER / MEMBER / COLLABORATOR, bots on the allowlist, and users with prior merged PRs get reduced or zero scoring.
6. **Dry-run first.** `dry_run: true` is the default so maintainers can watch the bot's verdicts in the logs before enabling labels or comments.

## Stack

TypeScript (strict), Node 20+, ESM, Vitest, `yaml`. GitHub integration via `@actions/core` + `@actions/github`, bundled with esbuild. No framework.

## Commands

```
npm install
npm test
npm run build      # tsc, then bundles dist/action.js and dist/licenses.txt
```

CI (`.github/workflows/ci.yml`) runs these on Node 20 and 24, then runs the built Action through `action.yml`.

**Releasing:** run the Release workflow by hand from `master` with a version like `1.0.0`. It tags a commit that includes `dist/`, moves the major tag (`v1`) and creates the GitHub release. `dist/` is gitignored and never committed to `master`.

## Layout

```
src/types.ts     Contribution, Signal, Verdict, Config
src/signals.ts   one pure function per heuristic
src/score.ts     evaluate(contribution, config) -> result
src/comment.ts   builds the polite maintainer-facing / contributor-facing comment
src/config.ts    loads .shield.yml with defaults
src/parse.ts     pure helpers for raw GitHub data (templates, issue refs, CI)
src/github.ts    event + API reads -> Contribution (read-only, Octokit injected)
src/apply.ts     verdict -> labels and the single comment (only writes when dry_run is off)
src/action.ts    Action entry point, bundled to dist/action.js
src/index.ts     public API
tests/           vitest
docs/SIGNALS.md  every signal, its weight, and its false-positive risks
action.yml       GitHub Action definition
scripts/         bundle.mjs builds dist/action.js; release.sh tags a commit that includes it
```

## Rules the adapter relies on

- **Unknown stays unknown.** A failed, truncated or incomplete fetch leaves its field `undefined`, so no signal fires on missing data. If a PR's changed files are unknown, `repoFiles` is dropped too, or files the PR adds would look hallucinated.
- **CI that is pending, cancelled or awaiting approval is `null`, not failing.** The Action's own check is ignored.
- **Never check out or run PR code.** `pull_request_target` has write access. Config, templates and the file list come from the base branch through the API.
- **People outrank the bot.** It only removes labels and edits comments it made itself, and stops flagging once someone else removes one of its labels.
- **Bad config stops the run** with one error listing every problem. `.shield.yml.example` must match the defaults; tests check this.
- Write access counts as `COLLABORATOR`, because GitHub can report private org members as `CONTRIBUTOR` or `NONE`.

## Roadmap (in order)

- [x] 1. `npm install && npm test`; confirm the scaffold passes.
- [x] 2. Add `src/config.ts` tests and wire `.shield.yml.example`.
- [x] 3. GitHub adapter (`src/github.ts`): on `pull_request_target` (opened, edited, synchronize) and `issues` (opened): fetch author info (account age, prior merged PRs, author_association), changed files, repo file list (git tree API), PR template, CI status, then build a `Contribution`.
- [x] 4. Apply the verdict: add labels (`needs-human-review`, `low-effort`), post/update ONE comment (find by hidden marker, never spam), honour `dry_run`.
- [ ] 5. More signals needing the API: `issue_ref_invalid` (Fixes #N where N is missing or already closed), `burst_author` (same user opened many PRs across repos in 24h), `duplicate_of_open_pr`.
- [ ] 6. Issue-specific signals: no repro steps, no version info, template unfilled, mentions APIs/flags that don't exist in the repo.
- [ ] 7. Replay harness: `npm run replay -- owner/repo --since 30d` scores historical PRs and prints a table so maintainers can tune thresholds before going live.
- [ ] 8. Docs: install in 2 minutes, tuning guide, "why we don't detect AI" explainer.
- [ ] 9. Publish as a GitHub Action (`uses: <you>/maintainer-shield@v1`) and add CI.
  - Done: CI, release workflow, install docs, all tested in a private trial repo.
  - Left: test a fork PR from a second account, release `1.0.0`, then remove the "not released yet" notes from README.
- [ ] 10. Optional: bring-your-own-key LLM second opinion for borderline scores.

## Conventions

- Conventional commits. Every new signal ships with: a unit test (fires + doesn't fire), an entry in `docs/SIGNALS.md` including its false-positive risks.
- Signal weights live in code as constants and are overridable via config.
- Adapter tests use the real Octokit client over a fake `fetch`, not a mocked client.
- Never log or store contribution text beyond the run. API warnings carry only the field name and HTTP status.
- No AI attribution in commits, PRs or files: no co-author trailers, no "generated with" lines.
