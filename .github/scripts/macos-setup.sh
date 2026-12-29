#!/usr/bin/env bash
# Select Xcode for this job only. The hosted image keeps versioned apps and
# the self-hosted Mac uses the installation selected by xcode-select.
set -euo pipefail

COCOAPODS_VERSION=1.17.0
if [ -d /Applications/Xcode_27.0.app/Contents/Developer ]; then
  export DEVELOPER_DIR=/Applications/Xcode_27.0.app/Contents/Developer
else
  DEVELOPER_DIR="$(xcode-select -p)"
  export DEVELOPER_DIR
fi

# Each tool's whole output is read before it is tested: `grep -q` stops at
# the first match, and under pipefail the writer's broken pipe fails the step.
version="$(xcodebuild -version)"
printf '%s\n' "$version"
test "$(printf '%s\n' "$version" | sed -n 1p)" = "Xcode 27.0" || { echo "Xcode 27.0 required (DEVELOPER_DIR=${DEVELOPER_DIR:-unset})"; exit 1; }
if [ -n "${GITHUB_ENV:-}" ]; then echo "DEVELOPER_DIR=$DEVELOPER_DIR" >> "$GITHUB_ENV"; fi
runtimes="$(xcrun simctl list runtimes)"
grep -q 'com\.apple\.CoreSimulator\.SimRuntime\.iOS-27-0$' <<<"$runtimes" || { echo "the iOS 27.0 simulator runtime is not installed"; exit 1; }
if [ "$(pod --version 2>/dev/null || true)" != "$COCOAPODS_VERSION" ]; then
  gem install --user-install --no-document cocoapods -v "$COCOAPODS_VERSION"
  bin="$(ruby -e 'print Gem.user_dir')/bin"
  echo "$bin" >> "${GITHUB_PATH:?}"
  export PATH="$bin:$PATH"
fi
test "$(pod --version)" = "$COCOAPODS_VERSION" || { echo "CocoaPods $COCOAPODS_VERSION required, found $(pod --version)"; exit 1; }
