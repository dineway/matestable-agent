# Portable Avatar files (archive v5)

Archive v5 carries the personal instance's owned Avatar library alongside Taste,
character settings and ignored interpretations. Original conversations remain
optional. It includes uploaded atlases and generated illustrations, not only the
selected image. Model credentials, unfinished generation jobs and game progress
are not part of this Taste archive.

Apply `0017_avatar_archive.sql` after the preceding migrations. Provide the
instance's private media storage through `avatars.storage` (or the existing
personal game media adapter). `avatarR2Storage` from the `avatar` export supports
the Avatar file size limit. Configure the same API base path for HTTP routing,
Avatar reads and transfer services. Package installation does not apply migrations.

## Using the owner API

Check both instances' `GET /api/personal/capabilities` before a move. When both
support v5, request `GET /api/personal/export?archiveVersion=5&includeHistory=false`
for a backup, or `POST /api/personal/transfer/prepare` with:

```json
{
  "destination": "https://your-new-matie.example",
  "retention": "retain",
  "archiveVersion": 5,
  "includeHistory": false
}
```

Restore the exact returned archive at the destination, verify its read-only
character/library and Taste, then complete the existing signed release and
activation. A repeated restore returns its durable receipt. Resume a prepared
transfer using its saved ID; do not recreate it or change the history choice.
The default export version remains 2 for older clients. The maintained native UI
negotiates v5. Older formats cannot carry selected local Avatar files; upgrade
the receiver instead of silently substituting an old-host URL or a default image.

## File representation and limits

The additional `avatars` array contains up to 64 entries:

- `id`, `name`, `kind` (`upload` or `illustration`) and `createdAt`.
- `image`: alt text, dimensions, optional supported sprite version and the
  archive-local path `/matie-archive/avatars/{id}`.
- `file`: `mime` (`image/png`, `image/jpeg` or `image/webp`), decoded byte `size`, lowercase SHA-256 `sha256`
  and standard padded base64 `data`.

The selected character references that same archive-local image; it is not a
fetchable URL. Bundled Shadebird remains an SDK-managed asset. Unknown external
or custom asset references are rejected; import those images into the local
Avatar library before making a self-contained backup. Restoration never fetches
old-host or arbitrary URLs and never forwards model credentials.

The complete UTF-8 JSON archive is limited to 32,000,000 bytes, including optional
history and encoded images. Each decoded file is at most 10 MiB and four million
pixels. An uploaded atlas must retain its exact supported dimensions and sprite
version. No image is cropped or resized during transfer. Oversized or missing
files cause an explicit error before source custody changes; no partial backup
is emitted. Earlier formats keep their existing 1.5 MB or 8 MB limits.

Schema validation is only the first check. The runtime verifies unique IDs,
canonical base64, decoded lengths/hashes, selected-image references, dimensions,
image type and full image decoding. All files are validated before staging. The
destination assigns its own private object keys and rewrites API routes, while
preserving library IDs, metadata and image bytes. A re-export remains portable.

## Atomic restoration and cleanup

Object storage and SQL do not share a transaction. Each restore attempt stages
files under unique private keys recorded in `matie_personal_avatar_objects`.
The existing owner/revision guard and a ten-minute staging lease protect the
single SQL commit of library rows, rewritten character and read-only receipt.
A competing update cannot install half of the archive. A lost commit response
is reconciled with the persisted receipt before cleanup considers any file.

Failed staging is cleaned immediately when storage is available. Abandoned
expired entries are reclaimed by later export, restore, transfer-status or
release operations. Referenced library files are never cleanup targets. Storage
or acknowledgement failures retain the cleanup record for another attempt.
Custom storage adapters must use bounded operations and immutable attempt keys;
never overwrite a different attempt's staged file.

For a v5 move with `retention: "retain"`, the source keeps its read-only library.
With `delete`, release retires source Avatar rows and routes, resets the selected
source Avatar to the bundled default, and records file deletion for retry.
Physical deletion can be delayed by storage failure; status/repeated release
retries cleanup. Destination files use independent keys and remain intact.

The `avatar/archive` server export provides `PersonalAvatarArchive` for custom
host adapters. It must be composed behind authenticated owner operations and
atomic custody checks, as in `PersonalTasteTransfer`; it does not authorize a
caller by itself. Shared schema/types are exported from
`@matestable/matie-contracts/avatar-archive`. Full third-party validation still
requires the cross-record and decoded-file checks described here.
