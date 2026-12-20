# Deploy only the independent Playground

The Matie already exists in the private conversation. Start here only after the owner has chosen independent hosting and approved what will be saved. The deployment Agent uses the real Astro starter and pinned SDKs in the Site project. Keep the private [Matie record](quick-start.md#keep-the-confirmed-matie) outside the project, public assets, links, builds and source history.

## Bind the owner through the Agent

1. Check the host for private deployment, owner authentication, storage migrations and Site tool support. Reuse the existing Site and run ID on retry. If the host cannot deploy, use the same authorized private conversation in the owner's deployment Agent. Keep the meal conversation available. Do not ask the owner to upload a file, install tools, enter answers again or click a creation button.
2. The deployment Agent retrieves [the maintained template](../../matie-create.tar.gz) or uses the checkout. Run `node scripts/prepare-template.mjs <empty-directory> --agent <confirmed collection/slug>` in `matie-create`. The deployment retains only the public artwork ID in `matie-preset.json`. Its build retrieves and verifies the matching sprite. Never include a private profile in the source. Use the supported Sites workflow with `--template-source`, persist the returned Site ID and keep the audience owner-only. Install the locked dependencies **inside the Site project**. Do not install them in the Agent workspace.
3. Open the setup window with `MATIE_SETUP_OPEN=agent` only on the new owner-private deployment. Apply migrations, build and publish through the host. Use the Site's own authenticated plugin. Until the owner binds, only `matie_connect_playground` is available. No website action can claim this mode. If the tool is unavailable, check the existing Site plugin connection and resume it. Do not change the audience or invent an owner header.
4. Invoke `matie_connect_playground` with the exact approved record as its arguments. The Site reads the host-authenticated owner and saves the name, preset, city and First Taste together. The same run is safe to retry unchanged. If another run already owns the instance, stop initialization and use its ordinary owner tools. A new profile cannot overwrite an existing world.
5. Close the window with `MATIE_SETUP_OPEN=0`. Refresh the deployment's own tools as needed. Verify `matie_status`, `matie_pet`, `matie_game_state` and the applicable `matie_taste_cabinet` against the saved answers. Reopen the owner's `/?playground=1` link. Return that link only after readback. No official number or Mate account is needed. Use [Matie Taste](../../matie-taste/SKILL.md) for the first meal here even when the site's model is unconfigured.

## Local deployment

In the separate prepared project use Node 24.9.0, run `npm ci` and `npm run db:migrate:local`. Use the local development identity on loopback only. In that new local project only, set `MATIE_SETUP_OPEN=agent` in the untracked `.dev.vars` before starting `npm run dev`, then let the Agent run `node prepare-agent.mjs local-playground --directory <private> --site http://127.0.0.1:5173` from the Skill scripts. This sends the profile directly to the local deployment, checks the saved character and game, and records the verified link. Remove that setting and restart after verification. Keep any other local secrets unchanged. A local test verifies only that local instance.

## Compatible model connection

The owner chooses an HTTPS OpenAI-compatible base URL and exact model name in
**Connections & models**. Save the endpoint there, then configure these runtime
values through the supported Sites secret-entry surface:

| Runtime name | Value |
| --- | --- |
| `AI_GATEWAY_API_KEY` | The owner's provider key, entered privately |
| `AI_GATEWAY_BASE_URL` | The exact selected base URL to which that key belongs |

This pairing prevents a later settings edit from sending an old credential to a
different provider. Model settings are not credentials. Never put a key in the
hosting manifest or a committed `.env` file. Follow the current Sites skill's
provider-specific procedure when it applies.

Make one small real request through Chat using the selected connection and
confirm the saved reply survives refresh. Diagnose a failed connection by its
safe error code; do not echo provider request headers or raw credentials. Do not
retry through a paid fallback, switch models, or fetch Codex auth files. Codex
subscription mode must pass its own supported authorization and inference test;
the compatibility key route does not verify it.
