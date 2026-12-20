# Matie Takeaway Agent API

Use a signed-in owner context. A Personal Site exposes private MCP tools at `/mcp` and HTTP under `/api/personal/travel/`. The main site uses `/api/mate/matie/travel/` for the selected Matie. A linked Playground uses its existing scoped client under `/api/matie/playground/travel/`. Never send private state to the public catalogue or replay one instance's command against another.

On a Personal Site, `GET /api/personal/capabilities` lists `local-takeaway` once the game tables are available. If storage is missing, leave the order untouched and report that the Site needs its Takeaway migration.

## Read and preview

| Private MCP tool | HTTP relative to the travel base | Input |
| --- | --- | --- |
| `matie_takeaway_state` | `GET takeaway-game/` | Empty object |
| `matie_takeaway_browse` | `GET takeaway/?city=singapore&query=rice&offset=0` | Optional `city` slug, `query` up to 80 characters, `offset` from 0 to 5000 |
| `matie_takeaway_route` | `GET takeaway-route/?shops=shop1,shop2` | `ids` with 1–24 published shop IDs |

Use the returned `nextOffset` to page. Take `shopId` from `shops[].id` and `dish` from `shops[].dishes[].name`. A menu contains published examples. It does not indicate real delivery service, opening hours or guaranteed availability.

`matie_takeaway_menu`, `matie_takeaway_dishes` and `matie_takeaway_stops` on the public catalogue are read-only. Exact dish verification takes `choices` containing only `shopId` and `dish`. Order IDs, quantities, Taste, call details and wallet data stay with the game.

## Owner actions

For HTTP, POST JSON to `takeaway-game/` with `action` plus the listed fields. Use the existing same-origin owner session or scoped Playground client. For MCP, send only the fields in the last column. Every successful action returns the updated game view.

| Private MCP tool | HTTP action | Fields |
| --- | --- | --- |
| `matie_takeaway_order` | `order` | `version`, new UUID `requestKey`, `items`, optional `note` of `cozy`, `bold` or `fresh` |
| `matie_takeaway_cheer` | `cheer` | `orderId` and current `version` |
| `matie_takeaway_call` | `call` | `orderId` and `reply` of `answer` or `decline` |
| `matie_takeaway_unpack` | `unpack` | `orderId` |
| `matie_takeaway_exchange` | `exchange` | `version`, new UUID `requestKey` and positive integer `coins` |

Example HTTP body for one order. Replace the sample identifiers, dish and version with the live menu, a fresh UUID and the current state.

```json
{
  "action": "order",
  "version": 0,
  "requestKey": "f19e62f4-d3da-488c-8d02-14f1cf191058",
  "items": [{"shopId": "shop1", "dish": "Rice bowl", "quantity": 1}],
  "note": "cozy"
}
```

Combine duplicate dishes into one line. Each order supports 1–24 distinct shop and dish pairs with quantities of 1–9. The server supplies prices, times and rewards. Never send payment details. The order is free even with multiple restaurants. Only one bag can be active.

## Time, rewards and retries

- Use `active.id` for `orderId`. `active.duration` is the original random duration in seconds. `serverTime`, `tracking.callAt`, `tracking.ringUntil` and `tracking.arrivesAt` are epoch milliseconds. `tracking.remaining` and `tracking.cooldown` are seconds. Read fresh state after a cheer. It changes the expected arrival and can advance a future call.
- Delivery stages 0–4 mean accepted, cooking, on the way, nearby and arrived. Respond only while `tracking.call` is `ringing`. The call rings for up to 24 seconds. Wait until `tracking.remaining` is zero to unpack. Avoid polling every second.
- Inspect `receipts[0].award`, `gift` if present, `book`, `bucks`, `coins`, `today` and `earned` after unpacking. The UTC day of unpacking sets the reward. For one Travel coin send `coins: 1`. A balance of $1,250 becomes $250 plus one Travel coin. Exchanges never reset today's earnings.
- After a lost response, read state and reconcile the same `requestKey` or `orderId`. If needed, retry the identical request. Keep its original version. Never generate a fresh key for an uncertain outcome. A 409 can mean a changed menu, stale version, closed call window, cooldown, pending delivery or insufficient Bucks. Read the current state before acting again. Stop on lost access or a changed owner.
