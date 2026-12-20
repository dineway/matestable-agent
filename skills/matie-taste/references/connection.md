# Select or restore a connection

Download [Matie Taste](https://matestable.com/skills/matie-taste.tar.gz), extract it,
and install the whole `matie-taste` folder using the host's supported skill
installation flow. Check that it appears in a fresh conversation. The Agent keeps
its CLI and owner connection in a persistent private workspace. A different Agent
host needs its own approved connection. Share only the skill bundle between hosts.

In the same host where Onboarding finished, register the existing workspace
without copying any keys:

```
node <skill>/scripts/connection.mjs register <absolute-workspace> <absolute-matie-onboard-command>
node <skill>/scripts/connection.mjs list
```

When both are present, continue using the known workspace and installed SDK.
If the tool reports that `taste-context` is unknown, install the current pinned
tools in an adjacent private tools directory and point the registration at that
command while retaining the existing preparation and connection. If the owner
has no preparation here, or the connection expired or was revoked, use the same
owner sign-in and `onboard/reuse` flow in the
[one-time setup guide](https://matestable.com/skills/matie-create/SKILL.md).
Do not replace an existing Matie or repopulate it from a local backup.
