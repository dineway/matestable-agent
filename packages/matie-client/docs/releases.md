# Client SDK release notes

Verify registry availability for the exact version before installing. Historical
preview versions below were local candidates, not registry releases.

## 0.4.13

- Keep Taste organization in the background. Show one useful action when a model needs reconnecting or a note needs editing. Owners can expand Taste insights to see the source notes and dismiss a suggestion.
- Share the settings menu, character fields, personality examples, Taste editor and data tools across the supported hosts. Saving a field finishes before the next view reads it.
- Resume interrupted work within the existing attempt budget. Completed batches, owner edits and privacy settings are preserved. No database migration is required for this update.
- Pair this client with server 0.4.12 and contracts 0.4.5.

## 0.4.11

- Open Taste under Matie settings. Closing a private panel returns focus to the menu trigger. Existing Taste links still work.
- Keep early settings clicks in the Playground while its scripts load. Closing the menu cancels a pending selection.
- Keep a steady window while switching settings. Scroll long content inside the panel. Each private suggestion shows its actual pattern and links back to its source notes.
- Fit the pendant between the nameplate and name when the owner controls wrap.
- Align the four Rewards scenes above filters and empty states. Use smaller Collection thumbnails and keep the full-size detail view.
- This client works with server 0.4.11 and contracts 0.4.4. No data migration is needed.

## 0.4.6 — unpublished candidate

- Choose either a Codex request or a destination file for a move. Keep transfer errors visible until retry and show only the relevant next step while a copy is read-only.
- Use with the 0.4.4 server and contracts. No new migration is required.

## 0.4.5 — unpublished candidate

- Keep the owner panel registration in optimized browser bundles. Data export, transfer tabs, Taste fields and writing editors now activate when a host imports the owner controls dynamically.
- Use with the 0.4.4 server and contracts. This change needs no additional database migration.

## 0.4.4 — unpublished candidate

- Explain which device and provider receive attached files before pairing a computer and in conversation privacy settings.
- Use the matching 0.4.4 client, server and contracts. Apply the three 0.4 migrations once.

## 0.4.3 — unpublished candidate

- Keep questions as local drafts until a model is configured. Enter focuses the connection link. A temporarily offline paired computer can still accept queued questions when background chat is enabled.
- Pair the client with the 0.4.2 server and contracts for the complete independent workspace.

## 0.4.2 — unpublished candidate

- Keep the owner's menu open and preserve focus when a delayed world or character update completes.
- Let the first settings or chat request run before speculative Takeaway loading. Opening Takeaway directly still starts the menu immediately.
- Save restaurants in the independent Playground, open a single pin and share a public link without sharing chat. Include conversations to carry saved places in a backup or transfer.
- Apply all three 0.4 migrations listed in the [upgrade guide](upgrades.md) and use matching client, server and contract packages.

## 0.4.1 — unpublished candidate

- Keep custom conversation switchers usable when the host omits the restaurant picker, upload button or conversation menu.

## 0.4.0 — unpublished candidate

- Open owner settings, Taste and conversations in the running scene. Connected scenes request a trusted Mate’s Table window for private actions.
- In independent Playgrounds, choose a model from the host’s provider or a paired computer. Save the choice before sending an explicit test.
- Organize conversations, revisit message versions, attach private files and compare up to six restaurants. Nearby search supports price, radius and recommendation filters.
- Upgrade the client, server and contracts together. Apply the two new independent migrations before enabling chat organization and uploads.

## 0.3.3

- Align the nameplate, cord and character in landscape. Keep the travel controls and recent activity clear of the pendant on short screens.

## 0.3.2 — unpublished local candidate

- The independent theme could override the landscape layout. Use 0.3.3.

## 0.3.1

- Keep Matie on the interactive pendant throughout every trip. Follow the journey from the status link or map.
- Remove the second character that ran across the park. Trip timing, rewards and saved data stay unchanged.

## 0.3.0

- Start with an in-chat Matie creation instruction and an optional suggested look.
- Keep progress read-only and remove look editing from active setup links.
- Include the chosen public sprite when building an independent site. Preserve custom art on conflicts.
- Keep the selected city editable when the live directory cannot be reached.
- Keep the first meal in the creating conversation when the Playground has no model.

## 0.2.0

- Use the version-matched contracts and server SDK with the native Astro components.
- Preserve private meal drafts on reload and keep reply recovery controls visible.
- Open populated Taste fields first and distinguish visitor access from connected owner access.
- Use the managed asset installer to preserve custom artwork during upgrades.

## 0.2.0-alpha.13 — unpublished local candidate

- Load the streamed-reply renderer with the Chat controller, including the first
  message in an empty conversation. A saved first reply no longer reports a
  missing renderer error or waits for a page reload to render Markdown.
- Includes the optional world-setup entry repair from alpha.12.

## 0.2.0-alpha.12 — unpublished local candidate

- Keep Chat and Taste reachable before a world city is configured. World settings
  opens only when selected, so closing it never immediately reopens the dialog.
- The visible city prompt remains available; Get Ready still requires a city.

## 0.2.0-alpha.11 — unpublished local candidate

- Refresh local avatar uploads added by another client.
- Keep the generation version and latest illustration coherent after settings
  conflicts and name changes, without discarding pending owner edits.
- Includes the independent Avatar capabilities introduced in alpha.8.

## 0.2.0-alpha.8 — unpublished local candidate

- Adds the independent Avatar library/upload/preview/selection and recoverable
  illustration flow using shared native SDK controls and owner-local storage.
- Keeps hosted and personal chat histories isolated. No account or history sync.
- Requires server migration 0014. Selected local avatar files cannot yet travel
  through archive v1–v3; export refuses an incomplete backup instead of dropping
  the file. Portable-asset support remains open.
- Uses client 0.2.0-alpha.8, server 0.2.0-alpha.4 and contracts 0.2.0-alpha.3.
  Local candidate only; real provider and deployed acceptance are separate.

## 0.2.0-alpha.7 — unpublished local candidate

- Restores the personal Site as a full-viewport Playground. Chat and unified
  inline Taste open in native game panels. Character, world, model and data
  settings are reached from the game's settings control.
- Keeps ordinary Astro routes, owner-scoped drafts, Escape/close navigation and
  existing private/public access boundaries. No React or copied starter core.
- Adds public PersonalGamePanel and PersonalGameMenu component exports and a
  utilities slot on TravelPlayground. Owner themes and art stay outside packages.
- Corrects responsive character sizing and removes unused space from the
  in-game Public Taste summary. Returning from settings restores keyboard focus
  to its game control. Supersedes alpha.5/alpha.6 from browser verification.
- Uses contracts 0.2.0-alpha.2 and server 0.2.0-alpha.3. This interface change
  does not claim deployed migration or real-provider acceptance.

## 0.2.0-alpha.4 — unpublished local candidate

- Uses contracts 0.2.0-alpha.2 and server 0.2.0-alpha.3. Public Taste eligibility
  now excludes legacy Places & experience evidence in both host adapters, keeping
  private location notes out of public summaries while retaining the private data.
- Carries the unchanged native Astro interface with the coherent dependency set.
  Hosted snapshot conversion is under verification; a complete hosted move UI
  and optional full hosted transcripts are not delivered by this candidate.

## 0.2.0-alpha.3 — unpublished local candidate

- Adds an explicit private-conversation choice to backups and move requests.
  Taste-only export remains version 2. Version 3 includes saved chats, failed or
  interrupted text, meal comparisons and memory receipts; it requires the new
  server and migration 0013. Existing v1/v2 bytes and handoffs are preserved.
- Restored messages show their source and cannot retry historical model requests.
  New messages can continue the conversation with current Taste safeguards.
- Explains that deleting the old private copy also deletes conversations, even
  if they were not selected for transfer. Supersedes the local alpha.1/alpha.2 clients.
- Keeps read-only restored chats free of model-setup or send-message prompts.
- Uses server/contracts 0.2.0-alpha.1. Hosted-to-personal migration adaptation and
  real-provider/deployed acceptance are not established by this candidate.

## 0.1.2

- First registry release of the native Astro client in the `@matestable` scope.
  Uses server and contracts 0.1.0. Earlier client 0.1.0, 0.1.1 and 0.1.2-rc.1
  archives were local verification candidates; their fingerprints are retained.
- Includes the native migration and unsaved-work protection below. Saving a
  character updates the workspace identity and avatar preview immediately.
- Desktop and 390px mobile acceptance covers inline Taste save/return, chat
  recovery, private/public game views and an installed-archive upgrade preserving
  owner data and custom extensions. The isolated game used synthetic content;
  this does not establish a deployed content service or real model inference.

## 0.1.1 — superseded local candidate

- Includes the native Astro migration described below and restores unsaved-work
  navigation protection for personal chat, meal requests, settings and game
  configuration when tab storage is unavailable. Confirmed saves release the
  warning; acknowledged messages retain their original retry identity.
- Uses server and contracts 0.1.0. Client 0.1.0 was a local verification candidate
  and is superseded without changing its artifact fingerprint.

## 0.1.0 — superseded local candidate

- Native Astro UI and explicit browser controllers in the Matestable namespace.
  The client has no React runtime or React peer dependency.
- Maintains unified inline Taste editing, private chat, owner-scoped recovery,
  model connections, memory portability and both Playground modes.
- Keeps independent garden scenes inside their visible stage and preserves the
  standard control styling for native links. Live journey updates retain the
  map, expanded stop details and reading position while updating the journey
  selector and completed-trip state.
- Uses `@matestable/matie-server-sdk@0.1.0` and
  `@matestable/matie-contracts@0.1.0`. Public API major 1 and existing SQL/archive
  identities remain intact. Customized React entries require an explicit Astro
  port during upgrades; they are never silently discarded.
- An npm update does not deploy Matestable's content service or an owner's Site.
  Restaurant discovery requires a reachable compatible content MCP endpoint;
  configure `MATIE_CONTENT_URL` on the host when using a separate service. Model
  inference requires the owner's configured provider or paired Codex runner.

## 0.1.0-alpha.2 — client candidate

- Refreshes an open journey's saved progress, stamina and events while preserving
  its map instance, expanded stop details and reading position. A manual progress
  action remains available after transient failures.
- Uses server and contracts alpha.1. Alpha.1 archive fingerprints are retained.
- Browser acceptance and registry publication remain required; these entries
  describe local candidates, not completed distribution.

## 0.1.0-alpha.1 — Astro migration candidate

- Moves the public packages to `@matestable/matie-client-sdk`,
  `@matestable/matie-server-sdk` and `@matestable/matie-contracts`.
- Replaces the client UI with native server-rendered Astro components, slots and
  browser controllers. React components, providers and React peer dependencies
  are removed. Headless HTTP, archive and API-major-1 contracts are retained.
- Converts both independent and official-connected starters to Astro. The
  official game remains authoritative when connected; an independent Site keeps
  its own game and memory data.
- Retains inline Taste edits, retry identities, owner-scoped drafts, streaming
  conversations and recoverable game requests. Package source and automated
  checks do not establish registry publication or deployed upgrade acceptance.

The historical preview entries below describe the previous `@dineway-ai` package
line. Their version identities and fingerprints are not reassigned to the new
namespace.

## 0.1.0-preview.26

- Lets the owner repair model access for an independent game after Taste moves
  away, while Character and Taste remain read-only. The model-only operation
  preserves prepared transfers and never changes the memory writer.
- Uses contracts preview.16 and server preview.30. Existing writable settings
  use the original endpoint; retained-copy repair requires the new server API.
- Older servers give an explicit update message and retain the edit. No fallback
  attempts to unlock Taste or alter other settings. Preview.25 is superseded.
- Local candidate testing only; online publication is deferred by the owner.

## 0.1.0-preview.24

- Explains official Playground network failures and timeouts with a recovery
  action, without automatically repeating requests or revoking owner access.
- The candidate set uses contracts preview.15 and server preview.29. The server
  updates its image-size dependency to 2.0.4; legacy archive timestamps remain
  unchanged. Registry publication and deployed owner verification remain open.

## 0.1.0-preview.23

- Uses contracts preview.15 and server preview.28, retaining legacy minute
  timestamps while using the patched validator. Existing signed archive strings
  are preserved rather than normalized during upgrade.
- Supersedes the unpublished preview.22 set, whose new validator exposed the
  timestamp compatibility gap before deployment.

## 0.1.0-preview.22 — superseded during compatibility checks

- Uses contracts preview.14 with Zod 4.6.6. The previous validator dependency is
  affected by GHSA-mrhx-c7xc-m3w5; older candidates are retained for isolated
  migration/compatibility tests, not selected as new deployment targets.
- The tested candidate set uses server `0.1.0-preview.27`. API major 1 and the
  existing archive/migration identities remain unchanged.

## 0.1.0-preview.21

- Completes the responsive textarea fix by scheduling height changes outside
  ResizeObserver delivery and including the border in the fitted height.
- Supersedes preview.20, which failed browser verification with a ResizeObserver
  loop notification. Keep its fingerprint for audit; do not select it for use.
- No API, archive or storage migration change. The tested candidate set uses
  server `0.1.0-preview.25` and contracts `0.1.0-preview.13`.

## 0.1.0-preview.20 — failed browser verification

- Inline Taste textareas resize when their available width changes, preserving
  visible multiline wording when switching between desktop and mobile layouts.
- No API, archive or storage migration change. The tested candidate set uses
  server `0.1.0-preview.25` and contracts `0.1.0-preview.13`.
- Adopt through a dependency/lockfile update. No owner theme, component, rule or
  data change is required.

## 0.1.0-preview.19

- Adds the Node-only `matie-upgrade` command and `upgrade` package export.
- Prepares reviewable source patches from an instance, a clean previous template
  and a clean target template. Supports legacy source-copy adoption, wiring
  merges, private conflict reports and append-only native migration mapping.
- Preserves owner files and never installs, migrates live data or deploys by
  itself. Read [upgrade and recovery instructions](upgrades.md).
- No API, archive or storage migration change. The tested candidate set uses
  server `0.1.0-preview.25` and contracts `0.1.0-preview.13`.
