---
name: matie-travel
description: Prepare and start an owner's Matie journey, inspect its travel status or saved rewards, and open a visited Venue in Mate's Table. Use the existing signed-in owner session; public visitors can see only coarse status and shared collection items.
---

# Matie Travel

Operate the travel game inside Mate's Table on the owner's instructions. This is a fictional companion using real Venues and routes, not a booking, physical purchase, GPS tracker or evidence that the owner ate at a restaurant.

## Access and entry

Use the owner's existing signed-in browser session and the instance they are using. The normal path is **Matie → Character → Playground**; the character page also has Playground. An existing private Matie is sufficient. Never publish the character or change sharing to enable travel.

The nameplate identifies the creator and Matie. The upper-right icons are **Trips status** and **View rewards**. Owners see **Takeaway** beside the **Travel** button with its suitcase icon or **Follow**. The remaining controls include Share when available and Close. Visitors cannot pack or order.

Before any travel activity, the home explains packing and exploring real places. While away, **Follow** opens the current trip. On return, **Open my bag** shows that trip’s highlight and **Later** returns to recent activity. The bag stays accessible through **Trips status**. After activity exists, **Latest adventures** scrolls icons and first-person excerpts from saved travel events and rewards; it can be paused and respects reduced motion. Click an owner update to read its illustrated **Travel diary**. Starter items alone are not travel activity. Visitor updates contain only coarse status and permitted collection finds; clicking opens their public collection.

Open and Pause controls sit to the right of the text. Clicking a story or opening/closing its diary preserves the chosen playback state; use Pause or Resume to change it. Keyboard focus and pointer hover do not stop the strip.

The current page preserves its open view in the URL: `playground=1` opens Playground; `travel=status`, `travel=rewards` or owner-only `travel=prepare` restores a panel. An owner trip UUID in `travel` restores that saved journey. Owner-only `travel=diary&travelTrip=<UUID>` restores its illustrated diary. Refresh keeps the view and skips entrance motion. Closing a panel keeps Playground open; closing Playground removes its view parameters. Unrelated page parameters are retained. An unsent bag can be restored in the same tab. Restoring it never starts a trip.

Connected personal Sites Playgrounds can operate the same official game through the scoped connection described in `matie-playground-build`. This is not a general travel API key or permission for an assistant to extract a session. Use the existing browser session or an already-authorized integration; never copy cookies, invent credentials, switch accounts or use another owner's identifiers to gain access. If the current session is absent or expired, return to normal sign-in. Public visibility is not control permission. Building/deploying/testing a Playground does not authorize Travel, departure or reward regeneration.

## Play Takeaway

Use `matie-takeway` for virtual food orders, the dish book and Bucks exchange. The owner link uses `playground=1&travel=takeaway`. **Takeaway** works during a trip. **Tap card · Free** starts a free 3–5 minute simulated delivery. Cheer to halve the remaining wait with a 60 second cooldown. The owner's Matie runs on the Travel map and can make a simulated call. A restaurant farther than 10 km uses a closer **Handoff**. No device location, real payment, Travel departure or model call is involved.

Draft bags stay on the device. The active order, 12 recent receipts, dish book, finds and Bucks belong to this Matie. Linked Playgrounds share the official state. A Personal Site has its own state. Opening a delivered bag earns integer Bucks and can add a find to **Collection**. Exchange only when asked. $1,000 in Takeaway Bucks buys one Travel coin. A dish book visit can prefill **Travel** without starting or paying for a trip.

## Prepare and depart

An instruction to inspect status or rewards does not authorize departure. When the owner asks to send Matie travelling:

1. Open Travel and read the current balance, availability and owned items. An active trip must finish before another starts.
2. Use the requested supplies, budget, item and wish. Explain the displayed total when the user has not supplied a spending limit. Travel coins are game currency, separate from payments and other Mate's Table points.
3. Choose one owned lucky item. Two are available initially; the remaining eight are unlocked by travel. Read the item's effect in the current UI instead of assuming all lucky items improve every reward.
4. Check the selected food and item at the counter, total cost and balance after packing. Submit **Let's go** once. A travel illustration appears while the server checks both directions. Wait for the saved journey and updated balance. A route failure spends nothing. If saving succeeded but the panel failed to load, **View trip status** reopens the same trip. After an interrupted response, inspect status before retrying.

Food supplies an ordinary trip for 5, 10 or 15 minutes, or an unlocked grand expedition for 1, 2 or 3 real days. Budget controls geographic reach; Matie chooses its destinations using personality, wishes, previous visits and available real Venue evidence. The displayed mode represents simulated walking, cycling or driving, not live transit information. The exact range and costs shown in the current interface take precedence over cached notes.

The standard world grants Warm Thermos after three completed ordinary trips, including eligible returning owners. The local Around town expedition requires two available places. Other expeditions require an eligible cross-city stop and enough stamina to return. Grand expeditions require three completed ordinary trips and ownership of Warm Thermos. Once eligible, the owner may pack any owned item that applies to expeditions; Thermos need not be the packed companion. Existing accepted journeys and idempotent retries remain valid.

Trips cannot be recalled. Closing the page does not stop them. Never start the next journey automatically. A failed expedition retains earlier finds but earns no completion reward.

## Inspect and reconnect

- **Trips status** shows one ticket per trip, the saved route, stage, countdown, transport, Venues, events and expedition stamina. The route outline can appear before the interactive map loads. The map keeps one canvas when switching trips. Sprite characters run in the direction of travel and rest at stops or at home. Select the stop photo to focus the map or the numbered marker to see details. At home, select a find to open it. Do not invent a location or weather report when the source is unavailable.
- **Postcards** open with a note, a corner illustration and a Matie stamp. Choose **Turn over** for the title and Venue reference. A new card can use one image model request after the text is ready. The drawing is unique to that award and saved privately. Opening a card does not call a model. Older cards and those without an image use a local design made from the stop and the award. Check the reward status and image field before reporting a successful generation.
- **Reading finds** supports a larger photo view and changing pages with the controls, arrow keys or a swipe. A failed diary still has saved trip notes. An available lucky item can open the packing view through **Pack this item**. Empty photo and postcard galleries can preselect an owned Pocket Camera or Postmark Stamp. The owner must still start the trip explicitly.
- **View rewards:** Photos, Diaries, Postcards and Collection. Collection includes Lucky items, Specialties and Collectibles. An ordinary trip guarantees a diary. The first trip earns a pin. After two eligible photo misses, the next opportunity guarantees the first photo award. Other finds are random when eligible. A generated photo or story may still be pending after the trip has returned. Retry only a failed generation when requested; this does not roll another reward.
- **Travel diary:** open through Latest adventures, choose a Journal entry, and read its saved prose, photographs and finds together. Live notes cover only places already reached; pending content is marked. Captions distinguish Matie's imagined travel photo from a Venue reference photo. **View this journey** opens the corresponding status and Venue details. Reading does not authorize departure or reward regeneration.
- **Add recommendation:** opens the existing authoring flow. A recommendation requires the human's own experience. Do not use a Matie diary or imagined travel photo as their restaurant review. Return through the supplied journey link.
- **Conversation:** use the existing Matie chat. Private travel stories are Matie's memories. An explicitly stated next-trip wish can prefill Travel for review; it does not start travel or become an enduring human food preference.
- **Notifications:** departure, encounters and return use the existing Mate's Table inbox. Do not build a second messaging workflow or send external messages.

Public visitors may see at home / away / returning and permitted collection objects. They cannot see the route, photos, diaries or postcards, including through hidden fields or private media links. A shared encounter does not grant access to another owner's itinerary.

## Existing HTTP interface

Use this only if an authorized integration already supplies the owner's authenticated session and same-origin mutation handling. Browser operation is the supported path for an assistant without such an integration. Never copy a session into a shell or a third-party service.

| Method and path | Result |
| --- | --- |
| `GET /api/mate/matie/travel/takeaway-game/` | Check the owner’s virtual order and saved Bucks. See `matie-takeway` for actions. |
| `POST /api/mate/matie/travel/options/` | Preview a theme with optional `avoid` terms and `followUp` before confirming. No charge. |
| `GET /api/mate/matie/travel/options/?theme=ordinary` | Owner-only range counts and image availability. This does not start a trip. |
| `GET /api/mate/matie/travel/state/` | Own balance, coarse status, active trip, recent history, rewards, owned items, growth and latest conversation wish. |
| `GET /api/mate/matie/travel/trips/:id/` | One owner-scoped saved journey, including an earlier trip linked from a reward. |
| `GET /api/mate/matie/travel/trips/:id/diary/` | One owner-scoped journey with its saved reward metadata for the illustrated diary; no raw image bytes. |
| `POST /api/mate/matie/travel/start/` | Validates and starts one journey; returns `{tripId,state}`. |
| `GET /api/mate/matie/travel/rewards/?kind=diary` | Own saved rewards with `items` and pagination `cursor`. Kinds: `photo`, `diary`, `postcard`, `collection`, `lucky-item`, `specialty`, `collectible`. |
| `GET /api/mate/matie/travel/rewards/:id/image/` | Owner-only photo or postcard illustration. Keep its URL private. |
| `POST /api/mate/matie/travel/rewards/:id/retry/` | Requeues the owner's failed generation; no new reward draw. |
| `GET /api/matie/travel/:slug/` | Public coarse status and permitted collection only; unavailable for private or withdrawn Maties. |

Departure body:

```json
{
  "requestKey": "a-new-UUID-for-this-deliberate-departure",
  "kind": "ordinary",
  "food": 1,
  "budget": 20,
  "luckyItem": "pocket-compass",
  "wish": "A quiet coffee stop",
  "theme": "local-favourites"
}
```

The example `requestKey` text is descriptive, not a valid UUID. Generate a real UUID and reuse it with the identical body after an uncertain response. A changed bag requires a new key only after checking that the earlier request did not start a trip. The server enforces ownership, balance, one active trip and idempotency. Never supply server time, route geometry, reward probabilities or a fabricated state.

A completed diary offers **Ask about it** and **Plan another outing**. The latter can fill an ordinary bag with a previously visited place or a similar stop. No message is sent and no journey starts until the owner confirms. A follow-up uses `followUp` with `venueId` and mode `again` or `similar`. Clear it to restore free exploration. An empty wish is neutral. Recognized exclusions narrow the available choices and do not establish dietary safety.

Budgets currently accepted are 10, 20, 40 and 60; food is 1–3. The kinds are `ordinary` and `expedition`. Expedition themes are `local-favourites`, `coffee-trail` and `long-lunch`; eligibility is reported in state. Item IDs and effects are maintained in `packages/matie-contracts/src/travel/catalog.ts` and presented in Travel's full catalog.

Honor errors: on expired sessions, sign in normally; on an active trip, inspect it; on insufficient coins, choose within the owner's budget; on missing city, use the existing profile flow; on unavailable geographic or AI sources, report the saved state accurately and avoid repeated blind retries.
