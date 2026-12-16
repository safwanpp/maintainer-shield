# GitHub adapter: design

Status: approved 2026-12-16. Covers roadmap item 3.

## Intent

Turn a GitHub PR or issue event into a `Contribution`, so maintainers can watch real verdicts in the Action logs before enabling anything.

**Goals:** build an accurate `Contribution`; log the verdict; stay testable without a network.
**Non-goals:** labels, comments, closing (item 4); new signals (items 5-6); publishing (item 9).
**Anti-goals:** flagging someone because an API call failed; running contributor code; logging contribution text.

## Approaches

1. **Adapter module plus thin entry point (picked).** `src/github.ts` takes an injected Octokit; `src/action.ts` wires it up. Testable with a fake, and replay (item 7) can reuse the fetchers.
2. Everything in `action.ts`. Fewer files, but harder to test and not reusable.

## Design

- **Events:** `pull_request_target` (opened, edited, synchronize) and `issues` (opened). Anything else logs a notice and exits cleanly.
- **Security:** config, templates and the file list are read from the base branch (default branch for issues) through the API. PR code is never checked out or run.
- **Unknown stays unknown:** each fetch fails independently. A failed or truncated result leaves its field undefined, so the dependent signal cannot fire. Warnings never contain contribution text.
- **Trust:** GitHub can report private org members as `CONTRIBUTOR` or `NONE`. If the author has write access or higher, association becomes `COLLABORATOR`. Trusted and allowlisted authors skip the remaining fetches.
- **Author:** account age from the users API; prior merged PRs from the search API, scoped to this repo.
- **CI:** any completed failure is `false`; anything pending, or no checks at all, is `null`; otherwise `true`. The Action's own check is ignored. No polling. At `opened`, CI has usually not finished, so `ci_failing` will rarely fire on the first run.
- **Templates:** markdown only, YAML issue forms are skipped. Front matter is stripped. With several templates, use the one sharing the most lines with the body.
- **Linked issues:** closing keywords (`Fixes #N`, `Closes owner/repo#N` for this repo, full issue URLs for this repo) parsed from the body. Sidebar links are missed.
- **Bundling:** esbuild produces `dist/action.js`. `tsc` still builds the library and type declarations.
- **Dependencies:** `@actions/core`, `@actions/github`, `esbuild` (dev).

## Left to the builder

Function names, fake Octokit shape, pagination details, log wording.
