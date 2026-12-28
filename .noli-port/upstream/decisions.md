# Mobile comparison and feature decisions

## Desktop parity for Noli Mobile 0.2.1

| Area | Starting point | Mobile decision |
| --- | --- | --- |
| Identity | The same icon could stand for a service, a coding agent and its models. Unknown providers could look like OpenAI. | Use local agent artwork, service marks for accounts, model makers behind routers, account initials and a neutral fallback. Preserve a custom name and qualify ambiguous labels. |
| Model selection | Group substring search and raw catalog IDs in secondary views | Match aliases, names, IDs and provider labels. Rank closer matches first. Preserve the account, slug and options on the wire. Use the same labels in usage, mentions, timeline and picker. |
| Appearance | Six palettes, glossy swatches, a selection bar on open threads | Twelve desktop palettes with paired light and dark samples. Carry the selection bar into settings. Keep Evergruv, Inter, JetBrains Mono, the mascot, native sheets and split navigation. Use the dot meter for effort, a focus edge on the composer and a distinct frame on live approvals. |
| Activity | A mix of fixed status colors, solid dots, native summary icons and a shimmer over live tools | Use the theme’s status inks, agent and shelf glyphs, waiting clock, tool letters and dotted live scan. Preserve readable names, native menus, row heights and motion preferences. |
| Usage | Cost and Tokens scan transcripts. Limits reads provider windows. | Give the server’s turn ledger its own read scope and machine filter. Group by project, model, provider, account, machine or thread. Use UTC for ledger points and the selected window’s time zone for transcripts. Show missing machines, stale answers, incomplete counts and price floors. |
| Plans and overrides | Desktop prioritizes the primary machine’s plan prices. Mobile has no primary. | Prefer prices from the first selected machine with a readable answer and loaded settings. Fill missing prices per account from the other answers. Keep plan value by account. Save rates, aliases or monthly prices on one machine and let fleet sync propagate settings. Custom model rates apply to transcripts. Ledger costs use server prices. |
| Thread usage | Context and cumulative costs use different sources. | Use the active provider’s reported context and the shared compaction and rewind logic. Read thread costs and output speed on supported machines while the report is open. Use the ledger’s thread grouping for historical periods. |
| Automation | Auto could pick a model. Per-driver switches controlled effort. | Hide the retired model from new selections. Existing drafts fall back to an available model. Respect a queued follow-up’s thread and let the host resolve a legacy creation marker. Use the machine’s Labs switch, new-thread default and maximum automatic effort. Keep manual choices. |
| Friends | Guest names and counts without a way to review pending suggestions | Add a machine-specific Friends sheet and thread menu on capable hosts. Read shared history and live text, suggest with files, review, send, dismiss and leave. Manage invitations and stop sharing with separate actions. Warn that stopping does not revoke unused invitations. |
| Boundaries | Mesh, vault, local device sharing, live thread references and server voice | Keep these distinct from Friends. A guest stays in the shared reader. Show transcript filenames there. Use desktop for rich media, joining and forgetting connections, provisioning and cross-machine setup. Mobile lacks access administration. |

## v0.1.17

The comparison covered 236 commits touching the React Native app since v0.1.16. The entries below group related changes by feature and identify representative upstream commits.

- v0.1.17 `0bfb0baf9` **adapt** the translation toolchain, local catalogs and test initialization. Preserve Noli’s storage gate and offline startup. Bump the client runtime and use its state layers, thread visits, history and connection shapes. Never persist the temporary Mesh port.
- v0.1.17 `c4ee2abc3`, `8488e6f31`, `631e689d3` **adapt** collapsible groups, group editing, icons and color to the mobile list, sidebar and Noli selection rules.
- v0.1.17 `8076a0da1`, `1e1cb6337`, `12de944f2` **keep** snooze, settle and pin actions on the thread title and configurable swipes.
- v0.1.17 `9e1d5c222`, `09adba803`, `6c62554d0` **adapt** provider usage filtering, multiple accounts and model mentions to the desktop identity rules.
- v0.1.17 `4466d167b`, `aafbbc2b5`, `eab4a27cb` **adapt** scheduled delivery modes, /fork and move actions. Require a usable thread and keep the outbox guard.
- v0.1.17 `48902ba84`, `d51a0e8ac`, `3e5c575ac` **keep** recovery of unsent answers, question history and ordered upload retries. Keep Noli’s file handling. Take the native paste, input flush and draft reset fixes.
- v0.1.17 `400a8abee`, `d82326e50`, `e1ae93679`, `f63a23a04`, `af958dc88` **adapt** project link icons, full URLs, file paths, copy confirmation and terminal selection. Keep the existing local file preview policy.
- v0.1.17 `79b50ac5c`, `28218e1b0`, `026692011` **defer** camera recording, raw voice messages and original-size attachments for a separate permissions, storage and device pass. Keep dictation and read-aloud.
- v0.1.17 `92a3de5ac`, `094be7564`, `ee8afcedf` **drop** upstream onboarding, hosted sign-out and push settings. Keep Mesh onboarding. Exclude relay, cloud accounts, analytics, OTA, public guest links, widgets and the parallel Nitro app.

## Next sync

The v0.1.18 comparison covered 305 further mobile commits up to `54edf6af8`. Review that release with the corresponding desktop packages. Copilot, provider administration, project tools, usage sources, group actions, compressed threads, secrets and file links depend on newer contracts or package entry points. Noli’s existing Mesh permissions still govern access.

The next 86 mobile commits through `bb6439df0` included draft concurrency, attachment size checks, foreground reconnection, insets, palette search and preview work. Revisit those with the next stable tag. Keep the native review separate from changes to the parallel app.
