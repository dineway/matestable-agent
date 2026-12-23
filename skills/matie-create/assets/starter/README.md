# Personal Matie on Sites

An independent Taste Agent with private chat, inline Taste editing and a local
travel game. The owner does not need a Matestable account. Taste, conversations,
game rules and progress belong to this Site. Published restaurant evidence can
be requested from Matestable through its content API; private memory stays here.

The interface is server-rendered Astro. Application logic comes from
`@matestable/matie-client-sdk`, `@matestable/matie-server-sdk` and
`@matestable/matie-contracts`. Instance routes, authentication, theme, artwork,
rules, credentials and stored data stay outside those packages.

## Requirements and installation

Use Node.js 22.23.4 or later. This template pins Astro 7.4.7, the Cloudflare
adapter 14.4.6 and Wrangler 4.156.1. Preserve `package-lock.json`, `sdk-artifacts.json`
and the referenced archives when copying an unpublished candidate.

Use the current Sites dependency installer in a Sites workspace. For an ordinary
local checkout with the committed lockfile:

```sh
npm ci
npm run db:migrate:local
npm run dev
```

For an Agent handoff to a fresh local preview, set `MATIE_SETUP_OPEN=agent` in the deployment’s private `.dev.vars` before starting it. Remove this setting and restart after readback. The portable preview listens on `127.0.0.1:5173`. Its local authentication is
synthetic and must never be mistaken for a production sign-in. Follow the Sites
workflow to select the managed execution profile and obtain a preview URL in a
managed workspace. `npm run dev -- --host <host> --port <port> --strictPort` accepts
an explicit preview address.

## Configure your instance

- `src/pages/index.astro` renders the SDK workspace. Replace a screen or scene
  with an Astro component passed to its named slot.
- `src/lib/matie.ts` connects the request owner, D1 database, R2 media and model
  configuration to the server SDK. Sites supplies the authenticated owner header;
  another host must provide its own trusted authentication adapter.
- `matie.config.ts` sets local game defaults. Existing trips retain the rules
  captured when they started.
- `theme.css` loads after SDK styles. Keep custom artwork at separate paths.
- `src/pages/api/personal/[...path].ts` and `src/pages/mcp.ts` expose the HTTP and
  MCP adapters. Connected clients use this same Taste instance.
- `.openai/hosting.json` declares D1 `DB`, R2 `BUCKET` and the MCP capability.
  `wrangler.json` provides local bindings. Preserve the actual Site identity and
  storage when updating an existing deployment.

For a new owner-private deployment, the deployment Agent temporarily sets
`MATIE_SETUP_OPEN=agent` and uses the authenticated `matie_connect_playground`
tool to bind the Matie already created in chat. This mode disables browser
creation. Check the saved name, look, city and preferences, close setup with
`MATIE_SETUP_OPEN=0`, then use the normal owner tools. For an existing site,
preserve its owner and data. For a manual installation outside the Agent flow
only, `MATIE_SETUP_OPEN=1` enables the original signed-in owner button. Enter model credentials
only through the secure Sites secret step. `AI_GATEWAY_API_KEY` is bound to
`AI_GATEWAY_BASE_URL`; changing an endpoint does not forward an existing key to
an unrelated provider. Configure the selected model in Connections & models.
Older instances must rename their former `MATIE_MODEL_API_KEY` and
`MATIE_MODEL_BASE_URL` runtime variables when adopting this wiring; preserve
their values and keep local keys in the ignored `.dev.vars` file.
Codex subscription access uses an explicitly paired local runner with no automatic
API-key fallback. The runner must be online to complete its queued model work.
In **Connections & models → Chat model**, choose **API key** or **Local plan**.
Save a model and select **Test connection** to send a short request. This may
use credits or plan allowance. No secret is required in the browser form.

Upgrading an existing independent starter to 0.4 adds migrations
`0025_chat_preferences.sql`, `0026_chat_uploads.sql` and `0027_saved_venues.sql`. Keep its existing
migration journal, Site identity, bucket, owner and all prior migrations.

### Provision background chat on Cloudflare

Use the instance's unique Worker name and its own D1 binding in the Wrangler
configuration. The Site and its chat Worker share this D1 database and the same private R2
bucket for chat attachments. Apply the
instance's D1 migrations, then run
`node scripts/provision-chat-worker.mjs` from the template root. The script
deploys a private companion Worker in the same account. Its queue schedules
each conversation independently so two conversations can generate in parallel.
The script adds the service binding to the Astro site's configuration. Build and deploy
the Astro site after the binding is present.

For a gateway model, pass `--secrets <file>` containing the instance's
`AI_GATEWAY_API_KEY` and `AI_GATEWAY_BASE_URL`. Give the file the same secure
handling as the site's existing model secrets. The paired Codex runner uses
the existing connection records in D1. The local runner can serve two model
requests concurrently. Background jobs wait for an offline runner and resume
once it returns.

Optional image generation uses `MATIE_IMAGE_API_KEY` and `MATIE_IMAGE_BASE_URL`.
`MATIE_CONTENT_URL` selects the published content service. No production keys
belong in source, build output or a shared template.

## Build and verify

```sh
npm run check
npm run build
npm start -- --port 4173
```

The build emits the Astro Worker, browser assets and the Sites entry at
`dist/server/index.js`. `npm start` runs that built Worker locally with persisted
local bindings; it does not deploy or create a real sign-in. Generated output and
local state remain under ignored `dist/`, `.astro/`, `.wrangler/` and
`.sites-runtime/` directories.

Follow the current Sites deployment workflow to apply recorded migrations. Never
reset D1 or replay all SQL to resolve an upgrade. For owner extensions, append
schema changes with `npm run db:generate`; preserve applied migration identities.

## Update and customize

Use the selected target client package's `matie-upgrade` command with the existing
checkout and clean old/new templates. Review its patch, resolve reported conflicts,
regenerate the existing lockfile and verify an isolated copy before updating the
same Site. Modified React entries from an older template need an explicit Astro
port; the upgrade must not discard them. SQL changes append after owner migrations.

Read the installed client SDK README and `docs/upgrades.md` for slots, assets and
upgrade recovery. Read the server SDK README and `docs/api.md` for HTTP, streaming,
MCP, authentication, memory custody and custom-host adapters. Deep customization
can use these public APIs without the standard UI. Do not copy core source into
this template or edit `node_modules`.

Unpublished local archives are identified by `sdk-artifacts.json`. A passing local
build does not mean the packages are available from npm or that an existing Site
has been upgraded.
