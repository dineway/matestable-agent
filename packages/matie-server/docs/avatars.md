# Independent avatars

The server SDK stores a personal Site's avatar library in its own database and
object storage. It does not query Matestable's account, media or chat APIs.
`avatars` in `GET /api/personal/capabilities` indicates that migration 0014 is
installed. Run the maintained starter's corresponding custom SQL migration when
upgrading an existing instance.

```ts
import { createAstroMatie } from '@matestable/matie-server-sdk/astro';
import { avatarR2Storage } from '@matestable/matie-server-sdk/avatar';

const matie = createAstroMatie(request => ({
  // Supply the database, verified request identity, model and other host options.
  ...resolveOwnerRuntime(request),
  avatars: { storage: avatarR2Storage(bucket) },
}));
```

A custom host can supply the same storage interface: `put(key, {bytes, mime})`,
`get(key)` and `delete(key)`. Keep files under owner-controlled paths; managed
client SDK assets never overwrite these uploads. The dedicated R2 adapter accepts
10 MiB avatars. Sharing a storage implementation with travel media does not share
access permissions or object keys.

## Choose, upload and create

- `GET /avatars` lists only this instance's uploaded and generated choices.
  The client supplies its installed bundled default.
- `POST /avatar-upload` accepts `multipart/form-data` with an `image` field. Use a
  PNG or WebP Codex Pet atlas, 1536 × 1872 (v1) or 1536 × 2288 (v2), up to 10 MiB.
  The server decodes and re-encodes the full atlas into a PNG, retaining its size.
  A successful 201 response contains `uploadId` and `image`; it does not select it.
- `POST /avatar` accepts the current settings `version` and exactly one of
  `preset: true`, `uploadId`, `illustrationId`, `illustration: true` (latest), or
  `avatarId`. Selection preserves name, personality, model and sharing settings.
  Stale versions and read-only custody reject the change.
- `GET /avatar` returns current selection, personal settings and `creation` status.
  It never returns a provider key, storage key or lease token.
- `POST /avatar/create` accepts `{version, theme}` and uses the instance's image
  model, configured through `/travel/media/settings`, with the secure
  `game.media.imageConnection`. The provider must support OpenAI Images generation.
  Its selected API address must match the address bound to the stored key.
  No model substitution or automatic inference retry is performed.
- With a host `defer` callback, generation continues in a bounded background task.
  Poll `/avatar`; HTTP 200 does not imply generation succeeded. Without `defer`,
  the request waits for the bounded attempt. Expired jobs expose an interrupted
  state and require explicit retry. `POST /avatar/cancel` fences late completion;
  it cannot promise the upstream provider stopped billing.
- A generated illustration is saved in the library for preview. It never replaces
  the selected avatar until the owner chooses it. Animated Pet creation can be
  performed by the owner's Agent skill, followed by upload of the resulting atlas.

`avatars.illustrate(theme, signal)` is an optional custom-host model adapter; it
must return a prepared image object with bytes, MIME type, width and height. The
standard adapter, `personalAvatarIllustration`, validates and normalizes provider
images. `characterIllustrationPrompt` is also used by Matestable's hosted adapter.

## Access and portability

`/avatar-file/:id` requires ownership unless that exact file is the currently
selected avatar and the local game showcase is enabled. Enabling a showcase does
not expose the rest of the library. All responses use `private, no-store`.

Existing archives v1–v3 cannot carry owner-stored avatar files. Export currently
rejects a selected local avatar with `TASTE_AVATAR_ASSET_REQUIRED` instead of
creating a broken backup. Complete portable-asset delivery remains required for
that case; local avatar setup and SDK upgrades do not establish transfer support.
