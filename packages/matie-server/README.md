# @matestable/matie-server-sdk

Run an independent Matie Taste Agent in your own application. This package supplies private Taste storage, evidence and revisions, chat, isolated JTBD restaurant decisions, memory maintenance, portability, MCP, and the standalone travel game's rules and saved progress.

The SDK is a TypeScript library with native Astro route adapters. It runs in a host you control; installing it does not grant Matestable access to your database or model credentials. Use [`@matestable/matie-client-sdk`](https://www.npmjs.com/package/@matestable/matie-client-sdk) for the standard Astro interface, or build a client against the public HTTP and MCP contracts.

## Install and prerequisites

```sh
npm install @matestable/matie-server-sdk @matestable/matie-contracts
```

Use Node.js 22.13 or later for Node hosts and build tools. Cloudflare Worker hosts use D1 for structured storage and optional R2 for private generated media. Hosts must supply verified identity, database access, and any model connections. Pin a tested SDK release set and retain the lockfile.

Apply the package's ordered SQL migrations before serving requests. The migration files are exported as `@matestable/matie-server-sdk/migrations/*.sql`; preserve their identities and the instance's applied history. See [storage and migrations](docs/api.md) and the [custom host example](docs/custom-host.md). Do not initialize a new database over an existing owner's data.

## Mount the runtime in Astro

For a personal GPT Site using the Cloudflare adapter, create `src/lib/matie.ts`:

```ts
import { env, waitUntil } from 'cloudflare:workers';
import { createAstroMatie } from '@matestable/matie-server-sdk/astro';
import { personalD1Database } from '@matestable/matie-server-sdk/storage';
import { MatestableContentClient } from '@matestable/matie-server-sdk/content';

export const matie = createAstroMatie(request => ({
  db: personalD1Database(env.DB),
  // Sites supplies this trusted identity header after its authentication gate.
  userId: request.headers.get('oai-authenticated-user-id'),
  setupAllowed: env.MATIE_SETUP_OPEN === '1',
  modelKeyAvailable: Boolean(env.AI_GATEWAY_API_KEY),
  modelConnection: {
    apiKey: env.AI_GATEWAY_API_KEY,
    keyBaseUrl: env.AI_GATEWAY_BASE_URL,
  },
  content: new MatestableContentClient(fetch, env.MATIE_CONTENT_URL),
  defer: waitUntil,
}));
```

Declare these bindings in your host's environment types. Keep model keys in server-side secret storage. On a host other than Sites, replace the header lookup with your own verified session middleware; never trust an identity header supplied directly by an untrusted visitor. Enable initial setup only for the intended authenticated owner, then close setup.

Create `src/pages/api/personal/[...path].ts`:

```ts
import { matie } from '../../../lib/matie';
export const GET = matie.api;
export const POST = matie.api;
```

Create `src/pages/mcp.ts`:

```ts
import { matie } from '../lib/matie';
export const GET = matie.mcp;
export const POST = matie.mcp;
export const OPTIONS = matie.mcp;
```

Use Astro's `output: 'server'` and the appropriate deployment adapter. The resolver runs for each request, so identity and bindings are never shared between visitors. `matie.serverFetch(Astro.request)` lets the client SDK read the same API during server rendering without a loopback network request. It accepts only same-origin operations and retains the original request's identity.

For other hosts, call `personalRequest(request, context)` from `@matestable/matie-server-sdk/http` and `personalMcp(request, context)` from `@matestable/matie-server-sdk/mcp`. Set `basePath` when mounting HTTP outside `/api/personal`.

## Data and model boundaries

Taste stores culinary knowledge, personal judgments, exploration goals, private dining constraints and attributable evidence. An independent recommendation receives a bounded dining context rather than unrelated personal biography. Public Taste excludes private boundaries and writing instructions. Fictional travel activity is not confirmed human Taste.

Model settings select the owner's OpenAI-compatible endpoint or a paired local Codex connection. Credentials remain outside stored settings and exports. The SDK does not silently switch providers or fall back to a separately billed model. Local Codex integration requires a running authorized computer; see [local model connections](docs/codex-local.md).

Standalone travel accounting belongs to the personal database. Matestable's official game remains a separate authority. Configure local rules through `game.initialConfig`; supply private blob storage through `game.media.storage` when generating keepsakes. See [the game API](docs/game-api.md). Worker image processing requires the WASM/modules shipped by the selected image dependency.

## Public APIs

Start with [the API guide](docs/api.md). It links to the concrete operation paths, authentication, errors, revisions, request identities and recovery rules.

| Interface | Reference |
| --- | --- |
| HTTP operations and schemas | [OpenAPI](docs/openapi.json) |
| Agent tools | [MCP reference](docs/mcp-api.md) |
| Saved chat and streaming | [Chat API](docs/chat-api.md) |
| Shared Taste adapters | [Taste domain contract](docs/taste-domain.md) |
| Local evidence-aware memory selection | [Taste recall](docs/recall.md) |
| Standalone game and media | [Game API](docs/game-api.md) |
| A custom server and raw client | [Runnable host/conformance examples](docs/custom-host.md) |

Documented APIs are not anonymous access to private data. Every host must enforce the owner/session boundary and preserve same-origin mutation protection. Maintenance keys may only run maintenance and read progress; they cannot read private Taste or chat. Pairing a local model runner does not authorize it to edit Taste.

`examples/raw-client` uses Fetch without either SDK. `examples/node-host` demonstrates a Node storage/authentication adapter. `examples/conformance` exercises the public protocol; run its mutating checks only against an isolated test instance.

## Extend without copying core

Use public exports for storage, model, content and media adapters. Keep routes, credentials, themes and owner game configuration in the host. Imports into private `dist/` paths and direct database-table mutations are not supported extension APIs.

The `taste/evidence`, `taste/projection`, `taste/documents`, `taste/fields`, `taste/conversation` and `model/json-reply` exports expose shared domain behavior. Use them when adapting an existing host's persistence and orchestration. The standard personal runtime already composes these concerns.

## Portability and upgrades

Exports include sources, corrections and revisions without connection secrets. Archive v5 also carries the owned Avatar library, with validated image bytes and destination-local routes; see [Avatar portability](docs/avatar-portability.md). Transfers preserve one writable Taste instance; restored copies start read-only until the documented handoff or recovery completes. Use the transfer API rather than manually flipping storage flags.

Package versions, HTTP API major versions, database migrations and archive formats are separate. Read the selected release's compatibility and migration notes before updating. Back up data, update pinned dependencies, apply required migrations and verify the owner flow before deploying. Reverting a package version does not reverse a database migration or subsequent writes.

If a request fails after delivery, inspect persisted state and retry with its original request identity where the operation supports it. A 409 conflict requires a fresh revision and an explicit decision; it is not permission to overwrite. Keep failed model work and its saved request available for recovery.

## License

MIT. See [LICENSE](LICENSE). Source and runnable examples are included so owners can implement adapters or maintain their own versioned fork.


## Render a connected official Playground

`createOfficialPlayground(request, config)` from `official/playground` binds
read-only official API projections to one Astro request. `snapshot()` returns
identity, owner access, travel state and the selected theme extension. Its
`client.request()` permits read projections only; browser game actions use the
official API and its existing authorization. Render with the client SDK's
`StandalonePlayground.astro` component and private, no-store response headers.

`prepareAstroSites()` from `sites/astro` is a Node build integration for Astro's
Cloudflare adapter. It preserves the generated Worker and writes the
`dist/server/index.js` entry required by Sites. Use it in `astro.config.mjs`,
not in a request handler. It does not register or deploy a Site.

See [the official Playground adapter](docs/official-playground.md) for an Astro
page, access boundaries and supported customization.

## Personal avatar storage

The personal runtime includes an owner-local avatar library, validated animated
uploads, explicit selection and recoverable illustration generation. Both the
hosted site and personal client use the maintained native Avatar components.
Configure `avatars.storage` with `avatarR2Storage(bucket)` or a custom storage
adapter, apply migration 0014, and keep image-model keys in host secrets.
See [Avatar API, storage, access and current transfer limits](docs/avatars.md).
Hosted and personal chat histories remain separate; importing an explicit backup
is not a synchronization connection.

### Independent conversation context

Personal chat prepares bounded, source-cited handoffs for older conversations
and keeps the original messages searchable. Taste additions preserve context;
correction or forgetting retires historical context. Handoffs never become Taste
or enter an isolated restaurant decision. Preparation uses the selected model
and can consume allowance; cached and failed attempts have explicit reuse/retry
rules. See [chat API and limits](docs/chat-api.md#long-conversations-and-original-history)
for migration 0015, HTTP/MCP search and custom-host exports.

### Private Taste organization

`PersonalTasteMaintenance` coordinates source-backed private connections and
Public Taste within one bounded step budget. Owners can inspect current
interpretations, dismiss incorrect ones, and carry that choice through archive
version 4. Original judgments are not rewritten; source changes invalidate their
derived connections immediately. See [private organization](docs/private-consolidation.md)
for the shared domain exports, owner HTTP/MCP operations and model limits.

The `taste/consolidation` export also provides the shared model execution step
and instructions. Hosted queue/storage adapters can use these exports while
retaining their own account model and atomic source/custody guards; see
[shared hosted processing](docs/private-consolidation.md#shared-hosted-processing).

## X learning and setup recovery

Use the owner MCP tools to import attributable culinary posts and match a bundled
learning framework. Unavailable setup can resume with versioned observations;
original sources, corrections and forgotten notes remain intact. Completed setup
accepts only deliberately shared later posts. See [X learning](docs/x-learning.md)
for replay, conflict, provenance and custom-host contracts. The SDK does not fetch
X or run a timeline collector.

## Original conversation portability

Archive version 6 preserves complete Character settings and original messages,
including greetings, archived history and destination-local attachments. History
remains optional and inert after import. The native Data controls support a
recoverable file handoff without copying credentials.
See [original transcripts and file handoff](docs/original-transcripts.md) for schemas,
limits, owner APIs, migration and restore behavior.

For local desktop/terminal appearance, use [Codex Pet export and installation](docs/codex-pet.md). The owner-only identity endpoint and local installer keep private Taste, credentials and model authorization separate.

See [Starting perspectives](docs/starting-perspective.md) for bounded profile-library matching, source-only persistence and independent restoration.

## Agent-first onboarding

`matie-onboard` prepares a private local Matie/Taste before account or runtime
selection, saves resumable progress, and supports verified account connections
and signed custody handoffs. Its Node-only implementation is exported as
`@matestable/matie-server-sdk/onboarding/local`; HTTP credential handling and
scoped personal client keys have explicit `onboarding/remote` and
`onboarding/client-keys` exports. Open Matestable's `/matie/onboard/` first and
follow the maintained `matie-create` Skill. Local preparation has no official
number. An independently deployed API-key runtime does not depend on this CLI
remaining online. See [onboarding](docs/onboarding.md) for protocol boundaries.
