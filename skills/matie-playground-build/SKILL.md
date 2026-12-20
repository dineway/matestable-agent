---
name: matie-playground-build
description: Build, customize or share a personal Matie Playground on Sites, connected to Matestable's official travel game. Use for personal themes, scenes, local appearance, template copies and website updates; use matie-travel for operating journeys.
---

# Matie Playground Build

For a first-time Matie, start with `matie-create` in the Agent conversation.
Let the owner choose the character, connected play, Taste location and sign-in.
Check the verified account before asking First Taste questions. Build the
chosen front end for that Matie. Keep the existing registration and Taste store.
Local-only implementation does not authorize publishing a Site.


Create an independent personal Sites project using the bundled starter or a shared
source package. Keep the official game in Matestable. One deployment belongs to
one Matie; friends deploy separate copies.

## Before building

During Agent setup, use the verified account connection returned by Matie Create. Bind the custom frontend directly through the Agent API. Ask for changes only in the conversation. Manual site settings are for a separate owner-led customization. Never copy browser cookies into a project or Site.

Read [connection and deployment](references/connection.md) for the current
interface and the installed **Sites** skill for its supported publishing workflow.
If the official instance lacks these endpoints or Sites is unavailable, report
that dependency; do not invent credentials or substitute a local fake game.

## Create or customize

Create a fresh empty project using:

```text
node <skill>/scripts/project.mjs create <absolute-project-directory>
```

For a shared package, read [templates](references/templates.md), download it, and
use the import helper. Inspect imported code and dependencies before running
scripts. Keep Site registration, credentials and connection proofs specific to
the recipient. Do not replace an existing project's identity on an update.

The starter installs the maintained client SDK, server SDK and browser-safe
contracts as versioned npm dependencies. It is a server-rendered Astro project
with a Sites-compatible Worker entry. Change `theme.css`, `src/pages/index.astro`,
reusable custom art, and Astro components supplied to `StandalonePlayground.astro`
through its named `scene` slot. Keep
the existing minimal layout unless the owner requests otherwise. Optional
`appearance` changes only this Playground's image; keep it a redistributable
local asset when sharing a template.

Core UI, styles and default assets belong to the SDK, not an editable starter
`src` directory. The build installs default assets from the chosen SDK and stops
if a managed asset has been customized; move that customization to an owner path
and point `appearance` or a custom scene to it. Never overwrite it to force an
upgrade. Sharing retains the npm lockfile and excludes unchanged generated
assets; custom assets remain in the source package.

When maintaining this skill in the Matestable repository, change the appropriate
package, assign a new candidate version, run `pnpm package:matie-sdk`, refresh
both starter lockfiles and run `pnpm check:matie-playground` plus package tests.
Commit package code and dependency updates together. `sdk-artifacts.json` records
whether a template pins verified registry releases or unpublished local archives.
A local build is not proof of registry delivery or a supported Site upgrade.
Preserve the owner's Site identity, custom files and
current game state during an intentional dependency update and redeployment.

For an existing source-copy or SDK installation, read the selected target client
SDK's `docs/upgrades.md` and run its `matie-upgrade` helper against the owner's
checkout, the clean recorded baseline and a clean target template. Review the
generated patch; preserve and port reported custom core edits before applying.
Reconcile the owner's npm lockfile and use the existing Sites update workflow.
The helper does not change official game data or replace the Site identity.

The page receives an authorized `snapshot` with `owner` and `extension`; pass
these to custom Astro scene components. Browser scene controllers obtain the
connected client through `browserClient(element)` from the client SDK's
`browser/environment` export. Read `extensions/<namespace>` and save non-core
state with `request("extensions/<namespace>", { public, private, version })`.
Listen for the bubbling `matie:official-ready` event if a custom controller needs
to react after an authorized view is inserted. Public fields
are visible to visitors; private fields are not. Saves are limited to 64 KB per
namespace and 16 namespaces per owner. On a version conflict, reload and reconcile
instead of overwriting someone else's changes. Do not reset newer state after a
website rollback.

Themes, decoration, rooms and visual weather effects may run locally. Official
rules, settings, coins, items, reward probabilities, trips, diaries, photos and
memories must come from official interfaces. Do not modify the starter's game
catalog to invent new rules or make a scene save authoritative. Never author a
travel outcome, start a journey or retry media generation as a deployment test.
For Takeaway, check the menu and read-only state. Use `matie-takeway` for requested
orders, calls, cheers, unpacking and Bucks exchanges on the owner's current Matie.

## Deploy and enable

Follow the connection reference and native Sites workflow. Prepare the owner's
connection manifest, build, deploy, verify the real page and its connection, then
save the deployed root address in Matie settings. Perform this automatically
through the signed-in browser; the owner should not have to copy the URL manually.
Keep an existing connection in place until the candidate validates successfully.

Verify desktop/mobile, standalone/iframe, private/public separation and recovery.
Use the read-only snapshot endpoints for deployment smoke. Do not click **Get
Ready**, **Start trip** or generation retry during that smoke: they are actual
game actions. Opening a connection or taking screenshots must not grant supplies,
settle travel, create a trip or spend coins.

Visitors may see the owner's environment, coarse travel status and shared
collection items only. Never bundle private travel records into frontend assets
or weaken the API to make a picture load.

## Update, recover and share

Edit and redeploy the same Sites project for changes; use Sites history for
rollback. Code versions do not rewind official progress. Replacing the configured
Site revokes the old Site's private reads and game actions. Clearing the address
returns to the official Playground and revokes external access.

If the custom Site fails, keep **Retry** and **Open Official Playground** available.
Do not switch automatically or discard the configured address.

When the owner asks to share a template, use the template reference to export,
review and upload code, necessary assets and defaults. Return the resulting
download link. Exclude runtime decoration, private records, session data, secrets
and the owner's connection proof. Do not publish a directory or send the link to
other people unless asked.
