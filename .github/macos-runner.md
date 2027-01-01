# iOS runner

The iOS simulator, TestFlight, and prerelease jobs use a dedicated Apple silicon Mac when the repository owner starts the run. Eligible runs are the owner's same-repository `staging` → `main` promotion, manual builds on `main` or `staging`, release tags pushed by the owner, and `prerelease.yml` pushes or manual dispatches on `nightly` or `canary` (plus owner `prerelease.yml` dry-run dispatches on `main` or `staging`). The release workflow still checks the tag and commit before building. Manual release runs and `prerelease.yml` dry runs (`dry_run: true`, the default) are unsigned and never upload. Other iOS jobs use GitHub's `xcode-27` image. Android and static checks stay on Linux.

## Switching runners

The Actions repository variable `MACOS_RUNNER` contains the JSON label list `["self-hosted","macOS","ARM64","noli-mobile-mac"]`. Delete the variable to send new jobs to GitHub's Macs while this Mac is offline. A queued job keeps its original labels. Restore the variable when the runner is online again.

## Service and trust

- Use a separate repository runner and launch agent for Mobile. The agent starts when its macOS user logs in. Check the service with `./svc.sh status` in its installation directory and confirm it is online under Settings → Actions → Runners.
- Keep approval required for **all outside contributors**. Review workflow changes before approving any fork run. A persistent runner shares the macOS user's access, and workflow labels alone do not isolate it.
- Before starting the service, install a reviewed copy of [the job guard](scripts/mobile-runner-guard.sh) outside both the workspace and runner installation. Set `ACTIONS_RUNNER_HOOK_JOB_STARTED` in the runner's `.env` to that copy's absolute path. Test changes with [the guard checks](scripts/test-mobile-runner-guard.sh) and update the installed copy separately. Restart the service after changing its environment.
- Give Mobile its own `RUNNER_TOOL_CACHE`, `AGENT_TOOLSDIRECTORY` and `pnpm_config_store_dir`. The [toolchain check](scripts/macos-setup.sh) uses the versioned Xcode app if present, then falls back to the Mac's selected Xcode. It validates the same Xcode, simulator and CocoaPods versions on both runners.

To verify the two iOS jobs without publishing, run **Release** manually on `staging` or `main`. Check the runner name and the pre-job hook in both job logs.
