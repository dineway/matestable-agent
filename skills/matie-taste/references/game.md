# Personal gameplay

The personal Site runs its own single-player world. Matestable supplies public
restaurant evidence only. Never connect an official game account merely to make
this path work, and never copy an official balance into the personal world.

## Create or resume a world

After the owner binds Matie, open Playground and choose a virtual home city in
World settings. This is a public city location, not the owner's address. The
initial rules and coins come from the owner-controlled `matie.config.ts` seed.
Changing that seed later does not reset an existing world or mint more coins.

The `local-travel` capability requires the additive game migration. Preserve
earlier applied migrations and existing Taste/chat data when updating a Site.
Older servers keep Chat and Taste accessible and explain that travel needs an
update; do not initialize a second Site to work around a missing capability.

Read the actual native tool schemas before calling:

- `matie_game_state`: read saved rules, balances, equipment and journeys. It can
  initialize or settle the world, so it is not a purely read-only operation.
- `matie_configure_game`: submit the complete current configuration with its
  version and requested rule changes. Reload on conflict. Keep showcase off
  unless the owner requests sharing.
- `matie_game_open`: collect daily supplies once per UTC day; no missed-day
  accumulation and no automatic departure.
- `matie_game_depart`: create a UUID for an intentional departure and preserve
  it with the packed bag. Retry an uncertain response with the same UUID and
  identical input; do not create another request and risk a second trip.

For rule customization, change only the requested values. Existing journeys
keep their saved rules, source context and engine version. Returning, refreshing
or an authenticated Agent call advances due milestones; a persistent browser
tab or native Sites scheduler is unnecessary. Taste moving to read-only custody
does not freeze the local game.

## Outages, rewards and sharing

An unavailable content or route service prevents a new departure before coins
are spent. Started journeys can settle from saved context. Preserve the owner's
work and explain which dependency is unavailable; do not invent restaurant
facts or silently switch content providers.

`pending`, `ready` and `failed` rewards have different meanings. Use **Finish
saved keepsakes** in View rewards, or the owner tool `matie_finish_keepsakes`, to
process saved context. Read `matie_game_media_status` to verify actual results.
Ready artifacts are not regenerated. A failed or expired attempt needs explicit
`retry: true`; it may already have used provider allowance. Do not turn automatic
status polling into paid model retries or treat HTTP success as artifact success.

Diaries and postcards use the selected text model. Photos need a separately
chosen image model in **Connections & models → Travel photos**, a provider that
supports OpenAI Images edits with references, and the native `BUCKET` R2 binding.
The owner enters `MATIE_IMAGE_API_KEY` securely and pairs it with
`MATIE_IMAGE_BASE_URL`, exactly matching the selected API base address. Do not
reuse the text key, choose a paid fallback or expose credentials in code/chat.
The SDK prepares bounded PNG/JPEG/WebP references and one character frame;
unsupported/missing imagery remains an actionable error.

Apply appended native migration `0005_game_media` without replaying prior SQL.
Existing worlds retain their pending work. The `game-media` capability signals
schema readiness; separately verify storage and provider setup. Generated photos
are private owner API responses, not publicly accessible storage URLs.

An owner-connected Agent Schedule may call `matie_finish_keepsakes` with one to
three steps and inspect status while the page is closed. Existing Taste-only
maintenance keys cannot run these operations. Follow the Sites scheduling
workflow and verify a fresh hosted caller before configuring a schedule.

Showcase is an explicit opt-in and also depends on the Site's hosting audience.
It exposes only the character, coarse travel status and redacted keepsakes.
It never includes private Taste/chat, wishes, exact positions, detailed trips,
coins, owner controls or credentials. Verify a guest session before reporting a
world shareable. Fictional journeys are never evidence of the owner's real
restaurant visits or confirmed Taste.

## Verify changes

In an isolated test world, use the normal Playground entry to choose a city,
pack a bag, depart, reload, return and inspect rewards. Verify a repeated request
does not spend twice. Change a rule and confirm the next trip uses it while an
active trip keeps its prior rules. Check an outage after departure, guest
boundaries, desktop and mobile. Record local fixture, real provider and deployed
evidence separately; do not spend the owner's real game coins for testing.
