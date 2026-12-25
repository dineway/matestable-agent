# Matie Agent

Matie is a personal food companion from [Mate’s Table](https://matestable.com/). It can remember a dining preference, use it to help choose a meal, and explain which notes it used. This repository contains the TypeScript SDKs, Agent Skills and two Astro starters.

## Create a Matie in chat

Open [Matie in ChatGPT](https://matestable.com/matie/onboard/) and select
**Start in ChatGPT**. You can also send this instruction to your Agent.

> Create my Matie with https://matestable.com/skills/matie-create/

Choose a name, starting city and look. **Show 5 more** requests five fresh
portraits. In ChatGPT, review any name or city edits in the message before
sending it. The public lookup receives only the five previous IDs and
the language. **Send to Agent** confirms the identity.

The pictures need a chat that can open a complete file from the web.
If you only see names, retry in a chat with that capability.
Then choose where to play. The Agent
checks an existing account before asking about meals. An independent Playground
needs no Mate account. You can ask your first meal question in the same chat.

The conversation uses Skills. No package upload or SDK installation is required.
The website shows progress. Creating a private site requires a host with deployment
access. The Agent uses the SDKs in that project, checks the saved Matie and
returns its owner link. A saved conversation alone cannot verify a live site.

If your ChatGPT conversation lacks deployment access, you can continue in
Codex when it can read the same private conversation and use Sites. Ask it to
[resume your approved Matie](skills/matie-create/references/independent-setup.md#continue-from-chatgpt).
Keep the conversation private. You can continue talking to your Matie while
the Playground is being prepared.

## Choose a starting point

| Goal | Start here | Where data lives |
| --- | --- | --- |
| Create a companion in chat | [Matie Create](skills/matie-create/SKILL.md) or the [progress and launch page](https://matestable.com/matie/onboard/) | Choose the Playground and Taste location in the conversation. |
| Run a standalone site | [Personal starter](skills/matie-create/assets/starter/README.md) | Your site holds Taste, chat and the game. No Mate’s Table account is required. |
| Build a custom interface for an official Matie | [Connected Playground](skills/matie-playground-build/references/connection.md) | The official service retains the game, trips and city number. The owner chooses where to keep Taste. |
| Integrate with your own host | [Server example](packages/matie-server/docs/custom-host.md) | Your host provides identity, storage and the model connection. |

## Deploy the independent Playground

The deployment Agent follows the [private deployment guide](skills/matie-create/references/independent-setup.md).
For a local development test, use Node 24.9.0 and the confirmed public look
in place of `cat/dimo`. Start from the repository root.

```sh
node skills/matie-create/scripts/prepare-template.mjs "$PWD/../my-matie" --agent cat/dimo
cd ../my-matie
npm ci
npm run db:migrate:local
```

Enable `MATIE_SETUP_OPEN=agent` in the new project's private `.dev.vars`,
run `npm run dev` and use the Skill's `local-playground` action. Verify
[the local preview](http://127.0.0.1:5173/?playground=1), remove the temporary
setting and restart. Local sign-in is synthetic. Keep the hosted Site owner-only
and use its authenticated connection. Keep private profiles out of Git.

For a connected frontend, run `node skills/matie-playground-build/scripts/project.mjs create ../my-playground` and follow the [connection guide](skills/matie-playground-build/references/connection.md). The official service retains the game.

## Use the packages

Both starters pin [client 0.4.13](https://www.npmjs.com/package/@matestable/matie-client-sdk/v/0.4.13),
[server 0.4.12](https://www.npmjs.com/package/@matestable/matie-server-sdk/v/0.4.12)
and [contracts 0.4.5](https://www.npmjs.com/package/@matestable/matie-contracts/v/0.4.5)
from npm. Run `npm ci` in the prepared starter with its lockfile.
The [release manifest](skills/matie-create/assets/starter/sdk-artifacts.json)
records the download URLs, versions and integrity checks.
The conversation uses the Skills directly.

For an existing Site, follow the [upgrade guide](packages/matie-client/docs/upgrades.md)
and preserve its storage and access settings. Independent sites upgrading from
0.3.x need three database migrations. No additional migration is required when upgrading from 0.4.4 or 0.4.5.
For faster ChatGPT plan replies, update the Site and restart the
[local runner](packages/matie-server/docs/codex-local.md) with the new server SDK.
The connected starter uses Mate’s Table
for account settings, private chat and Taste.

| npm | Source and usage |
| --- | --- |
| [@matestable/matie-contracts](https://www.npmjs.com/package/@matestable/matie-contracts) | [Browser-safe types, schemas and validation](packages/matie-contracts/README.md) |
| [@matestable/matie-client-sdk](https://www.npmjs.com/package/@matestable/matie-client-sdk) | [Fetch client, Astro components, themes and asset installation](packages/matie-client/README.md) |
| [@matestable/matie-server-sdk](https://www.npmjs.com/package/@matestable/matie-server-sdk) | [Taste, chat, MCP, storage adapters, migrations and existing installation tools](packages/matie-server/README.md) |

Use the documented exports. The API reference covers [HTTP](packages/matie-server/docs/api.md), [OpenAPI](packages/matie-server/docs/openapi.json), [MCP](packages/matie-server/docs/mcp-api.md), [portable backups](packages/matie-server/docs/portability-api.md) and [instance upgrades](packages/matie-client/docs/upgrades.md). The hosted application, private data and provider accounts are separate from this repository.

## Install the Agent Skills

The Agent can read the hosted Skills directly. For a persistent local installation,
use a trusted skills directory such as `.agents/skills/`. Keep the relative layout.
Use `matie-create` for setup and `matie-taste` for ongoing use.

| Skill | Use it for |
| --- | --- |
| [matie-create](skills/matie-create/SKILL.md) | Guided setup, account verification and handoff |
| [matie-taste](skills/matie-taste/SKILL.md) | First Taste, meal decisions and private memory management |
| [matie-playground-build](skills/matie-playground-build/SKILL.md) | A custom front end connected to an official game |
| [matie-travel](skills/matie-travel/SKILL.md) | Owner-authorized virtual journeys and rewards |
| [matie-takeway](skills/matie-takeway/SKILL.md) | The Takeaway game. The original folder name is retained for installed agents. |

`pnpm package:matie-playground` builds the public resources. The three standalone
scripts in `matie-onboard-tools.tar.gz` have no package dependencies. The full
deployment starter in `matie-create.tar.gz` is for the deployment Agent.
`matie-release.json` lists versions and hashes for cross-checking an installation.

## Develop and verify

Use pnpm 10.29.3. The workspace has been tested with Node.js 22.23.2 and the Astro starters with Node.js 24.9.0.

```sh
pnpm install --frozen-lockfile
pnpm test
```

The tests build all packages, check the HTTP and MCP inventories, verify starter pins, exercise local owner flows and install the actual archives into a clean consumer. See [release verification](RELEASING.md) for registry and packaging details.

## License

Source code and Skills are released under the [MIT License](LICENSE). Figtree is distributed under its [SIL Open Font License](packages/matie-client/assets/fonts/figtree/LICENSE). Third-party names, logos and services remain subject to their respective owners’ terms.
