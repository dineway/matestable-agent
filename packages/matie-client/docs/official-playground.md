# Official Playground Astro adapter

Use this adapter for a personal Site connected to Matestable's official travel
game. Use the personal runtime for a completely independent game. These modes
have different authorities: this adapter never settles trips or stores an
alternative coin balance.

## Render the page

Install all three `@matestable` packages in a server-rendered Astro 7 project.
Configure its deployment adapter and install the client SDK's default assets.
For Sites, use the Cloudflare adapter and the `prepareAstroSites()` build
integration. Keep your deployment identity and connection proof in the host
project, outside the SDK.

```astro
---
import StandalonePlayground from '@matestable/matie-client-sdk/components/StandalonePlayground.astro';
import { createOfficialPlayground, officialPlaygroundHeaders } from '@matestable/matie-server-sdk/official/playground';
import { ApiError } from '@matestable/matie-contracts/errors';
import config from '../../playground.config.json';
import '../../theme.css';

for (const [key, value] of Object.entries(officialPlaygroundHeaders)) {
  Astro.response.headers.set(key, value);
}
const reader = createOfficialPlayground(Astro.request, config);
let snapshot;
let error = '';
try {
  snapshot = await reader.snapshot();
} catch (reason) {
  if (Astro.request.headers.has('Authorization')) {
    return Response.json({ message: reason instanceof Error ? reason.message : 'Please reconnect.' }, {
      status: reason instanceof ApiError ? reason.status : 503,
      headers: officialPlaygroundHeaders,
    });
  }
  error = reason instanceof Error ? reason.message : 'Your Playground could not connect.';
}
---
<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Matie Playground</title></head>
  <body><StandalonePlayground {config} {snapshot} {error} client={reader.client} /></body>
</html>
```

This example belongs in `src/pages/index.astro`. Its configuration file is:

```json
{ "officialOrigin": "https://matestable.com", "namespace": "quiet-garden" }
```

A connected Site must be registered and verified in the owner's Matestable
settings before private access works. The service resolves its owner from that
binding. Do not add a user ID, token, private records or game values to the file.
`appearance` may optionally select an owner-controlled image for this Site.

## Access and rendering

The initial page is a public read. Private Maties return a connection message;
shared Maties show only their public collection and coarse travel status. The
browser obtains a short-lived grant through the existing official parent
handshake or standalone PKCE sign-in. It retains the grant in memory.

Native navigation reads Astro HTML from the same Site with that grant in the
Authorization header. The request-bound server reader forwards it to the
configured official origin with the Site's own Origin. The official service
checks the current binding on every read. All responses must remain private and
no-store, varying by Authorization. Do not cache private HTML, log authorization
headers, or serialize credentials into component props.

The reader accepts only GET projections: identity, identity image, state, rewards,
trip status/diary, and theme extensions. It rejects mutation bodies and other
hosts/routes. Rendering, connecting and polling never prepare or start a trip.
Authenticated browser controls send those explicit actions to the official API.

Grants renew through one browser client before requests. Revocation clears owner
controls and private scene state. Network failure retains the current view and
provides Retry and Open Official Playground. A full standalone page reload may
require connecting again; panel navigation preserves the active connection.

## Custom scene

Pass your Astro scene into `slot="scene"`. The page may pass `snapshot.owner` and
`snapshot.extension` to it. Those are authorized render data, not independent
permission to write. A native browser controller can use
`browserClient(element)` from `@matestable/matie-client-sdk/browser/environment`
while its element is inside the Playground:

```ts
import { browserClient } from '@matestable/matie-client-sdk/browser/environment';
import type { PlaygroundExtension } from '@matestable/matie-contracts/official-playground';

async function updateScene(element: HTMLElement) {
  const client = browserClient(element);
  const saved = await client.request<PlaygroundExtension>('extensions/quiet-garden');
  return client.request<PlaygroundExtension>('extensions/quiet-garden', {
    public: { scene: 'rainy-garden' },
    private: { note: 'A personal decoration note' },
    version: saved.version,
  });
}
```

Resolve version conflicts explicitly. Public extension fields are
visible to visitors. Private fields are owner-only. Neither may redefine official
coins, journeys, outcomes, private diaries or game rules.

The root emits `matie:official-ready` after an authorized view is inserted, with
`owner` and `extension` in its detail. Custom elements should clean up listeners
and animation when disconnected; navigation can replace their server HTML.
