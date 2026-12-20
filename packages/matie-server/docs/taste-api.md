# Taste API version 1

The default personal mount is `/api/personal`; a host can set `basePath`. Requests and responses use JSON. Clients may send `Matie-API-Version: 1`; responses include that header. Unsupported requested versions return 426 before state changes. Existing callers without the header retain version 1 behavior. `GET /capabilities` reveals only the protocol major and feature names, not owner/model/private state.

All Taste operations require a verified owner session. The host authenticates the request and supplies the identity to `personalRequest`; the SDK checks instance ownership and writable custody. A personal Site uses its platform session. Another host must document its own actual authentication scheme. Never let external clients impersonate the trusted identity header. The OpenAPI `x-matie-access` annotation states this access requirement without inventing a cookie/token name that this library does not implement.

Browser writes reject a different Origin. JSON body limits and private no-store responses apply. Maintenance credentials do not grant any of the Taste read/write operations. Read-only retained copies reject writes.

| Method and relative path | Request / behavior |
| --- | --- |
| GET `taste` | Public projection, private observation summaries, custom cabinets, pending/error state. |
| GET `taste/document?cabinet=…` | Built-in/custom cabinet, `writing`, or `public`; returns field values, opaque versions and available evidence. Public here is still an owner editor, not an anonymous projection endpoint. |
| POST `taste/field` | `{cabinet, field, value, version}`; returns the updated document. Inline saves do not use the whole-instance revision. |
| POST `taste/field/reset` | `{cabinet:"public", field, version}`; resumes automatic wording. |
| POST `taste/field/add` | `{cabinet, label}`; returns the updated document. |
| POST `taste/field/remove` | `{cabinet, field, version}`; removes only custom fields and preserves memory revisions. |
| POST `taste/cabinets` | `{name}`; returns `{id}`. |
| POST `memories` | `{id, version, text}`; explicitly confirms an observation. The main-site adapter can carry its existing category/field metadata. |
| POST `taste/edit` | `{id, change:{version, text}}` or `{id, change:{version, remove:true}}`. |
| POST `taste` | `{retry:true}`; one bounded projection step, then the overview. The separate maintenance API supports full resumable task control. |

A document contains `id`, `name` and `fields`. A field has `id`, `cabinet`, `label`, `kind`, `category`, `value`, `version`, `evidence`, `tentative`, and optional preference/custom/manual indicators. Kinds are text, tags, number, currency and style. Tags are represented by their canonical comma-separated field value. The runtime schemas and TypeScript types come from `@matestable/matie-contracts/taste-ui`.

For a 409 `TASTE_CHANGED`, reload the document and let the owner keep their draft or use the saved value. Do not silently replace its version and retry a conflicting judgment. Unrelated-field races can retry internally only while that field's version remains unchanged. The server enforces this for private and public inline saves. Public text is limited to 1500 characters, private text to 2000; numeric/currency/style fields also validate against their defined preference type.

Failures return `{error, message}`. Authentication failures are 401/403, invalid input is 400, missing records 404, custody/version conflicts 409, oversized input 413 and non-JSON writes 415. Provider/background failures preserve saved explicit notes; they do not authorize switching billing routes. Do not blindly retry creates: field/cabinet names reject duplicates, but a failed acknowledgement should be reconciled by reading the current document/overview.

## Raw HTTP example without the SDK

Run in an already authenticated same-origin browser application:

```js
const base = "/api/personal";
const response = await fetch(`${base}/taste/document?cabinet=flavour`, { credentials: "same-origin", cache: "no-store" });
if (!response.ok) throw new Error("Sign in or recover the request before editing.");
const document = await response.json();
const field = document.fields.find(field => field.id === "flavour:judgments");
const saved = await fetch(`${base}/taste/field`, {
  method: "POST", credentials: "same-origin",
  headers: { "Content-Type": "application/json", "Matie-API-Version": "1" },
  body: JSON.stringify({ cabinet: field.cabinet, field: field.id, version: field.version, value: "I prefer gentle acidity." }),
});
if (!saved.ok) throw await saved.json();
console.log(await saved.json());
```

See [the complete API index](api.md), [chat and streaming](chat-api.md), [portability](portability-api.md), [MCP](mcp-api.md) and the separate [game reference](game-api.md). The installed Fetch-only example demonstrates private read/edit and streaming without SDK imports. Documentation and local conformance do not establish the deployed owner-authentication journey.
