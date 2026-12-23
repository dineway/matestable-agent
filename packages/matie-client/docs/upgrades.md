# Updating an existing Matie instance

An update keeps the same Site, owner, audience, storage, secrets and saved state.
The client/server packages carry common changes. Owner themes, components,
adapters and game rules remain source files outside `node_modules`.

The Node-only `matie-upgrade` command prepares a Git patch and a JSON report. It
does not install dependencies, touch a database, invoke a model, register a Site
or deploy. Use it from the selected target client SDK, not a floating `latest`.
Git and Node 22 or later are required. Never import this entry into a browser or
Worker handler.

## Upgrading the independent Playground to 0.4

Back up the existing Site first. Keep its private audience, owner, data, installed
look and model settings. Apply the next three migrations in order from the same
migration chain the Site already uses.

| Storage layout | Conversation organization | Staged chat files | Saved places |
| --- | --- | --- | --- |
| Server SDK | `0028_chat_preferences.sql` | `0029_chat_uploads.sql` | `0030_saved_venues.sql` |
| Independent Astro starter | `0025_chat_preferences.sql` | `0026_chat_uploads.sql` | `0027_saved_venues.sql` |

Use only one row of that table. The chat worker must share the Site’s D1 database
and private R2 bucket. Update its bindings and code if background replies are
enabled. Keep the existing worker name and queue. The Site's assets binding
lets exports include a verified copy of the current installed character.

Open a saved conversation and try a draft before closing the panel. Reopen it
and check the draft. Verify the saved model without reading credentials. Send
a short test only when the owner has authorized a request. A connected
Playground uses the official account and requires no independent migration.

## Update prompts in ChatGPT Sites

The independent and connected starters check the published SDK set after the
owner opens the Playground. Select **Update available** in the bottom right
to copy the prompt. A check mark and a brief message confirm success.
Paste the prompt in ChatGPT and send it. If copying is blocked, enable
clipboard access or open the Site in its own tab and try again.
Visitors and up-to-date Sites see no notice.

When an owner sends the prompt, resolve the exact Site URL and confirm its
existing audience, source revision and template type. Use its recorded
`sdk-artifacts.json` to identify the baseline. Use the published
[release manifest](https://matestable.com/skills/matie-release.json) to verify
the target. The [independent starter](https://github.com/dineway/matestable-agent/tree/main/skills/matie-create/assets/starter)
and [connected starter](https://github.com/dineway/matestable-agent/tree/main/skills/matie-playground-build/assets/starter)
must match their respective manifests. Follow the upgrade process below.
Keep the current Site identity, authentication, storage, grants, visibility,
custom assets and theme. Stop if the Site or baseline is ambiguous. Verify
the published Site and its saved identity without placing an order or
starting a trip.

## Inputs and preparation

Obtain the existing Site checkout through the current Sites source helper. Keep
its returned checkout path. Obtain a clean template for its recorded release and
a clean target template from the selected trusted release. These comparison
templates must be separate directories, not replacements for the owner's files.
The baseline's `sdk-artifacts.json` or legacy `shared-source.json` must match the
instance's recorded release. A manifest hash establishes matching bytes; it does
not establish that an arbitrary downloaded template is trustworthy.

```sh
node /path/to/target-client-sdk/scripts/prepare-upgrade.mjs \
  --project /path/to/existing-site \
  --baseline /path/to/clean-previous-template \
  --release /path/to/clean-target-template \
  --output /path/to/new-private-review-directory
```

The same helper is exported as `prepareMatieUpgrade` from
`@matestable/matie-client-sdk/upgrade`. Its options are `projectDirectory`,
`baselineDirectory`, `releaseDirectory`, `outputDirectory` and optional
`allowUnpublished`. The command accepts `--allow-unpublished` only for explicitly
testing bundled candidates. A local candidate requires independent verification before publication. Published target manifests require exact registry versions in both npm
dependencies and overrides. Always verify a registry install separately.

The output directory must be new and outside all inputs. It contains
`report.json`, and `upgrade.patch` only when `ready` is true. Exit status 2 means
the report contains conflicts; 1 means preparation failed. Neither case changes
the input directories. Keep the review directory private: its patch can contain
owner source and deployment identity. Secrets and runtime directories are never
scanned or copied by this helper.

## What changes and what stays

- Template dependencies, development dependencies, overrides, scripts and engine
  requirements are merged by key against the recorded baseline. Owner-added keys
  stay intact; conflicting owner edits are reported. This also removes obsolete
  framework packages when an unchanged React/Vinext host becomes an Astro host.
  Recorded release metadata, known thin wiring, missing default configuration,
  asset ownership and appended SDK migrations participate in the same patch.
- Known wiring uses Git's three-way merge. Non-overlapping edits survive; a
  conflicting edit, deleted customized entry or owner SDK fork is reported.
  No partial patch is emitted while conflicts remain. Port those changes to
  documented component exports or adapters, then prepare again in a new output
  directory. Do not resolve a conflict by replacing the Site with the template.
- Existing themes, game configuration and custom source remain. A missing default
  config is added once. The target may request a previously absent D1/R2 binding;
  review that manifest change and let Sites provision it. Existing identity,
  audience, capabilities and unrelated hosting fields are retained.
- Legacy `src` files are removed only when they match the verified source-copy
  baseline. Modified core is reported for explicit migration. Default artwork is
  registered with the SDK asset installer; customized managed artwork must first
  move to an owner path with its references updated. Unknown custom files remain;
  build/type checks must catch references to retired core paths.
- Applied native SQL, journal entries, owner migrations and snapshots are not
  replaced. New SDK migrations append after owner migrations, with fresh native
  indices and increasing journal timestamps. The source-to-native migration map
  records the retained SDK identities. Changed, missing or unrecognized applied
  SDK SQL requires reconciliation rather than a destructive reset.
- The lockfile is deliberately not replaced with a template lockfile. Regenerate
  it for the resulting owner dependency set, then install reproducibly. Retained
  old vendor archives are harmless and can be removed separately after recovery
  requirements and all references have been checked.

## Apply, verify and deploy

1. Review the report and patch. Save the original source and lockfile privately.
   Before any data migration, obtain a consistent private database backup and
   record a restore procedure. Do not put that backup in deployable source. Test
   the patch and migrations on an isolated copy first; do not create a second
   live writer for the owner's Taste.
2. In the existing checkout, run `git apply --check /path/to/upgrade.patch`, then
   `git apply /path/to/upgrade.patch`. Git checks all hunks before applying them;
   do not use `--reject`, `--unsafe-paths` or force replacement. If the owner has
   edited conflicting files since preparation, regenerate the patch from their
   current source. A no-change report needs no patch application.
3. Run `npm install --package-lock-only --ignore-scripts` to reconcile the lock,
   then the current Sites `install-dependencies.mjs` helper. Keep dependency
   inputs stable during installation. Do not copy another instance's lockfile.
4. Build and type-check the resulting application. Verify preserved themes and
   custom components, model selection, Taste reads/edits, conversations and
   saved game state. Exercise newly appended migrations through the platform's
   recorded migration runner; do not execute all SQL files again.
5. Use the current Sites update workflow with the same Site identity and
   audience. Verify desktop/mobile, save/return and a non-owner request on the
   actual updated deployment. Record installed versions and before/after state.
   Official-connected UI verification must not spend coins or start a trip.

## Failure and recovery

Preparation failure leaves the original project unchanged. A patch that fails
`git apply --check` must be regenerated or reconciled. For an interrupted package
installation, retain the reconciled package/lock inputs and resume with the Sites
installer. If abandoning a source change before migrations, restore the recorded
lockfile and use `git apply --reverse --check`, then `git apply --reverse` only
when it succeeds. A reverse patch can conflict with subsequent owner edits;
preserve those edits and reconcile instead of forcing the reversal.

Source reversal never reverses database migrations. After migrations or new
writes, use a release whose code is compatible with the current schema, a forward
repair, or a coordinated data restore that accounts for every write since the
backup. Pause writers during a restore and verify one-writer custody before
reopening clients. Do not infer rollback safety from a successful build.

The helper prepares the source transition. Registry publication, release support
windows, cross-version runtime compatibility, actual platform backup/restore and
deployed upgrade acceptance require their own evidence.

## Migrating to the Matestable namespace and Astro

The current packages are `@matestable/matie-client-sdk`,
`@matestable/matie-server-sdk`, and `@matestable/matie-contracts`. The upgrade
reader recognizes the previous `@dineway-ai/matie-*` release manifests without
rewriting their recorded hashes. The generated dependency patch replaces old
names with the target release set; it does not treat renamed packages as already
installed.

The maintained UI now uses explicit `components/*.astro` exports, native browser
controllers and Astro slots. React component exports and context providers are
removed. A customized React entry cannot be mechanically merged into an Astro
page: the helper reports that file as a conflict and leaves the instance intact.
Port the custom scene or screen into an owner Astro component and connect it to
the corresponding slot before accepting the framework migration. Keep the old
checkout available until the migrated instance passes its normal saved journey.
