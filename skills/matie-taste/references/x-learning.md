# Learn from a shared X post

For a first capture the owner requests during onboarding, use the
[initial X setup flow](x-setup.md).

Process only posts the owner deliberately shares, using
`intent: "user-shared"`. A third-party post can support tentative interest or
knowledge; sharing it does not confirm the owner's preference. Ask for an
explicit owner correction before changing such a record to a confirmed fact.
The tool canonicalizes X/Twitter links by post ID. An unchanged retry returns
`capture: "already-captured"` and cannot duplicate or revive forgotten judgments.
`TASTE_X_POST_CHANGED` means the saved source differs: do not report replacement
text as accepted. Inspect its original evidence and reconcile explicit notes. If a later source corrects an
old judgment, inspect the current note and use `matie_correct` or `matie_forget`
with its current version rather than replaying a post with altered text.

Never add X timeline polling to maintenance or Agent schedules. No X login
cookie, API key, general assistant history or personal account record belongs
in the reusable template. The four frameworks contain only learning questions
and are adapted from the project's local-diner Taste structure.
