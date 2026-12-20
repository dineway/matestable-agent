# Use and maintain an independent Matie

Use the same persisted owner, Site, and Taste store. Read the current runtime
capabilities before an upgrade or transfer. See [template capability evidence](capabilities.md)
for verification scope and [model connections](models.md) for connection repairs.

## Restaurant evidence and independent decisions

The public dependency is `https://matestable.com/api/public/matie/mcp`.
`matie_cities` and the public venue/work tools need no Matestable account.
Connection failure is different from an empty result. Preserve the private
instance and show the actual unavailable dependency when the endpoint fails.

Use `matie_restaurant_cities`, then `matie_recommend` on the personal plugin for
the decision. Read its advertised schema instead of constructing undocumented
arguments. Supply explicit meal goals and constraints with stable conversation
and request UUIDs. Do not pass host history. Repeated delivery uses the same
IDs; `retry=true` is an explicit additional model attempt after failure.

Verify that the recommendation appears in the same Site's Chat and that its
claims link to the retrieved evidence. No public content service call may carry
private Taste, model keys or Site owner identity.

## Updates and movement

Deployment updates preserve D1. Record the current schema migration sequence
before adding a migration. Do not copy a development `.wrangler` directory.

When upgrading an existing instance that uses the former `MATIE_MODEL_API_KEY`
and `MATIE_MODEL_BASE_URL` names, rename both runtime variables to the names
above while adopting the updated wiring. Preserve their values and the selected
model. Update ignored local `.dev.vars` files privately, or use the hosting
platform's secret-entry flow. Do not copy credentials into SDK or template files.

For movement to another Site, use **Data & portability**: prepare the source
with a destination and retain/delete choice, restore the read-only destination,
verify its receipt at the source, then activate the signed release. Until
release, a prepared move can be cancelled. Do not make both copies writable or
use disaster recovery as an ordinary transfer shortcut. Model credentials must
be reconnected at the destination.

Before freezing the source, inspect both instances' `GET /api/personal/capabilities`.
Prefer archive version 6 when both advertise it to preserve the owned Avatar library; use 2 for older recipients only
when neither local Avatar files nor ignored private interpretations would be lost. A known legacy instance without
`archiveVersions` supports only version 1. Send the common `archiveVersion` in
`transfer/prepare`. Unreachable capabilities are not permission to guess.
Upgrade an incompatible receiver first. Existing prepared moves retain their
recorded version and digest after SDK upgrades; use `transfer/resume`, not a
recreated archive. Version 1 has a locale-dependent digest, so a mismatch must
be resolved on the source or by cancelling before release, never bypassed.

When the owner explicitly includes conversations, prefer archive version 6 on
both instances with `includeHistory: true` in `transfer/prepare`. Version 3 remains
usable only when no ignored Taste interpretations would be lost. Without an
explicit request, omit conversations (`includeHistory: false` with version 4, 5 or 6).
Preserve the same format/choice through prepare/resume and verify the restored
conversation, owner dismissals and destination-local Avatar files as well as Taste before releasing the source.
Imported old requests are historical records, not jobs to retry. Never silently
omit requested history or owner decisions to satisfy an older receiver.

For archive v5, verify the selected Avatar and complete local library from the
read-only destination before releasing the source. File size/hash/decode errors
require fixing the source file or destination storage, not dropping the asset.
A retained source keeps its read-only library; deletion retires its routes and
retries failed physical cleanup on subsequent transfer status/release calls.

## Hosted Matestable source

Use the owner’s normal **Matie settings → Data & portability**. Its source API is
`/api/mate/matie`, requires the existing authenticated member and account header,
and advertises only archive v6. Never extract browser cookies or ask the owner to
paste credentials. Use the shared browser file handoff when no authenticated API
connector is available: destination file, prepared archive, destination receipt,
then signed source release. The UI keeps cancellation and replay controls visible.
Verify original greetings, archived history, downloaded attachments, Character
settings and local Avatar files before releasing. Other Matie conversations,
public-writing tasks, account media and official game data are not moved/deleted.
Private history inclusion remains explicit; no background sync is established.
