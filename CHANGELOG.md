# Changelog

## Client SDK 0.3.3

- Keep the nameplate above the hanging Matie on short screens and separate trip updates from the controls. Both starters use the new client. No data migration is needed.

## Client SDK 0.3.1

- Keep Matie on the pendant during travel and remove the duplicate character crossing the park. Both Playground starters use client 0.3.1 with server and contracts 0.3.0. No database migration is required.

## 0.3.0

- Create Matie in the Agent conversation using native choices where available. The optional helper runs with Node built-ins. No owner upload is needed.
- Check the verified account before First Taste. Keep independent play free of official account steps.
- Bind a confirmed profile to a private Playground in one owner-scoped operation. Apply server migration `0027_playground_handoff.sql` or its starter equivalent before enabling this feature.
- Verify the selected public sprite at build time and preserve local artwork on conflicts.
- Keep progress read-only. Report Playground access separately from model availability.

## 0.2.0

The three public packages now share a stable release number. This is the first release from the standalone Matie Agent repository.

- Use one of five Agent Skills to create a Matie, connect a Playground, manage private Taste or play the travel and takeaway games.
- Carry a submitted first meal into an editable private draft. Keep advice-only requests separate from memory changes.
- Render a personal site or a connected owner view using the Astro starters and explicit SDK exports.
- Verify signed handoffs, restore saved preferences and retry interrupted replies.
- Apply the ordered [server migrations](packages/matie-server/migrations/) on existing hosts. Follow the [upgrade guide](packages/matie-client/docs/upgrades.md) before updating an existing instance.
