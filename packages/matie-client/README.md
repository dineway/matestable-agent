# @matestable/matie-client-sdk

Build a personal Matie interface in Astro, or connect a custom interface to the Matie HTTP API. The SDK provides Taste components, inline editing, recoverable drafts, chat and travel presentation, shared styles, and managed default assets. Private memory and model execution belong to the server; they are not stored in this package.

Use this package when your application should share Matie's maintained interface while retaining its own routes, authentication, theme, artwork and extensions. For a completely different interface, use the headless client and the documented HTTP contracts.

## Install

```sh
npm install @matestable/matie-client-sdk @matestable/matie-contracts
```

Use Astro 7 and Node.js 22.23.4 or later for the Astro components and build helpers. Pin an explicit tested SDK release set and commit your dependency lockfile. The headless client uses standard Fetch APIs and can run in a browser, Node.js or a Worker.

An authenticated Matie API must already exist. The companion [`@matestable/matie-server-sdk`](https://www.npmjs.com/package/@matestable/matie-server-sdk) provides the personal runtime and Astro route adapters. Installing this client does not create an account, database, model subscription or API credential.

`PlaygroundCharacter.astro` renders the draggable avatar pendant, its nameplate and the smaller name below it inside a Playground stage. Pass `name`, `image` and optionally `owner`. For an official identity, pass the host's read-only `cityNumber`. Independent Sites omit the number.

## Render Taste in Astro

Configure the server adapter as described in the server SDK README. This page uses that adapter directly during rendering, avoiding an HTTP request from the server back to itself:

```astro
---
import { createMatieClient } from '@matestable/matie-client-sdk';
import TasteCabinets from '@matestable/matie-client-sdk/components/TasteCabinets.astro';
import '@matestable/matie-client-sdk/tokens.css';
import '@matestable/matie-client-sdk/taste.css';
import { matie } from '../lib/matie';

const client = createMatieClient({
  baseUrl: new URL('/api/personal', Astro.url).href,
  fetch: matie.serverFetch(Astro.request),
});
const state = await client.request<{
  draftScope: string;
  writable: boolean;
}>('state');
const initial = await client.getTaste();
const cabinet = Astro.url.searchParams.get('cabinet');
const document = cabinet ? await client.getDocument(cabinet) : undefined;
const environment = {
  apiBase: '/api/personal',
  mode: 'personal' as const,
  draftScope: state.draftScope,
  writable: state.writable,
  overviewHref: '/taste',
  showEvidence: true,
};
Astro.response.headers.set('Cache-Control', 'private, no-store');
---
<TasteCabinets {initial} {document} {environment} />
```

Place this in an authenticated, server-rendered Astro route. The `state` request must succeed for the current owner before you render private information. Your host decides how to present sign-in and access errors. Do not cache private HTML for other visitors.

The component renders useful HTML on the server. Its bundled TypeScript handles inline autosave, field conflicts, tags, source inspection and owner-scoped drafts. Use it directly as an Astro component, without a `client:*` hydration directive.

`draftScope` and `writable` come from the server's current owner/custody state. They control browser behavior; the server must independently enforce access. Never substitute a public profile ID for an authenticated owner scope. `environment.headers`, when needed by a host, may contain a non-secret account precondition. Provider keys and bearer credentials must never be serialized into component props.

## Compose and customize

Public component imports use explicit `.astro` exports:

```astro
---
import TasteDocumentEditor from '@matestable/matie-client-sdk/components/TasteDocumentEditor.astro';
import MatieMascot from '@matestable/matie-client-sdk/components/MatieMascot.astro';
import IdentityIcon from '@matestable/matie-client-sdk/components/IdentityIcon.astro';
---
<MatieMascot name="Matie" size={80} />
<IdentityIcon name="taste" />
<TasteDocumentEditor {document} {environment}>
  <a slot="assistant" href="/chat">Ask my Matie</a>
  <p slot="header">My culinary notebook.</p>
</TasteDocumentEditor>
```

`TasteCabinets` exposes `assistant`, `document-header`, `notice` and `footer` slots. `TasteDocumentEditor` exposes `assistant`, `header` and a default slot. These are native Astro slots: your application owns the replacement components. `environment.overviewHref` determines navigation, and optional `assistantHref` supplies a simple assistant link when no assistant slot is provided.

Import the relevant SDK styles once, then load your own theme after them. Use documented CSS variables, slots and instance configuration instead of editing `node_modules`. Keep custom assets at owner-controlled paths. Replacing a standard screen with your own Astro component does not require copying the SDK implementation.

## Render a personal Playground

`PersonalMatie.astro` renders a full-viewport game with a Chat action in the scene.
Character, Taste, World settings, Connections & models and Data & portability
live in the settings menu. Each opens a focused native
dialog over the scene; closing it or pressing Escape returns to the Playground.
Routes remain ordinary server-rendered Astro URLs, including `?view=taste` and
`?view=chat`. Memory drafts retain their existing owner scope and navigation guard.

```astro
---
import PersonalMatie from '@matestable/matie-client-sdk/components/PersonalMatie.astro';
import '@matestable/matie-client-sdk/personal.css';
// Construct client with the authenticated server adapter shown above.
---
<PersonalMatie {client} environment={{ homeHref: '/', apiBase: '/api/personal' }} />
```

Render this at the page root without a surrounding dashboard header or sidebar.
The default owner scene supports a local travel game. Visitors only receive its
public showcase when the owner has enabled sharing; private Taste and chat are
never rendered for them.

The `playground`, `showcase`, `taste`, `chat`, `settings` and `data` slots remain
available for custom Astro content. A replacement `playground` slot owns its
game controls; use `PersonalGameMenu.astro` with the same `environment` to retain
the settings and sign-out links. `PersonalGamePanel.astro` accepts `title`,
`returnHref` and optional `kind` when an extension needs another in-game panel.
`PersonalPlayground.astro` also exposes `scene` and `controls` slots, and
`TravelPlayground.astro` exposes a `utilities` slot for auxiliary game controls.

Load owner theme overrides after SDK styles. Personal game surfaces use
`--game-surface`, `--game-sheet`, `--game-sheet-radius`, `--game-sheet-shadow`
and `--matie-park-height`, in addition to the shared color and type tokens.
Owner artwork and instance rules remain outside the SDK.

## Connect an official Playground

Use `components/StandalonePlayground.astro` with the server SDK's
`createOfficialPlayground` reader. This renders Matestable's official game state;
it does not create a local game database or copy private travel into build assets.
See the [complete Astro page and connection contract](docs/official-playground.md).

The component accepts `config`, an authorized `snapshot`, a read-only `client`,
and an optional `error`. Its `scene` slot replaces the default garden with your
own Astro component. Default styles load with the component; load instance theme
overrides afterward. Keep custom art outside managed asset paths.

## Integrate with an existing host

The standard Matie interface uses the `.astro` component exports. An existing
editor or CMS may keep its own rendering framework while placing Astro-rendered
Matie content in a slot. Keep that host adapter outside the SDK.

For small host-specific controls, the package also exports framework-independent
primitives:

| Export | Use |
| --- | --- |
| `icons` | `identityIconPaths` and `IdentityIconName` for a host SVG renderer. This export is data, not a React component. |
| `avatar/dom` | `createMatieAvatar(image?, size?, state?)` creates a native avatar element. Call `observeMatieAvatars()` once after mounting to pause off-screen animation and enable image fallback. |
| `browser/drafts` | `recoverDraft` retains validated unsaved fields under an explicit owner scope; `protectTabDraft(draft, hasWork, signal)` preserves same-tab navigation and warns before losing unsaved work. Abort the supplied signal when the host disconnects. |

Keep server authentication independent of these browser helpers. A draft scope
or avatar element is never proof of ownership.

## Use the headless client

```ts
import { createMatieClient, MatieClientError } from '@matestable/matie-client-sdk';

const matie = createMatieClient({ baseUrl: '/api/personal' });
const document = await matie.getDocument('flavour');
const field = document.fields.find(item => item.id === 'flavour:judgments');
if (!field) throw new Error('The requested Taste field does not exist.');

try {
  await matie.saveField({
    cabinet: field.cabinet,
    field: field.id,
    version: field.version,
    value: 'I enjoy gentle acidity.',
  });
} catch (error) {
  if (error instanceof MatieClientError && error.status === 409) {
    // Read the current field and ask the owner which version to keep.
  } else {
    throw error;
  }
}
```

The browser uses its existing same-origin session. Every request sends `Matie-API-Version: 1`. `request<T>(path, body?, signal?)` handles JSON; `response(path, body?, signal?, accept?)` returns the response for downloads and streaming. Paths are relative API operations, not arbitrary URLs. Server callers can supply their own `fetch` and `headers` adapters.

The client does not retry mutations automatically. A network failure does not prove that the server rolled back a write. Retain the operation's request identity and inspect saved state before retrying. `MatieClientError` includes `status` and optional domain `code`; network failures use status `0` and `MATIE_NETWORK_ERROR`. Cancellation preserves the abort error.

## Keep drafts during navigation

`recoverDraft` and `protectTabDraft` from
`@matestable/matie-client-sdk/browser/drafts` preserve unfinished input in
owner-scoped tab storage. Same-origin navigation can proceed after saving;
closing the tab still warns about unfinished work.

For an application split across origins, explicitly name the other application
origins in the fourth argument:

```ts
protectTabDraft(draft, () => Boolean(draft.value.text.trim()), lifecycle.signal, {
  navigationOrigins: ['https://matestable.com'],
});
```

Only exact origins match, including the scheme and port. This permits navigation,
not data sharing: the draft stays at its original origin and returns when the
reader revisits it in the same tab. External links and failed storage writes
retain the warning. Supply origins from trusted application configuration.

## Install default assets

Run this in a Node build script, before serving or building the site:

```js
import { installMatieAssets } from '@matestable/matie-client-sdk/assets';
await installMatieAssets('public');
```

When deploying a confirmed Matie, provide its public `preset` ID and a
`loadPreset` function to `installMatieAssets`. The personal starter uses
`fetchPresetSheet` from `@matestable/matie-server-sdk/avatar/preset` to
retrieve just that sprite at build time. A matching local copy works offline.
A different, customized file is preserved and the build reports the conflict.


The installer provides fonts, the default avatar, garden/travel artwork and the matching MapLibre worker. Serve these paths unchanged from the site root. Import `fonts.css`, `avatar.css`, `garden.css` or `travel.css` where the corresponding components are used.

The installer records managed hashes in `public/.matie-sdk-assets.json`. It updates unchanged managed files and preserves owner changes. A conflicting active asset stops installation before writes; move your customization to a separate path and configure the component to use it. Keep the asset manifest and dependency lockfile when sharing a template.

## Updates and troubleshooting

Native components emit a bubbling `matie:request-error` event from the displayed error message. Its `detail` is the original error, including HTTP status and domain code when available. A host can use this event to add its own sign-in recovery link without replacing the editor or clearing its draft. HTML fragment refreshes retain the configured owner precondition headers.

When inserting server-rendered reply fragments yourself, load their browser controller once:

```ts
import '@matestable/matie-client-sdk/browser/reply';
```

Normal `ReplyMarkdown.astro` rendering includes that controller automatically. Keep the package's `sideEffects` metadata intact: the browser modules register native custom elements and must remain in production bundles.

- **An edit returns 401/403:** sign in as the original owner and retry. Do not clear another owner's draft or reinterpret the error as a revision conflict.
- **An edit returns 409:** compare the latest saved field with the draft; choose explicitly which value to keep.
- **Taste is read-only:** review custody in Data & portability. Model access for the independent game is a separate setting.
- **Artwork or maps are missing:** run the asset installer for the installed version and verify the public URLs are served.
- **An upgrade conflicts with owner files:** resolve the reported differences; do not overwrite the instance or its data.

The Node-only `matie-upgrade` command prepares a reviewable upgrade patch without mutating the input instance or its database. Read [the upgrade guide](docs/upgrades.md), [release notes](docs/releases.md), and the server SDK's API documentation before changing a pinned installation. A package update does not automatically deploy an existing Site, migrate its data or change its model provider.

## License

MIT. See [LICENSE](LICENSE). Included font and asset notices remain with their distributed files.

The onboarding chooser uses the [Claude site icon](https://claude.com/icon.svg),
the [Hermes Agent transparent portrait](https://github.com/NousResearch/hermes-agent/blob/main/apps/bootstrap-installer/src-tauri/icons/icon.icon/Assets/art-light.png), the [Muse site icon](https://muse.ai/images/favicon/app-squiggle.svg), and the
[Grok Bot app icon](https://apps.apple.com/us/app/grok-bot/id6794501026).
The ChatGPT tab uses the OpenAI mark from [Lobe Icons](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/openai.svg),
copyright (c) 2023 LobeHub, distributed under its [MIT license](https://github.com/lobehub/lobe-icons/blob/master/LICENSE).

## Share the Avatar editor across hosts

`components/AvatarPicker.astro` provides the same native library, animated
preview, upload, explicit selection/cancel and recovery interactions for the
main site and a personal Playground. `components/CharacterTheme.astro` provides
the shared illustration controls. The instance owns its API and storage:

```astro
---
import AvatarPicker from '@matestable/matie-client-sdk/components/AvatarPicker.astro';
const environment = {
  apiBase: '/api/personal', draftScope: state.draftScope, writable: state.writable,
};
const saved = await client.request('avatar');
const library = await client.request('avatars');
---
<AvatarPicker {saved} {library} {environment} statePath="avatar" />
```

`PersonalMatie` includes this in Character settings. Hosted composition supplies
its own authenticated API base and an account-precondition header; never pass a
provider key in `environment`. File uploads use the HTTP client's existing
`request` method with a `FormData` body, leaving the multipart boundary to Fetch.
The picker emits `matie:avatar-pending`, `matie:avatar-saving`, `matie:avatar-saved`
and `matie:settings-conflict` for its host's form and navigation handling. Host
adapters may preserve their complete settings response in the saved event.

The client does not fetch another host's avatar or chat history. A personal
library consists of installed defaults and that instance's own uploads and
illustrations. See the server SDK's avatar API and storage guide when connecting
another host. Keep theme overrides after SDK styles and artwork outside managed
asset paths.

The personal Chat panel includes original-message search and expandable context
coverage. Search opens the exact saved exchange with a link back to the latest
messages. Handoff quotes link back to original-history search; these summaries
never appear as new Taste. Controls remain inside the fullscreen Playground's
chat panel and use native Astro forms and links.

Personal Taste also shows source-backed private connections inside its existing
panel. Owners can open the original field, correct a judgment inline or dismiss
an interpretation. Background work leaves the original notes available throughout. Backups
negotiate archive format 4 when available, preserving ignored interpretations;
private conversations remain an unchecked opt-in.

The personal Data panel negotiates archive v5 when available, preserving the
local Avatar library and ignored interpretations. Conversation inclusion remains
explicit. Restore supports a complete JSON backup up to 32 MB; the server also
validates its format-specific limits, references and decoded images.

## Shared owner settings

Import `owner-settings.css` and `taste.css` for a custom owner surface.
Use `components/SettingsTitle.astro` and `components/CharacterFields.astro`
inside the settings shell. The fields use the public introduction on the
official host. Pass `personal` for the private Site's form names and Avatar tab.
The `official-playground` contract exports `ownerSettings` and `characterTabs`
for consistent labels and destinations. An independent Site keeps its own URLs,
model credentials, storage and access controls.

## Taste insights and owner actions

`components/TasteConnections.astro` takes a consolidation `view`, `writable`,
`sources` (objects with `id`, `basis` and `href`), and `overviewHref`.
Use optional `offset` and `region` for pagination. When a suggestion is available,
the owner can inspect its sources, open the original fields and dismiss it
through `taste/connections/dismiss`. Keep all links on the current instance.

Pass `maintenance` to `TasteCabinets.astro` and render
`components/TasteMaintenanceStatus.astro` in its `notice` slot with `status`,
`writable` and the relevant `connectionsHref` or `publicHref`. A read-only copy,
routine work and service errors produce no notice. A known owner action gets one
short instruction. The component never runs the model. Keep connections in the
`footer` slot. The editor uses bounded status reads while work is pending and
protects drafts before replacing a view. Set `managedUpdates` when the host
already has its own subscription.

The personal wrappers fetch these projections and compose the same components;
a host using a different store supplies its own authenticated projections. The
components do not duplicate chat history or make private records public.

## Original conversation portability

Archive version 6 preserves complete Character settings and original messages,
including greetings, archived history and destination-local attachments. History
remains optional and inert after import. The native Data controls support a
recoverable file handoff without copying credentials.

The personal Character panel can download its saved animated Matie for local Codex Pet installation. `./avatar/pet` provides the portable-file builder; `./components/PersonalPet.astro` supplies the native controls inside a Matie browser environment. A Pet changes appearance only; authorize the same private Site MCP separately. See the server SDK’s `docs/codex-pet.md` for validation, installation and owner-preserving updates.

`./components/ConversationContext.astro` renders source-cited conversation
handoffs for personal or hosted clients. Pass `context`, a `sourceHref(reference)`
function that reaches the authorized original message, and optionally
`unit="messages"` for stores with separate message rows. The personal wrapper uses
original-history search; a hosted adapter can use stable message anchors. Keep
retired/partial context visible as such, without presenting it as new Taste.


### Original-message search results

Use `@matestable/matie-client-sdk/components/ChatSearchResults.astro` to render an
authorized `ChatSearchResult` from the server SDK or your own compliant adapter:

```astro
---
import ChatSearchResults from "@matestable/matie-client-sdk/components/ChatSearchResults.astro";
const { result } = Astro.props;
---
<ChatSearchResults
  result={result}
  unit="messages"
  sourceHref={hit => `/chat/${encodeURIComponent(hit.chatId)}#message-${encodeURIComponent(hit.turnId)}`}
  moreHref={result.before ? `/search?query=${encodeURIComponent(result.query)}&before=${result.before}` : undefined}
/>
```

`unit` defaults to `exchanges` for paired stores. The component escapes original
text, highlights exact matches, distinguishes the speaker and labels history as
separate from current Taste. It does not fetch data or grant access. Authorize
every search and original-message route in your adapter. Keep the original anchor
visible when opening a result, with an explicit route back to the latest messages.
The default personal UI and Matestable's authenticated search fragment both use
this component; each reads only its own instance's store.

The Taste overview also accepts an optional `startingPoint` from the owner API. Its native `components/TasteStartingPoint.astro` disclosure shows the saved library reference and supporting observations without turning the scaffold into confirmed Taste. It uses the same `TasteEnvironment` as the inline editor.
