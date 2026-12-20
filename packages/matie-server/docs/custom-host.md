# A custom Node host and contract checks

The packaged `examples/node-host.mjs` is a small runnable host adapter for Node
22.13 or later. It uses only public SDK exports plus Node's SQLite/HTTP APIs.
Authentication and storage belong to the host; a caller-supplied owner header
does not grant access. The example keeps a canonical origin, bounds bodies
through the SDK's HTTP/MCP readers, supports streaming/backpressure and forwards
client disconnects to request cancellation.

```js
import { createNodeMatieServer, openNodeTasteDatabase } from "@matestable/matie-server-sdk/examples/node-host";

const storage = openNodeTasteDatabase("/private/path/taste.sqlite");
// Apply the packaged immutable SQL through your host's migration runner first.
const server = createNodeMatieServer({
  origin: "http://127.0.0.1:8787",
  db: storage.db,
  authenticate: request => mySessionVerifier(request),
  setupAllowed: false,
  modelKeyAvailable: Boolean(process.env.AI_GATEWAY_API_KEY),
  modelConnection: {
    apiKey: process.env.AI_GATEWAY_API_KEY,
    keyBaseUrl: process.env.AI_GATEWAY_BASE_URL,
  },
});
server.listen(8787, "127.0.0.1");
```

Supply `mySessionVerifier` from your actual host authentication system; it returns
a verified user ID or null. Do not copy Sites' trusted proxy header assumption
to a Node server. Set up the initial owner through an authenticated bootstrap
flow, then close setup. The server example mounts personal HTTP at `/api/personal`
and private MCP at `/mcp`; it does not provide a login UI, TLS termination,
provider consent or an unattended credential by itself.

Existing databases must retain their migration history. Opening the adapter does
not run SQL or assume that a file is new. The release's SQL files are available
through the documented migrations exports; do not replay them on an existing
instance. Close active HTTP connections before closing the storage adapter.

## Interoperability probe

`examples/conformance.mjs` uses only the Fetch-based raw client and Node assertions.
Copy it together with `examples/raw-client.mjs` into a clean directory to test
another server without installing either SDK. The tested server may use this
Node adapter or another implementation of the documented contract.

```js
import { verifyMatieHttpContract } from "./conformance.mjs";

await verifyMatieHttpContract({
  baseUrl: "http://127.0.0.1:8787/api/personal",
  headers: () => ({ Authorization: `Bearer ${process.env.MATIE_TEST_TOKEN}` }),
  expectedReply: "The isolated model fixture's exact reply.",
});
```

Run this against an isolated test instance with a configured deterministic model
fixture. It writes a field and a conversation; it is not a read-only production
health check. It checks anonymous/claimed-owner rejection, private reads and
writes, stale conflicts, UTF-8 streaming, saved conversation/replay and unsupported
API versions. It does not establish every MCP/game/transfer behavior or prove
provider billing solely from an HTTP response. An instrumented provider fixture
must also assert that replay does not perform another inference.

The repository's installed-version matrix runs old/new clients against separately
installed old/new servers over HTTP. It keeps each release's own contracts and
dependencies, rather than overriding an old server's validators with the newest
package. Historical vulnerable candidates are used only in these bounded local
compatibility checks and must not be selected for deployment.

## Use the handoff protocol with another storage model

`@matestable/matie-server-sdk/transfer/source` exports `TasteTransferSource`,
`TasteTransferSourceStore`, `TasteTransferRecord`, `TasteRelease`,
`tasteReleaseSchema` and `verifyTasteRelease`. The source service owns archive
version validation, signing, resumable preparation, receipt validation and
release/cancellation rules. Personal storage uses this same service.

```ts
import {
  TasteTransferSource,
  type TasteTransferSourceStore,
} from '@matestable/matie-server-sdk/transfer/source';

type Custody = { revision: number; writable: boolean };

export function ownerTransfer(
  ownerStorage: TasteTransferSourceStore<Custody>,
  canonicalOrigin: string,
) {
  return new TasteTransferSource(ownerStorage, canonicalOrigin);
}
```

Implement the storage interface against the host's authenticated owner and
transaction model. The service does not authenticate a request, fetch a remote
destination, or make loosely implemented callbacks safe:

| Method | Required behavior |
| --- | --- |
| `read()` | Authorize the owner and return the current revision and write authority. |
| `export(version)` | Return a validated archive at a consistent revision. Its `source.origin` must equal the canonical origin. Respect explicit history selection and payload limits. |
| `load(id)` | Return only that owner's outbound record; reject missing, inbound or foreign records. Never expose private signing material to clients. |
| `freeze(record, expectedRevision)` | In one transaction, compare owner, writable state and expected revision; freeze every private writer, advance revision exactly once, and persist the complete record. A conflict must write nothing and reject with `TASTE_CHANGED`. |
| `release(record, signedRelease)` | In one transaction, verify the same prepared record and frozen revision, apply the recorded retention choice, revoke background write authority, store the signed release and discard its private key. Reject a race without returning a usable release. Never make the source writable. |
| `cancel(record)` | Atomically verify the prepared record/revision, discard its key, mark it cancelled, advance revision and restore source writes. Released handoffs cannot be cancelled. Return the resulting custody state. |

Persist records durably and enforce one pending outbound handoff per owner.
Duplicate release requests return the saved release; do not generate a new
identity or signature when replaying a completed request. Preserve recorded
archive versions and exact exported timestamps so a resumed archive has the same
digest. Protect background commits as well as HTTP writes; a transaction around
the export request alone does not freeze an asynchronous model response.

The standard personal destination restores and activates these archives through
the existing [portability API](portability-api.md). This interface supports host
storage adapters; it does not by itself map an existing application's data or
prove a complete hosted migration.
