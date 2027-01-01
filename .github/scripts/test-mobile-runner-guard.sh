#!/usr/bin/env bash
set -euo pipefail

guard="$(dirname "$0")/mobile-runner-guard.sh"
GITHUB_EVENT_PATH="$(mktemp)"
export GITHUB_EVENT_PATH
trap 'rm -f "$GITHUB_EVENT_PATH"' EXIT
export GITHUB_REPOSITORY=Noli-HQ/noli-mobile
export GITHUB_ACTOR=MelonSmasher GITHUB_TRIGGERING_ACTOR=MelonSmasher

check() {
  local expected=$1 workflow=$2 event=$3 ref=$4 filter=${5:-.} actual=denied
  export GITHUB_EVENT_NAME="$event" GITHUB_REF="$ref"
  export GITHUB_WORKFLOW_REF="$GITHUB_REPOSITORY/.github/workflows/$workflow.yml@$ref"
  jq --arg ref "$ref" ".ref = \$ref | ($filter)" > "$GITHUB_EVENT_PATH" <<'PAYLOAD'
{
  "repository": {"id": 1519606790}, "sender": {"id": 1491053},
  "ref": "refs/tags/v0.2.1", "deleted": false,
  "pull_request": {
    "user": {"id": 1491053}, "base": {"ref": "main"},
    "head": {"repo": {"id": 1519606790}, "ref": "staging"}
  }
}
PAYLOAD
  if "$guard" 2>/dev/null; then actual=allowed; fi
  if [[ "$actual" != "$expected" ]]; then
    echo "$workflow $event $ref ($filter) was $actual, expected $expected" >&2
    exit 1
  fi
}

check allowed ci pull_request refs/pull/123/merge
check allowed release push refs/tags/v0.2.1
check allowed ci workflow_dispatch refs/heads/main
check allowed release workflow_dispatch refs/heads/staging
check allowed prerelease workflow_dispatch refs/heads/main
check allowed prerelease workflow_dispatch refs/heads/staging
check allowed prerelease workflow_dispatch refs/heads/nightly
check allowed prerelease workflow_dispatch refs/heads/canary
check allowed prerelease push refs/heads/nightly
check allowed prerelease push refs/heads/canary

check denied ci pull_request refs/pull/123/merge '.pull_request.head.repo.id = 2'
check denied ci pull_request refs/pull/123/merge '.pull_request.user.id = 2'
check denied ci pull_request refs/pull/123/merge '.pull_request.head.ref = "feature"'
check denied ci pull_request refs/pull/123/merge '.pull_request.base.ref = "staging"'
check denied ci pull_request_target refs/heads/main
check denied release push refs/tags/v0.2.1 '.deleted = true'
check denied release push refs/heads/main
check denied release push refs/heads/nightly
check denied release push refs/heads/canary
check denied ci push refs/heads/nightly
check denied ci push refs/heads/canary
check denied ci workflow_dispatch refs/heads/nightly
check denied release workflow_dispatch refs/heads/canary
check denied release workflow_dispatch refs/heads/topic
check denied prerelease pull_request refs/pull/123/merge
check denied prerelease push refs/tags/v0.2.1
check denied prerelease push refs/heads/staging
check denied prerelease push refs/heads/main
check denied prerelease push refs/heads/topic
check denied prerelease push refs/heads/nightly '.deleted = true'
check denied prerelease push refs/heads/canary '.deleted = true'
check denied prerelease push refs/heads/canary '.ref = "refs/heads/other"'
check denied prerelease workflow_dispatch refs/heads/topic
check denied prerelease push refs/heads/canary '.sender.id = 2'
check denied prerelease push refs/heads/nightly '.repository.id = 2'
check denied other workflow_dispatch refs/heads/main
check denied release workflow_dispatch refs/heads/main '.sender.id = 2'
check denied ci workflow_dispatch refs/heads/main '.repository.id = 2'
GITHUB_TRIGGERING_ACTOR=other check denied ci workflow_dispatch refs/heads/main
GITHUB_ACTOR=other check denied ci workflow_dispatch refs/heads/main
GITHUB_TRIGGERING_ACTOR=other check denied prerelease push refs/heads/canary
GITHUB_ACTOR=other check denied prerelease push refs/heads/nightly
echo "Mobile runner guard checks passed."
