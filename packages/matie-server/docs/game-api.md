# Personal game API version 1

The local world belongs to the personal Site. It uses no Matestable account, does not modify official balances and never turns fictional visits into human Taste. Its storage and write authority remain independent when Taste custody becomes read-only.

Apply migration `0007_game.sql` before enabling travel. The maintained Sites adapter carries it as the appended Drizzle migration `0004_game`. Do not replay or replace earlier migrations. `GET /api/personal/capabilities` advertises `local-travel` only when the required tables exist; older clients and the Taste API remain usable during adoption. An incompatible saved engine returns `TRAVEL_ENGINE_UNSUPPORTED` without altering the journey. Keep support for `matie-travel/1` when releasing future engines.

The generated [OpenAPI reference](openapi.json) includes the actual inputs and output schemas from `@matestable/matie-contracts/travel/personal-game` and `travel/schemas`. Defaults mount at `/api/personal`; the host may configure `basePath`. Authentication, Origin checks, body limits and no-store responses follow [Taste API](taste-api.md). Every operation requires the verified owner except the explicitly opted-in `travel/showcase`. Maintenance keys cannot access or control a game.

| Method and path | Meaning |
| --- | --- |
| GET `travel/state` | Initialize a local world if absent, apply due settlement and return owner progress, configuration, current trip, recent history and rewards. No content service is required. |
| GET/POST `travel/config` | Read or save `{version, city, showcase, rules}`. Stale versions fail with 409. Settings do not reset an existing balance. |
| POST `travel/open` | Prepare the world and collect available daily supplies once per UTC day. No accumulation for missed days and no departure. |
| GET `travel/cities` | Read supported public cities and their available map positions. A virtual city position is not a user's home address. |
| POST `travel/options` | Preview budget tiers with optional exclusions and a return or similar-place plan. The private filters stay out of the URL. No coins are spent. |
| GET `travel/options?theme=ordinary` | Preview places in each budget tier for an owner. Includes the count of new places and whether an image provider is configured. |
| POST `travel/start` | Accept `{requestKey, kind, food, budget, luckyItem, wish, theme, followUp?}`; return `{tripId,state}` only after source preparation and atomic spending succeed. |
| GET `travel/trips/{id}` | Read a private saved trip, its frozen rules and `engineVersion`. |
| GET `travel/trips/{id}/diary` | Read its virtual itinerary and reward records. |
| GET `travel/rewards?kind=…&cursor=…` | Read up to 60 records. Continue with the opaque cursor and the same kind filter. |
| GET `travel/showcase?kind=…&cursor=…` | Read the opted-in visitor projection. It does not settle a trip or change state. Private/unconfigured worlds return 404. |

`matie_game_state`, `matie_configure_game`, `matie_game_open` and `matie_game_depart` expose the same owner operations over native MCP. The departure tool uses the same input schema and request identity as HTTP. A game state read may initialize or settle; it is not advertised as a purely read-only MCP tool.

## Virtual Takeaway

Apply `0025_takeaway.sql` after the prior SDK migrations. The maintained starter appends `0022_takeaway.sql`. Check for `local-takeaway` in `capabilities`. A missing migration leaves other Travel operations available and returns `TAKEAWAY_STORAGE_REQUIRED` for the order wallet.

Use `GET travel/takeaway/` to browse and `GET travel/takeaway-route/?shops=…` for public shop IDs. Restaurants more than 10 km from the virtual home use a nearer pickup point. The game does not send a real address, location or payment. Public menu verification uses just shop IDs and dish names.

Read `GET travel/takeaway-game/` before using `POST travel/takeaway-game/`. The private `matie_takeaway_*` [MCP tools](mcp-tools.md) share the same saved game. Use the returned `version` for `order`, `cheer` and `exchange`. Use a fresh UUID `requestKey` for each order and exchange. Repeat identical inputs on a transport retry. An active order lasts 180–300 seconds before cheers. Each cheer halves the remaining time with a 60 second cooldown. A simulated call rings near halfway for up to 24 seconds. The tracking timestamps are epoch milliseconds. The countdown and cooldown use seconds.

Only `unpack` grants Bucks, dish-book progress and possible Collection finds. Replaying the same bag is safe. A virtual Matie Card covers the full fictional price. For the first three bags per UTC day the reward is `round(min(virtualCents × 0.10, 500) × (1 + min(streak × 0.05, 1)) × cardMultiplier + noteBonus)` with a $2,000 ceiling. A food note adds $50. Cards at 1, 3, 7, 14 and 30 distinct tasting days apply 1×, 1.2×, 1.5×, 1.8× and 2×. Subsequent bags halve the previous award, rounding down with a $1 floor until the $8,000 daily cap. The dollar sign denotes virtual Bucks. Each explicit `exchange` spends $1,000 per whole Travel coin. No XP is awarded.

## Rules, requests and custody

Rules start from the official defaults, then belong to the local instance. The starter's owner-controlled `matie.config.ts` supplies `gameDefaults` through `PersonalRequestContext.game.initialConfig` to seed a new world, including its starting coins. Existing saved worlds ignore later changes to that seed file; use the versioned configuration API/MCP tool for them. A first configuration call can also seed a world before its first state read. Changing `starterCoins` after creation does not mint or remove coins.

An optional `followUp` combines a previously visited `venueId` with mode `again` or `similar`. The server checks the visit and current availability. A wish can favor recognized terms or exclude them. This is a discovery aid and cannot establish ingredient safety. Leaving the wish blank applies no text preference.

The default ordinary return is capped at the cost of the bag. A personal override of the completion grant remains explicit. The configured trip milestone grants the Warm Thermos once, including for older eligible owners. The first trip brings a pin. After two eligible photo misses, the third eligible window awards the first photo. Rendering can still fail and be retried on the existing award. Photo, postcard and specialty draws consider eligible stops throughout the window, with at most one draw per kind.

The `city-trail` expedition visits two or more places in the same city. The other expedition themes leave the city. For the standard planner the full route, weather and stamina are checked before a departure is accepted. Equivalent budget tiers are identified in the packing preview. Changes in availability can require the player to review their bag again.

Each accepted departure freezes the complete itinerary, public source references, selected bag, random seed, numeric rules and engine version. Later configuration changes affect new departures. Unsupported engine versions must not be silently interpreted using a different ruleset. Keep user configuration, themes and component replacements outside the installed packages.

Persist a requestKey UUID before sending a departure. Replaying the same key and bag returns the existing trip without retrieving more content or spending again. A changed bag with that key fails with `TRAVEL_REQUEST_CHANGED`; create a new key only for an intentional new departure. Concurrent different departures cannot both spend: the account version and one-active-trip constraint fence the entire D1 batch.

Settlement replays due milestones in timeline order inside an atomic batch. Coins, progress, events and rewards either commit together or remain unchanged. A failed or interrupted batch is safe to retry. No server timer or native scheduler is required; owner reads, visits or an authorized Agent's calls can wake the world. A visitor projection never performs those mutations.

## Public sources and outages

The default adapter retrieves anonymous Matestable content, validates published restaurant coordinates and source revisions, and uses the same route/weather adapter as the hosted game. Requests never forward private Taste, user identity or model credentials. The initial retrieval is bounded to six candidates in each of up to three nearby cities, not a claim of exhaustive restaurant coverage. New sources are validated again before spending. Missing or withdrawn sources are not invented.

Routing and weather have separate expiry-bound caches. Already-started trips use saved context and can finish during a content outage. A new departure fails without spending if content or a usable real route is unavailable; the owner can still inspect Taste, settings, history and exports. Unknown weather remains unknown.

The content client's default endpoint is the official public service. `MATIE_CONTENT_URL` is an explicit host setting for a compatible deployment, including local development; it is never a fallback chosen after a failure. Remote endpoints require HTTPS, credentials/query keys are rejected, redirects fail and no owner credentials are forwarded.

## Sharing and generated media

Showcase is off by default and separate from the website's hosting audience. Both must permit visitors before sharing is usable. Public responses contain only the character, coarse activity and redacted lucky items, specialties and collectibles. They omit coins, private trip IDs, wishes, precise positions, diaries, chat, models and Taste. Public pagination does not encode private trip IDs.

`ready`, `pending` and `failed` are distinct reward states. Core settlement persists source context for diary/photo/postcard work; a pending record is not proof that its media has been generated. Apply additive migration `0008_game_media.sql` (native Sites migration `0005_game_media`) for the processor. The `game-media` capability is advertised only after its required schema exists. Existing progression remains usable without that capability.

| Method and path | Meaning |
| --- | --- |
| GET `travel/media/status` | Read pending/running/failed/ready counts, at most 20 safe failure summaries, image settings and key/storage availability. No model call. |
| GET/POST `travel/media/settings` | Read/save `{version,image:null\|{baseUrl,model}}` under a version check. `null` disables new image generation and preserves existing pictures. Keys are never stored here. |
| POST `travel/media/run` | Run `{id?,retry?:false,steps?:1}`; steps are bounded to 1–3. Inspect returned counts/errors: HTTP 200 reports a completed attempt, not universal generation success. |
| POST `travel/rewards/{rewardId}/retry` | Explicitly retry one failed/interrupted reward; a ready result is never regenerated. |
| GET `travel/media/{rewardId}` | Return an owner-authenticated PNG with `private, no-store` and `nosniff`. The public showcase cannot open it. |

Encode reward IDs as path components. `matie_game_media_status`, `matie_configure_game_media` and `matie_finish_keepsakes` expose the same owner operations over native MCP. Existing Taste maintenance keys do not authorize any media operation. An authorized Agent Schedule can call the native tool while the browser is closed; its actual hosted connection must be verified separately. Polling a status or opening a reward does not silently run paid models.

Stories use the selected personal text model. Photos require an explicitly chosen OpenAI Images edits-compatible model that accepts two input images and a 1536 × 1024 output size, with a separately paired `MATIE_IMAGE_API_KEY` and `MATIE_IMAGE_BASE_URL`. The processor sends venue and character references to that model in a multipart request. It never forwards the provider key to an image URL or redirect. Venue sources use public HTTPS. A trusted local asset adapter can read the owner's character. The default character frame is bundled.

The venue detail tool can return a public `sceneImage` URL alongside the cover. The game saves both with the stop and falls back to the cover if the scene is unavailable. The built-in renderer sends a single frame of the avatar saved at departure on every visit. This keeps past outfits and scenery out of the new picture. When that frame cannot be loaded, the earliest private solo photo of the same avatar can supply the likeness. Group shots and other avatars are excluded. The processor rejects an unchanged reference returned by the image service.

The restaurant image supplies the architecture, palette and light sources. The model chooses the illustration technique, clothing and movement from the setting, the avatar's body and the saved conditions. A known preset supplies a bundled identity description. A city slug, visit month and latitude inform the season, with the hemispheres reversed and tropical visits kept separate from the four seasons. The saved forecast takes priority over seasonal assumptions. The prompt omits addresses, user labels and raw weather reports. The photo index remains available to custom renderers. Retries use the saved visit and can produce a new image.

Custom renderers can import `travelPhotoDirection` and `travelPhotoPrompt` from `@matestable/matie-server-sdk/travel/media-prompts`. Pass the saved context including the visited venues, the last stop's latitude and whether a fallback portrait replaces the avatar to `travelPhotoDirection`. Pass the resulting direction and companion count to `travelPhotoPrompt`. Use the venue as reference 1 and the original avatar as reference 2. Set `previousPortrait` only when reference 2 is an earlier photo. Any companions follow as separate images.

Each earned postcard is written first. When the owner has configured image generation and private storage, the same reward attempt requests one decorative drawing using the provider's image generation endpoint. The prompt uses public destination and food details, visit conditions and a per-reward variation. It omits the message, wish, avatar, identity and raw identifiers. The illustration is normalized to at most 640 pixels per side and saved on that card. The same stop can produce a new design on a later outing. A read never runs a model. Older letters and cards without a successful image use a local ornament derived from the saved stop and reward. Custom renderers can provide `postcard(prompt, signal)` alongside `photo`.

Travel photos and postcard illustrations use private blob storage through `game/media/storage` (`gameMediaR2Storage` for Sites). Declare the native `BUCKET` R2 binding when adopting this capability. Storage references never appear in the public API; the owner response supplies an authenticated API URL that follows the configured base path. Render through the personal client's transport when using custom authentication. Images accept PNG/JPEG/WebP references under 8 MB and four million pixels, then crop supported character atlases and normalize to PNG. `game/media/images` exposes the provider/reference helpers for custom runtime composition.

Each attempt claims a 150-second lease, shares a bounded 110-second call signal across up to three steps, and commits only while the same lease and owner remain current. A changed model configuration cannot publish an old attempt. Interrupted or expired work needs explicit retry because an earlier provider request may already have used allowance; exact-once provider billing is not promised. One failed reward does not block other queued rewards in the same call. Each reward is attempted at most once per call, including an explicit retry batch. Successful artifacts are immutable. Failed writes preserve factual notes, journey progress and coins. Staged blobs are cleaned immediately on failure or by bounded cleanup after the stale-attempt grace period. Missing source images remain unavailable rather than being invented.

The owner UI offers **Finish saved keepsakes** and actionable retry errors. A custom implementation can call these APIs without the UI SDK. Local fixture and Worker/D1/R2 tests verify processing and privacy; actual provider authorization and deployed Sites behavior require separate evidence.

## Raw HTTP without an SDK

Run inside an already authenticated same-origin application. An independent server must document and verify its own owner credentials; do not invent or trust a user ID sent by a client.

```js
const base = "/api/personal";
const read = async path => {
  const response = await fetch(`${base}/${path}`, { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw await response.json();
  return response.json();
};
const config = await read("travel/config");
const response = await fetch(`${base}/travel/config`, {
  method: "POST", credentials: "same-origin",
  headers: { "Content-Type": "application/json", "Matie-API-Version": "1" },
  body: JSON.stringify({ ...config, rules: { ...config.rules, ordinaryMinutesPerFood: 10 } }),
});
if (!response.ok) throw await response.json();
```

For `TRAVEL_CHANGED` or `TRAVEL_CONFIG_CHANGED`, reload saved progress before another intentional operation. For a lost departure response, reuse the original key and input. `CONTENT_UNAVAILABLE`, `CONTENT_NOT_FOUND`, `TRAVEL_SOURCE_CHANGED`, `TRAVEL_ROUTING_UNAVAILABLE`, `TRAVEL_STORAGE_REQUIRED` and `TRAVEL_ENGINE_UNSUPPORTED` are actionable failures, not empty search results or permission to reset a world.
