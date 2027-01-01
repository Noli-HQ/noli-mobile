#!/bin/bash
# Install a reviewed copy OUTSIDE the checkout as ACTIONS_RUNNER_HOOK_JOB_STARTED.
# This checks the GitHub event before the job's first step, even if a PR edits runs-on.
set -euo pipefail

deny() {
  echo "This Mac accepts only Noli Mobile promotions, release tags, prerelease pointers and trusted manual builds." >&2
  exit 1
}

repo=Noli-HQ/noli-mobile
[[ "$GITHUB_REPOSITORY" == "$repo" && "$GITHUB_ACTOR" == MelonSmasher &&
   "$GITHUB_TRIGGERING_ACTOR" == MelonSmasher ]] || deny

# Check immutable IDs as well as names. Read only the runner-provided event file.
matches() {
  /usr/bin/jq -e ".repository.id == 1519606790 and .sender.id == 1491053 and ($1)" \
    "$GITHUB_EVENT_PATH" >/dev/null || deny
}

case "$GITHUB_WORKFLOW_REF" in
  "$repo/.github/workflows/ci.yml@$GITHUB_REF") workflow=ci ;;
  "$repo/.github/workflows/release.yml@$GITHUB_REF") workflow=release ;;
  "$repo/.github/workflows/prerelease.yml@$GITHUB_REF") workflow=prerelease ;;
  *) deny ;;
esac

case "$GITHUB_EVENT_NAME:$GITHUB_REF" in
  pull_request:refs/pull/*/merge)
    [[ "$workflow" == ci ]] || deny
    matches '.pull_request.user.id == 1491053 and
             .pull_request.head.repo.id == .repository.id and
             .pull_request.head.ref == "staging" and .pull_request.base.ref == "main"'
    ;;
  workflow_dispatch:refs/heads/main|workflow_dispatch:refs/heads/staging)
    matches 'true'
    ;;
  workflow_dispatch:refs/heads/nightly|workflow_dispatch:refs/heads/canary)
    [[ "$workflow" == prerelease ]] || deny
    matches 'true'
    ;;
  push:refs/heads/nightly|push:refs/heads/canary)
    [[ "$workflow" == prerelease ]] || deny
    matches '.ref == env.GITHUB_REF and .deleted == false'
    ;;
  push:refs/tags/v*)
    [[ "$workflow" == release ]] || deny
    matches '.ref == env.GITHUB_REF and .deleted == false'
    ;;
  *) deny ;;
esac
