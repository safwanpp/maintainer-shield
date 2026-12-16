#!/usr/bin/env bash
# Commits the built dist/ on a detached commit, tags it vX.Y.Z and moves the major tag to it.
# The branch itself never contains build output. Used by .github/workflows/release.yml.
set -euo pipefail

version="${1:?usage: release.sh X.Y.Z}"
if [[ ! "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo "Version must look like 1.2.3, got: $version" >&2
  exit 1
fi
tag="v$version"
major="v${version%%.*}"

if [[ -n "$(git ls-remote --tags origin "refs/tags/$tag")" ]]; then
  echo "$tag already exists. Released versions are never replaced." >&2
  exit 1
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo "There are uncommitted changes." >&2
  exit 1
fi

git checkout -q --detach
git add --force dist/action.js dist/licenses.txt
git commit -q -m "release: $tag"
git tag "$tag"
git tag --force "$major"
git push origin "refs/tags/$tag" "+refs/tags/$major"
