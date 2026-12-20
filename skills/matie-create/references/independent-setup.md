# Deploy the independent runtime

Use the installed Sites workflow for registration, source credentials,
publication, storage migrations and plugin installation. This reference adds
only the personal runtime sequence and verification requirements. First complete
local preparation and the runtime/custody choice in [Agent onboarding](onboarding.md).
After owner binding, import the signed preparation. For an existing Site, retain
its verified owner and deployment and resume the handoff.

## Bind the owner before exposing tools

1. Run `prepare-template.mjs` into an empty staging directory. It retains the
   `DB` D1 binding but removes `mcp` from the new hosting capabilities. All MCP
   route code remains in the project.
2. From the separate empty project, run Sites `project-setup.mjs` with that
   sanitized directory as `--template-source`. Register one new private Site
   and persist its returned ID. Reuse the ID after interrupted setup; do not
   create another Site merely because a build failed.
3. Configure `MATIE_SETUP_OPEN=1` through supported hosted runtime settings.
   Keep the audience owner-private. Install, build, package and deploy through
   Sites. Opening local preview binds only its local test owner; it does not
   initialize the hosted owner or provide production verification.
4. Open the private Site. Have its owner sign in with ChatGPT and choose
   **Create my Matie**. This binds the verified Site-scoped identity. Do not
   send a synthetic identity header or set the owner directly in D1.
5. Verify that the owner reaches Playground and can reopen Taste. Set
   `MATIE_SETUP_OPEN=0`, add `mcp` to `capabilities` in `.openai/hosting.json`
   without changing its ID or other fields, and republish privately. Private
   MCP authorizes discovery as well as tool calls, so enabling it before owner
   binding can fail the platform's tool refresh.
6. Use the plugin Sites created; do not create a parallel MCP App or add a local
   bearer token configuration. If tools are unavailable, request
   `get_site(include_mcp_connection: true)` and use the supported plugin install
   flow with the returned plugin ID. Verify `matie_status` and
   `matie_taste_cabinet` after connection.

If any step fails, retain the Site ID and successful deployment/version IDs.
An uncertain owner setup is resolved by reopening the Site, not reclaiming or
resetting its data. If ownership is already bound, proceed as an update; a
different signed-in account cannot claim the instance.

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
