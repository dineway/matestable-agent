# Model connections

Use the plan guide shipped with the installed SDK at
`node_modules/@matestable/matie-server-sdk/docs/codex-local.md` for that version's
protocol and CLI instructions. In the Mate's Table repository, the guide is at
`packages/matie-server/docs/codex-local.md`.

The default compatible route remains OpenRouter with
`deepseek/deepseek-v4.1-flash-1214`, low reasoning effort and a 16000-token output
ceiling. Reasoning shares the reply limit; Provider default omits the effort
parameter for endpoints that do not support it. Existing instances retain their
saved model and limits until explicitly changed. Subscription access is explicit and never a
fallback. For local plan access, prepare Matie's own local runtime and let the
owner complete `matie-plan connect` in their browser. Do not read another
application's credential files. Inspect available models without picking an
expensive default.

Pair the computer with the owner's personal Site, show its short code, and stop
for the owner to confirm the matching computer in **Connections & models**.
Start `matie-plan serve`, choose the approved connection/model in the Site and
verify an actual saved reply. Keep the process alive while the Site needs it.

Keep hosting access separate from model access. Follow the installed Sites
identity-and-secrets reference. Use an existing supported service credential
only when the platform supplies it, bind it to that Site origin, and store it in
an owner-only private file outside the project. Never generate or rotate a
Sites bypass token unless the user explicitly requests that token. Never
publish a private Site, copy browser cookies or forward model grants to avoid
the hosting gate. If required service access is unavailable, retain the
working Site and report this exact connection blocker.

A background Agent task must run where the local runtime is available. Start
it before the Site maintenance API/MCP call, wait for that bounded work to
finish, then stop it. A single-job runner cannot promise a multi-step job will
complete. Verify a fresh unattended caller before creating a schedule.

After repairing a model connection, call `matie_maintain` with `retry: true`
through the native owner plugin and read its saved status. Follow [maintenance](maintenance.md)
for unattended setup. In private chat, check the Taste receipt and corresponding
field or source before reporting that Taste changed. Use the owner's actual
statements, keep inferences tentative, and verify corrections or forgetting.

Record separate evidence for local fixtures, the installed package, actual
owner consent, live inference and a deployed Site. Online status, pairing and a
model list do not establish the latter three.
