# Taste portability and custody

These owner-only HTTP operations use the personal mount and the host's verified
identity. They do not transfer Matestable accounts, official game ownership,
provider grants or authorization to another person. The current adapter supports
personal-to-personal transfer; a complete hosted Matestable transfer adapter is
still required product work.

## Archive versions and negotiation

`GET /export` returns a private JSON attachment with format `matie-taste` and
version 2 by default. `GET /export?archiveVersion=1` requests the legacy format.
Versions 1 and 2 contain source text/URLs, observations including tombstones,
revision history, custom cabinets/fields, Public Taste entries/manual edits,
Character and source origin/revision. It excludes account IDs, credentials,
chat history, local game saves and model configuration. Do not infer that
excluded data has been migrated. Use version 3 to explicitly include conversations, as described below.

Versions 1 and 2 are limited to 1,500,000 bytes; history formats allow 8 MB and
versions 5 and 6 allow 32 MB including encoded Avatar files. Restore's whole request body
is bounded to 32,001,000 bytes, with the selected archive version's own lower limit
validated before any write. Structural schemas are published in OpenAPI;
`validateTasteArchive` also rejects duplicate records, missing evidence/field
references, invalid revision links and attempts to replace built-in fields.
Only HTTPS origins and explicit loopback development origins are accepted.
The archive contains private material and must stay in owner-controlled storage.

Read both instances' `/capabilities` before preparing a move. Current servers
advertise `archiveVersions:[1,2,3,4,5,6]` and `defaultArchiveVersion:2`; a known version-1
server without these fields supports only 1. Prefer 5 when both support it to preserve the local Avatar library and owner interpretation decisions. Use 2 for older recipients only when no such decisions would be lost.
Pass the chosen integer as `archiveVersion` to `/transfer/prepare`. Do not infer
compatibility when an endpoint cannot be reached. If no version is shared,
update the destination before freezing the source. Unsupported explicit versions
fail before writes. A new backup need not be downgraded unless its recipient
requires it; version 1 retains its historical locale limitation.

## Normal transfer

1. Create and initialize an empty destination under its intended owner. It must
   have no previous Taste, chats, changed settings or transfer history. Preserve
   unrelated game authority; the Taste archive does not replace game saves.
2. On the source, `POST /transfer/prepare` with the exact destination origin and
   `retention:"retain"` or `"delete"`, and the negotiated `archiveVersion`.
   The source freezes Taste writes atomically
   and returns `{transferId,digest,archive}`. Treat the retention choice as the
   owner's data decision, not a default inferred from a failed request.
3. On the destination, `POST /transfer/restore` with `{archive}`. It validates
   and restores the archive while remaining read-only. Keep its receipt:
   `{transferId,digest,destination,state}`.
4. On the source, `POST /transfer/release` with the receipt's transferId, digest
   and destination. The source verifies that exact receipt and completes the
   prepared retention/deletion choice. It returns a signed release.
5. On the destination, `POST /transfer/activate` with that release object.
   It verifies the archive's public key, transfer ID, digest and destination
   before enabling writes. Use this instance as the sole current Taste store.

The release signs UTF-8 JSON of the ordered array
`["matie-taste-release-v1", transferId, digest, destination, issuedAt]` using
ECDSA P-256/SHA-256. The signature is the Web Crypto signature bytes encoded as
base64url: exactly 64 bytes, the 32-byte unsigned `r` followed by 32-byte `s`.
Libraries using DER ECDSA signatures must convert that pair before verification.
The release payload version is independent of the archive version and remains
`matie-taste-release-v1`. The archive carries only the public verification key.
Do not authenticate a release merely because its JSON schema is valid.

Versions 2 and 3 hash the UTF-8 bytes of the validated archive using SHA-256 after
[RFC 8785 JCS](https://www.rfc-editor.org/rfc/rfc8785.html) canonicalization:
recursive UTF-16 property ordering, unchanged array order, ECMAScript number
serialization and no Unicode normalization. Lone surrogates and non-finite
numbers are rejected. Do not reorder observations, change timestamps, normalize
accented text, remove fields or recompute the archive from database rows on the
receiving client. The parsed validated object is the artifact; a signature does
not authenticate arbitrary original JSON whitespace or duplicate-member text.

Version 1 continues to use recursive object-key ordering with JavaScript
`String.localeCompare` and `JSON.stringify`. Its stored hashes are not rewritten.
Different default locales are not guaranteed to agree. If a frozen version-1
source cannot resume after a locale change, return it to its original runtime
or cancel before release and prepare a new version-2 move; never override a
digest mismatch. Raw clients can forward the source bundle unchanged.

[Conformance vectors](archive-vectors.json) contain synthetic archives, exact
canonical text, SHA-256 digests and a signed release without private keys.
The independent [Python example](../examples/verify-archive.py) verifies them
using the separate [rfc8785 implementation](https://github.com/trailofbits/rfc8785.py)
and [cryptography](https://cryptography.io/en/latest/hazmat/primitives/asymmetric/ec/).
It verifies bytes and signatures, not domain links, owner authentication or
permission to activate a restored database. A custom server must implement all
of those additional checks.

```sh
python3 -m venv .archive-check
.archive-check/bin/pip install rfc8785==0.1.4 cryptography==50.0.2
.archive-check/bin/python examples/verify-archive.py < docs/archive-vectors.json
```

The JavaScript runtime uses `canonicalize@5.1.0`; locale, Node/Worker and
independent Python checks cover the published vectors. This does not claim
compatibility with every third-party implementation.

## Upgrading existing transfers

Apply immutable migration `0010_archive_version.sql` once using the host's
migration history (native starter `0007_archive_version`). Existing records
receive version 1 without changing their digest, signing key, state or custody.
New records save the chosen version. Resume rebuilds the frozen archive using
that recorded version, not the new default. Restoration and signed activation
remain compatible with the captured preview.19 version-1 fixture.

Back up the database before upgrading. Do not remove this column or roll back
to an older application while a version-2 transfer needs resuming. Complete or
cancel the prepared move first, or forward-repair the application. Reverting a
package lockfile does not undo a migration. Unpublished candidate verification
is not a supported released-version matrix or a deployed upgrade guarantee.

## Recovery and replay

`GET /transfer/status` returns custody flags and the latest 20 transfer records;
it does not expose signing keys. Source states are prepared, released or
cancelled. Destination states are restored or activated.

- Lost prepare response: inspect status, then `POST /transfer/resume` with
  `{id}` to retrieve the identical prepared archive. Do not blindly start a
  second transfer. A changed source rejects resume.
- Repeated restore: the same archive/digest returns its existing receipt.
  A different archive under that transfer ID conflicts; existing data is kept.
- Lost release response: replay the same verified receipt to recover the same
  release. A released transfer cannot be cancelled.
- Lost activation response: replay the same signed release, then read status.
- Cancel before release: `POST /transfer/cancel` with `{id}` restores source
  writability. The destination cannot activate without a valid release.

For an ordinary archive with no handoff, restore creates a read-only destination
whose transfer ID is its digest. Only when the previous authoritative instance
is unavailable may the owner call `POST /transfer/recover` with
`{id,confirmation:"replace-unavailable-source"}`. Prevent the old instance from
returning as another writer. This disaster-recovery decision cannot be verified
by an offline archive; do not present it as a routine clone or synchronization
flow. A prepared handoff cannot use this recovery shortcut.

The source may continue its independent game after Taste transfer. Its retained
Taste remains read-only and old maintenance credentials are revoked. Model
reconfiguration for that retained game's current shared settings is still an
identified implementation gap; it must not be solved by reactivating old Taste.
Backups, data migrations and code rollback are separate operations.

## Optional private conversation history (archive v3)

`GET /export?archiveVersion=3` explicitly includes saved conversations. The default
is still version 2, without conversations. For moves, send `archiveVersion: 3`
to `/transfer/prepare` only after both hosts advertise version 3. Resume keeps
the same choice, archive and digest. Clients must not silently fall back and
omit history when a destination is older.

Version 3 adds `history.chats` and `history.turns`. Each turn preserves its UUID,
conversation ID, sequence, prompt, reply, completed/failed/interrupted outcome,
model label, timestamps, optional meal request/result and memory receipt.
`sourceOrigin` identifies the original instance; `contextHash` retains the saved
Taste fingerprint for context invalidation. Active attempts, leases, credentials,
owner identifiers and runner connections are excluded. A running reply must
finish or be stopped before export. Expired unfinished replies are preserved as
interrupted text, never restarted.

Restore is atomic with Taste and accepts only an empty initialized destination.
Imported requests cannot be retried, even after activation. New messages may
continue in the restored chat; older completed text enters model context only
when its saved fingerprint still matches current Taste. Importing receipts does
not execute memory actions. The destination remains read-only until signed
activation or explicit unavailable-source recovery.

Apply server migration 0013 before using this version. It preserves existing
transfer keys/digests and adds imported-message provenance. Version 3 uses the
same RFC 8785 canonicalization as version 2. The encoded archive is limited to
8,000,000 bytes, 500 conversations and 5,000 turns; limits reject the operation
without truncation. Versions 1/2 retain their 1,500,000-byte limit. Never publish
a backup: optional conversation content can contain private user text.

## Private interpretation decisions (archive v4)

Version 4 preserves ignored private Taste interpretations as evidence IDs/versions
and owner dismissal timestamps. Its optional `history` is absent by default.
Generated connection text and model-processing receipts are not copied: the
new instance rebuilds its own derived index from original judgments. Dismissed
connections cannot return merely because that index is rebuilt.

Use `GET /export?archiveVersion=4&includeHistory=false` for Taste and owner
interpretation decisions. Set `includeHistory=true` only when the owner asks to
include private conversations. For a move, send `archiveVersion:4` and the
explicit boolean `includeHistory` to `/transfer/prepare`. The source records that
choice; resume preserves it and its signed digest. Transcript inclusion still
requires active replies to finish or stop. Format 3 retains its original always-
include-history behavior. The default server format remains 2 for compatibility;
the maintained client negotiates 4 when available.

Versions 1–3 reject an export that would lose ignored interpretations with
`TASTE_ARCHIVE_CONSOLIDATION_REQUIRED`. Upgrade the recipient; do not remove
owner decisions to make a downgrade pass. Version 4 validates each dismissal's
stable identity and original current/revision references. Missing evidence,
future versions and duplicate decisions fail before restoration. Old frozen
moves retain their recorded format and remain resumable after migration 0016.

The destination restores owner decisions atomically with Taste and optional
history. It does not restore model credentials or derived indexes. A retained
source is read-only; delete retention removes its private connection data too.
Local Avatar assets still require their own portable representation and remain
an explicit export blocker when selected.

## Local Avatar library (archive v5)

Version 5 adds validated image bytes and metadata, keeps v4 owner dismissals and
optional conversation history, and rewrites restored Avatar routes to the new
instance. See [Avatar portability](avatar-portability.md) for representation,
limits, storage requirements, cleanup and retain/delete behavior.

## Complete original conversations (archive v6)

Version 6 adds original-message transcripts, attachment files and Character
description/creation theme without changing v1–v5 signatures. See
[original-transcripts.md](original-transcripts.md) for the full contract and
normal browser file handoff. Receivers advertise v6 only after its migration.


With 0.4, the owner’s transfer status includes `canReceive`. A Site with existing
chats, saved restaurants, settings, avatars, transfers or Taste cannot receive an import. Check
again at restore time. When history is included, v6 preserves attachment files,
restaurant citations, saved restaurants, pinned chats and archived chats. Move to a receiver with
the matching migrations. Credentials, local plan sessions and unsent drafts
stay out of the archive. A non-default installed look is verified against the
catalogue and travels with the backup, so another Site can display it even
when it bundles a different character.
