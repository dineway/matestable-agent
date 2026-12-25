# Changelog

## Client 0.4.13 with server 0.4.12 and contracts 0.4.5

- Keep Taste organization in the background. Show one useful action when a model needs reconnecting or a note needs editing. Owners can expand Taste insights to see the source notes and dismiss a suggestion.
- Share the settings menu, character fields, personality examples, Taste editor and data tools across the supported hosts. Saving a field finishes before the next view reads it.
- Resume interrupted work within the existing attempt budget. Completed batches, owner edits and privacy settings are preserved. No database migration is required for this update.

## Client 0.4.11 with server 0.4.11 and contracts 0.4.4 — local candidate

- Open Taste under Matie settings. Closing a private panel returns focus to the menu trigger. Existing Taste links still work.
- Keep early settings clicks in the Playground while its scripts load. Closing the menu cancels a pending selection.
- Keep a steady window while switching settings. Scroll long content inside the panel. Each private suggestion shows its actual pattern and links back to its source notes.
- Fit the pendant between the nameplate and name when the owner controls wrap.
- Align the four Rewards scenes above filters and empty states. Use smaller Collection thumbnails and keep the full-size detail view.
- This client works with server 0.4.11 and contracts 0.4.4. No data migration is needed.

## Server 0.4.11 with client 0.4.8 and contracts 0.4.4

- Start new conversations and follow-ups with fewer database round trips. Keep the same model, reasoning defaults, Taste checks and history limits.
- Check the selected computer and its authorization when queuing work and saving streamed text. Recover the original job after a lost claim acknowledgement.
- Preserve every displayed local reply update when the owner stops a response, including text saved during the stop request.
- Send readable text in the first update and retry brief network interruptions while the computer is idle. Update the Site and restart the local runner. Existing pairings and database tables stay in place.

## Client 0.4.8, server 0.4.9 and contracts 0.4.4

- Keep the conversation toolbar and composer fixed while messages scroll. Open the selected conversation before its context summary finishes loading. Cancel outdated selections and keep each draft in its own conversation.
- Retry a transient heartbeat failure with the same local session. Authentication failures still stop the connection.
- Show incoming text for ordinary chat messages and retries while the model is still working. A slow transcript refresh cannot block a follow-up or overwrite its reply. Save the first readable prefix before displaying it so stopping immediately keeps the text.
- Batch independent database reads while preparing personal chat and its conversation history. Keep the same owner checks, turn identity and save guards.
- Use strict, locally defined ChatGPT reply formats for chat and dining suggestions. Stream the full comparison within the answer to avoid a delayed final paragraph. Update the Site and the local runner together. Existing connections stay paired.
- Respect explicit requests to leave preferences unchanged and distinguish a lunch comparison from a controlled taste test.

## Client 0.4.6, server 0.4.5 and contracts 0.4.4

- Wake the paired computer when a task arrives. Forward the first readable ChatGPT plan text while the model continues generating the rest of the reply.
- Update the Site and restart the updated local runner to use both improvements. Existing pairings stay valid. Sites already on server 0.4.4 need no additional migration.
- Separate Codex and file moves. Show the next action for each read-only copy and support retry when the transfer status is unavailable.
- Keep Taste and portability controls active in optimized production bundles.
- Explain how the selected provider and paired computer receive attached files before pairing and in chat privacy settings.
- Keep drafts until a model is connected. A paired computer can still receive queued requests when it comes back online.
- Preserve keyboard focus in customized chat layouts that omit optional controls. Keep settings open when an earlier save finishes, and let foreground requests go before Takeaway previews.
- Open Character, World settings, Taste and Data in focused dialogs. Connected sites hand off private actions to the verified Mate’s Table account.
- Choose an API model or a paired computer in Connections & models. Test the saved selection explicitly and return to the draft.
- Organize and search chats, attach files, mention Taste, filter restaurants and compare up to six places in an independent Playground.
- Preserve the installed look, chat attachments, restaurant links and pinned or archived chats when moving to an updated independent Site.
- Bookmark restaurants, see a single place on the map or share its public link. Saved places move with private conversations.
- Apply independent migrations `0025_chat_preferences`, `0026_chat_uploads` and `0027_saved_venues`. The standalone server equivalents are 0028 through 0030. Background chat uses the same private media bucket as the Site.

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
