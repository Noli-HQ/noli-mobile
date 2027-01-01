#!/usr/bin/env bash
# Publishes one nightly or canary GitHub prerelease carrying the signed Android
# APK and SHA256SUMS.txt, then prunes older prereleases on the same track to
# keep the newest 10 total. Never touches /releases/latest or v* tags.
set -euo pipefail

: "${TRACK:?TRACK must be nightly or canary}"
: "${TAG:?TAG must be set}"
: "${PRERELEASE_VERSION:?PRERELEASE_VERSION must be set}"
: "${APP_VERSION:?APP_VERSION must be set}"
: "${BUILD_NUMBER:?BUILD_NUMBER must be set}"
: "${BUNDLE_ID:?BUNDLE_ID must be set}"
: "${DIST_DIR:?DIST_DIR must be set}"
: "${GH_TOKEN:?GH_TOKEN must be set}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY must be set}"
: "${GITHUB_SHA:?GITHUB_SHA must be set}"
: "${GITHUB_REF_NAME:?GITHUB_REF_NAME must be set}"
: "${GITHUB_SERVER_URL:?GITHUB_SERVER_URL must be set}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID must be set}"

case "$TRACK" in
  nightly) track_title="Nightly" ;;
  canary) track_title="Canary" ;;
  *)
    echo "publish-prerelease.sh: unsupported TRACK '$TRACK'" >&2
    exit 2
    ;;
esac

if [[ "$TAG" != "${TRACK}-${PRERELEASE_VERSION}" ]]; then
  echo "publish-prerelease.sh: TAG ($TAG) does not match ${TRACK}-${PRERELEASE_VERSION}" >&2
  exit 1
fi

shopt -s nullglob
throwaway=("$DIST_DIR"/*throwaway-key*)
if [ "${#throwaway[@]}" -gt 0 ]; then
  echo "publish-prerelease.sh: refusing to publish throwaway-key artifacts: ${throwaway[*]}" >&2
  exit 1
fi

apk="noli-${TRACK}-${PRERELEASE_VERSION}.apk"
if [ ! -f "$DIST_DIR/$apk" ] || [ ! -f "$DIST_DIR/$apk.sha256" ]; then
  echo "publish-prerelease.sh: expected $apk and $apk.sha256 in $DIST_DIR" >&2
  ls -la "$DIST_DIR" >&2 || true
  exit 1
fi

(
  cd "$DIST_DIR"
  sha256sum -c "$apk.sha256"
  sha256sum -- "$apk" > SHA256SUMS.txt
)

# Refuse if any release (including drafts) already carries this tag.
existing="$(
  gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100" |
    jq -r --arg tag "$TAG" 'add | map(select(.tag_name == $tag)) | .[] | "\(.html_url) (draft: \(.draft))"'
)"
if [ -n "$existing" ]; then
  echo "$TAG already has a release, refusing to create another: $existing" >&2
  exit 1
fi

# Refuse if an orphan git tag already exists: GitHub's Releases API otherwise ignores --target
# and attaches the new release to the pre-existing tag's commit.
existing_tag="$(
  gh api "repos/$GITHUB_REPOSITORY/git/matching-refs/tags/$TAG" |
    jq -r --arg ref "refs/tags/$TAG" '.[] | select(.ref == $ref) | .ref'
)"
if [ -n "$existing_tag" ]; then
  echo "Tag $existing_tag already exists in $GITHUB_REPOSITORY; refusing to reuse it." >&2
  exit 1
fi

notes="$(cat <<EOF
$track_title prerelease of [\`${GITHUB_SHA::12}\`]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/commit/$GITHUB_SHA) from \`$GITHUB_REF_NAME\`. [Build log]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID).

- **Variant / Package ID:** \`$BUNDLE_ID\` (installs side-by-side with stable Noli)
- **Marketing Version:** \`$APP_VERSION\`
- **Store Build Number (\`versionCode\` / \`CFBundleVersion\`):** \`$BUILD_NUMBER\`

**Not a release.** Static checks and Android artifact verification ran; full promotion test suites did not. Sideloaded GitHub Release APKs are signed with the isolated \`$TRACK\` key and upgrade previous GitHub \`$TRACK\` installs in place (if \`$BUNDLE_ID\` is also enrolled in Google Play with a separate Google-managed app signing key, switching between GitHub APKs and Play builds requires uninstalling first).
EOF
)"

if ! gh release create "$TAG" --repo "$GITHUB_REPOSITORY" --target "$GITHUB_SHA" \
  --prerelease --latest=false \
  --title "Noli Mobile $track_title $PRERELEASE_VERSION" \
  --notes "$notes" \
  -- "$DIST_DIR/$apk" "$DIST_DIR/SHA256SUMS.txt"; then
  # Best-effort cleanup of any draft left behind if asset upload failed mid-way.
  gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100" |
    jq -r --arg tag "$TAG" 'add | map(select(.draft == true and .tag_name == $tag)) | .[].id' |
    while IFS= read -r draft_id; do
      [ -n "$draft_id" ] || continue
      gh api -X DELETE "repos/$GITHUB_REPOSITORY/releases/$draft_id" || true
    done
  exit 1
fi

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  echo "[Noli Mobile $track_title $PRERELEASE_VERSION]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/releases/tag/$TAG)" >> "$GITHUB_STEP_SUMMARY"
fi

# Best-effort pruning: the new release is already public, so a transient cleanup error must warn
# rather than fail publish-* and skip downstream TestFlight / Play uploads.
# Keep the newest 10 published prereleases for this track (this release + 9 older ones), sorted by
# published_at (falling back to created_at), excluding $TAG and drafts, matching the exact grammar.
prune_older() {
  local old_tags old_tag
  old_tags="$(
    gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100" |
      jq -r --arg track "$TRACK" --arg current "$TAG" '
        add
        | map(select(
            .prerelease == true
            and .draft == false
            and (.tag_name != $current)
            and (.tag_name | test("^" + $track + "-[0-9]+\\.[0-9]+\\.[0-9]+-" + $track + "\\.[0-9]{8}\\.[0-9]+$"))
          ))
        | sort_by(.published_at // .created_at)
        | reverse
        | .[9:]
        | .[].tag_name
      '
  )" || return 1
  while IFS= read -r old_tag; do
    [ -n "$old_tag" ] || continue
    gh release delete "$old_tag" --repo "$GITHUB_REPOSITORY" --cleanup-tag --yes ||
      echo "::warning::Failed to prune older $TRACK prerelease $old_tag" >&2
  done <<<"$old_tags"
}

if ! prune_older; then
  echo "::warning::Failed to list older $TRACK prereleases for pruning; release $TAG remains published." >&2
fi
