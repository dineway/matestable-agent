# Select or restore a connection

The Agent reads [Matie Taste](../SKILL.md) and uses the host's supported Skill installation flow when available. The owner never has to download or upload a bundle. For a Site with a connected plugin, use the site's tools directly and skip command registration. Check that it appears in a fresh conversation. The Agent keeps
its CLI and owner connection in a persistent private workspace. A different Agent
host needs its own approved connection. Share only the skill bundle between hosts.

In the same host where onboarding finished, use the absolute executable path of the Skill’s `prepare-agent.mjs` script for a new account run. Keep an existing registered tool for older preparations. Register the private workspace
without copying any keys:

```
node <skill>/scripts/connection.mjs register <absolute-workspace> <absolute-registered-command>
node <skill>/scripts/connection.mjs list
```

When both are present, continue using the known workspace and registered Skill helper.
If the tool reports that `taste-context` is unknown, install the current pinned
tools in an adjacent private tools directory and point the registration at that
command while retaining the existing preparation and connection. If the owner
has no preparation here, or the connection expired or was revoked, use the same
owner sign-in and `onboard/reuse` flow in the
[one-time setup guide](https://matestable.com/skills/matie-create/SKILL.md).
Do not replace an existing Matie or repopulate it from a local backup.
