# GitHub Adapter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn a GitHub PR or issue event into a `Contribution` and log the verdict, read-only.

**Architecture:** Pure text/CI helpers in `src/parse.ts`; API access in `src/github.ts` with an injected Octokit; `src/action.ts` is the thin entry point, bundled by esbuild.

**Tech Stack:** TypeScript strict, ESM, Node 20+, Vitest, `@actions/core`, `@actions/github`, `esbuild`.

**Spec:** `docs/superpowers/specs/2026-12-16-github-adapter-design.md`

## Global Constraints

- No writes to GitHub. PR code is never checked out or run.
- Config, templates and file list come from the base branch (default branch for issues).
- Failed or truncated fetch: field stays undefined. Warnings carry the field name and HTTP status only.
- No commits unless the user asks.

## Review Focus

- File list fetch fails while the repo tree loads: files the PR adds must not look hallucinated (Task 2).
- First-time contributor's workflows await approval (`action_required`) or were cancelled: CI is unknown, not failing (Task 1).
- `<!-- Fixes #123 -->` left over from a template: not a linked issue (Task 1).
- Null body or deleted author: no crash (Task 2).
- An earlier failed run of this Action on the same commit: not counted as failing CI (Task 1).

### Task 1: Pure helpers

**Files:** Create `src/parse.ts`; Test `tests/parse.test.ts`

**Produces:**
- `stripFrontMatter(text: string): string`
- `pickTemplate(templates: string[], body: string): string | undefined` (most shared lines, then highest share; none shared gives undefined)
- `parseLinkedIssues(body: string, owner: string, repo: string): number[]`
- `interface CheckRun { name: string; status: string; conclusion: string | null; details_url?: string | null }`
- `summarizeCi(runs: CheckRun[], statuses: { state: string }[], ownRunId?: number): boolean | null`

- [x] Write failing tests for each helper and its Review Focus lines
- [x] Run `npx vitest run tests/parse.test.ts`, see it fail
- [x] Implement. Failure is `failure`/`timed_out` (check) or `failure` (status). Passing is `success`/`neutral`/`skipped`. All else is unknown. Own checks match by run id in `details_url`, plus any check sharing that name.
- [x] Run again, see it pass

### Task 2: Adapter

**Files:** Create `src/github.ts`; Modify `src/index.ts`; Test `tests/github.test.ts`

**Consumes:** Task 1 helpers, `evaluate`, `Config`.

**Produces:**
- `parseEvent(name: string, payload: any): ShieldEvent | null`
- `fetchConfigText(octokit: Octokit, event: ShieldEvent, path: string): Promise<string | undefined>` (404 gives undefined, other errors throw)
- `buildContribution(octokit: Octokit, event: ShieldEvent, config: Config, opts?: { ownRunId?: number; now?: Date; warn?: (msg: string) => void }): Promise<Contribution>`

- [x] Write failing tests: full PR, issue, unsupported event, write access gives `COLLABORATOR`, trusted author skips fetches, every fetch failing gives unknown fields and no leaked text, truncated tree, incomplete file list, null body and author, config 404 versus 500
- [x] Run `npx vitest run tests/github.test.ts`, see it fail
- [x] Implement; when a PR's `changedFiles` is unknown, drop `repoFiles` too
- [x] Run again, see it pass

### Task 3: Entry point and bundle

**Files:** Create `src/action.ts`, `.gitignore`; Modify `package.json`, `action.yml`, `CLAUDE.md`, `README.md`

- [x] Implement `action.ts`: parse event, load config, build, `evaluate`, log `buildMaintainerSummary`; errors go to `core.setFailed`
- [x] Build script: `tsc`, then esbuild bundles `src/action.ts` over `dist/action.js` (ESM, node20, `createRequire` banner)
- [x] Run `npm test && npm run build`
- [x] Smoke test the bundle against a local fake API through `GITHUB_API_URL`; check the logged verdict and that only GET requests arrive
- [x] Update docs and roadmap checkboxes
