# Changelog

## Client SDK 0.3.11 and server SDK 0.3.4

- Restore the full two-cord swing. Animate the same loaded portrait used for the eyelet so dragging cannot trigger CSS revalidation and leave a bare ring.
- Show a private original-size first frame while the independent Playground downloads its animation. Start shared scripts together and defer hidden packing images.
- Batch independent database reads for Sites and request the first public city menu while the interface loads. Takeaway opens during loading on browsers that support dialog commands.
- Let owners of connected and independent Playgrounds copy an upgrade prompt into ChatGPT when a newer stable SDK set is available. The compact button shows a check mark and a brief tip after copying. The prompt keeps the current Site, its data, audience and customizations.
- Both starters keep contracts 0.3.0. No database migration is required.

## Client SDK 0.3.6 and server SDK 0.3.2

- Keep the character visible when a fast throw pulls the pendant toward a screen edge. Dragging also respects reduced motion.
- Prepare the public Takeaway menu while the Playground is idle. Data saver and slow connections skip automatic loading. Opening Takeaway still checks the owner's current wallet and orders.
- Load shared browser code together in both Astro starters. The independent Playground checks available features alongside the owner's settings and makes fewer sequential reads when opening the wallet.
- Both starters retain contracts 0.3.0. Existing Sites can upgrade in place without a database migration. Rebuild and deploy the upgraded Site to apply the changes.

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
