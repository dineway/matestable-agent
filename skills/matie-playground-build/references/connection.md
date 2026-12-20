# Connection and deployment

## Connect from the Agent

For a run begun in Matie Create, use its registered private connection. Do not ask the owner to visit settings or copy a build prompt.

1. For a new binding, POST `playground/challenge` with `{}` and the owner action UUID. Use the returned `officialOrigin` and `proof` to write just `{"protocol":"matie-playground/1","officialOrigin":"<origin>","proof":"<proof>"}` to `public/.well-known/matie-playground.json` in the deployment project. Keep the proof stable on retry until expiry.
2. Set `playground.config.json` to the same official origin. Build the maintained connected starter in the deployment workspace. Keep the existing Site ID. Verify its public manifest and frame behavior. Never make a private site public without authority.
3. GET `playground/connection` after the challenge and read the binding version. POST `playground/connection` with the verified site root in `url` and that `version`. Re-read the binding if interrupted. Verify `onboard/status` and return its named signed-in owner URL. A visitor URL cannot grant owner access.

## Manual customization outside onboarding

1. In the existing Matestable browser session, open **Playground setup** under
   Matie settings. This connects a custom front end to the official game. For a
   fully independent game, follow the self-hosted path in matie-create instead.
2. Click **Copy build prompt** in **Build your own**. Use the prompt’s connection
   manifest, including the fallback text if the clipboard is blocked. Save only its JSON in the
   generated project's `public/.well-known/matie-playground.json`. This public
   one-time proof expires after 24 hours; it is not a session credential. Request
   a new file if it expires before activation.
3. Set `playground.config.json` to the exact `officialOrigin` from that file and
   a theme namespace. Do not copy an owner's identifier or runtime state into the
   configuration. The official service resolves the owner from the current Site
   binding.
4. Install the starter dependencies with the supported Sites setup flow and build
   its Astro Worker output (`dist/server/index.js` plus `dist/client` assets). Preserve `.openai/hosting.json` if the project is already
   registered. Use a new Site identity only for a new independent project.

The runtime needs a public Sites page for the confirmed anonymous visitor view.
Preserve an existing Site's audience and use the platform's supported access
operation when public access is authorized; never expose private owner records
in static output. A platform authentication wall is not evidence that visitors
can see the theme. Keep service bypass tokens server-side and out of this client.

## Activation and checks

Deploy through the installed Sites skill. Its returned URL is the canonical Site
root. Verify the deployed page, well-known manifest, framing behavior and public
asset loading. The manifest's proof plus the signed-in Matestable owner verifies
control of that exact deployment; a Sites hostname alone does not.

In **Playground setup**, switch off **Use official Playground**, fill
**Custom site address** and click **Verify and connect**. This verifies the manifest and atomically replaces the
binding. Old privileged access ends immediately. A failed check leaves the
current binding intact. Enter through **Open Playground** on Mate’s Table for
the owner session. **View as a visitor** opens the standalone public address.
Re-saving the same root URL or rolling back code at that
address does not rotate the binding. The skill performs this step after a
successful deployment instead of asking the user to copy the address.

Open Playground from its normal entry and open the Site directly. Direct owner
use offers **Connect your Matie**, which navigates to Matestable for login and
returns with a short-lived one-time code. The code is tied to the browser's PKCE
verifier and consumed once. The iframe obtains access through its official
parent. Access tokens stay in memory, renew while active, and are always checked
against the current binding. No third-party session cookies are required. Astro reads private panels using
the current in-memory grant in the request header. The Worker forwards that
grant only to the configured official origin and only for read projections.
Neither component props nor template files contain access tokens. Panel
navigation retains the current connection; a full standalone reload may require
connecting again. A revoked grant removes private controls and private scene
state rather than silently rendering an anonymous replacement.

Check state, rewards and permitted images without preparing or starting a trip.
For a private Matie, anonymous access must fail; for a shared Matie, it must
contain only coarse status and collection. The live page has read-only polling.
Normal official background progression may happen independently of the check;
do not confuse that with permission to invoke settlement.

Test the **Open Official Playground** fallback as a public visitor or with isolated
test data. The existing official owner page can collect daily supplies or settle
due travel when opened; it is not the read-only external snapshot. Do not use that
owner fallback as a zero-mutation deployment probe on a real account.

## Current interfaces

Owner management paths are relative to the official origin and use its existing
session. Writes require its exact Origin and existing account checks. Use the
browser, not copied cookies or a fabricated CLI token.

| Method and path | Purpose |
| --- | --- |
| GET `/api/mate/matie/playground/connection/` | Current address/version and owner identity, without travel mutations. |
| POST `/api/mate/matie/playground/challenge/` | Prepare the public connection proof and official origin. |
| POST `/api/mate/matie/playground/connection/` | Save `{url,version}`; `url:null` removes the external connection. |
| POST `/api/mate/matie/playground/templates/` | Upload a reviewed source package and obtain its download link. |

The bundled `PlaygroundClient` handles the scoped external API. Its `request`
paths include `identity`, `travel/state/`, `travel/rewards/`, owner-only
`travel/trips/:id/` and `travel/trips/:id/diary/`. `image(src)` retrieves an
owner-only picture as a Blob. Extension read/write uses `extensions/:namespace`.
`identity/image` supplies the permitted canonical character frame for downloading
the sharing card without exposing private media or relying on cross-origin canvas
access. An access-loss callback lets the client remove owner controls on expiry
or revocation and offer reconnection.

`travel/open/` is an explicit Travel action and can collect normal supplies.
`travel/start/` uses the existing validated bag and idempotency key.
`travel/rewards/:id/retry/` retries a failed generation. Follow `matie-travel`
for requested game actions.

The owner can browse `travel/takeaway/`, read `travel/takeaway-game/` and look
up a `travel/takeaway-route/`. POST to `travel/takeaway-game/` only for requested
actions described in `matie-takeway`. These use the linked Matie's saved order
and wallet. Switching between the host and Site must never start a second order.

## Local development

Production accepts HTTPS roots under the supported Sites hostname structure.
During local development only, `MATIE_PLAYGROUND_DEV_ORIGINS` may list exact
loopback origins for isolated integration tests. This allowance is disabled in
production. Test with a separate local database, not real-owner spending.

An HTTPS Site cannot be assumed to reach a private local development server in
every browser. Verify the actual browser's local-network behavior. Local tests
do not prove the new official endpoints are deployed to production. Report that
deployment prerequisite instead of exposing credentials or replacing real data
with fixtures in the published client.
