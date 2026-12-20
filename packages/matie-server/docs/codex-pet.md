# Use your Matie as a local Codex Pet

A Pet represents your saved Matie's appearance in the desktop app or supported
Codex terminal. Taste, chat history, recommendations and model access remain in
your personal Site. Installing a Pet does not connect or authorize those services.

## Export and install

1. Sign in to your personal Matie, open **Character → Name & avatar**, and choose
   **Download Matie Pet**. Export uses the saved name and selected animation,
   including an owned upload. Pending previews and unsaved edits are not exported.
2. In the personal Site's retained source project, run the installed SDK command:

   ```sh
   npx --no-install matie-pet --bundle /absolute/path/matie-codex-pet.json
   ```

   It installs under `$CODEX_HOME/pets` when configured, otherwise `~/.codex/pets`.
   Use `--pets-dir /absolute/test-directory` to verify in an isolated location.
   The command performs no network requests, model calls or credential changes.
3. Refresh **Settings → Pets** in the desktop app and choose the saved Matie.
   In a supported interactive Codex terminal, use `/pets` to select it. The
   installer reports `selected: false` and never changes your current selection.
4. Authorize the same Site's private MCP through its supported connection flow.
   Read `matie_pet` to check the origin, then `matie_status` and a Taste cabinet.
   Existing MCP authorization is reused; the Pet file contains no grant or token.

If the selected avatar is a still illustration, use the installed `hatch-pet`
skill with that image as the reference. Generate genuine v2 motion, validate and
review it, then upload/select it in Matie before export. A portrait is not an
animation; never tile or pad it into an allegedly working atlas. An existing
valid v1 atlas remains usable as v1; exporting it does not claim it was upgraded.

## Portable file and validation

`@matestable/matie-contracts/pet` exposes the strict `petIdentitySchema`,
`petManifestSchema`, `petBundleSchema`, and `MAX_PET_BYTES`. The file format is
`matie-codex-pet/1`: a local manifest, source origin/MCP address and one canonical
base64 PNG/WebP with byte count and SHA-256. No Taste, conversation, hidden
Character instructions, provider configuration or authentication is included.

Owner-only `GET /api/personal/pet` and `matie_pet` return saved identity and image
metadata. They do not publish a private image. The browser reads the image through
its existing same-origin session and creates the download locally. The schema
rejects credentials/query strings in connection addresses and a foreign MCP
origin. Custom media hosts should supply the client's documented `image` runtime
adapter; private assets must not be exposed through a public installation URL.

`@matestable/matie-client-sdk/avatar/pet` exports `createPetBundle(identity, blob)`
and `petSetupRequest(origin)`. The installer validates the schema, hash, original
file type, complete decoded dimensions and v1/v2 grid, visible required cells,
transparent margins and empty unused cells. These checks cannot prove semantic
animation quality; review actual motion when generating new art.

The server SDK provides `validatePetBundle` from `./avatar/pet` and
`installMatiePet` from `./pet/install` for custom local tools:

```js
import { readFile } from 'node:fs/promises';
import { installMatiePet } from '@matestable/matie-server-sdk/pet/install';
const bundle = JSON.parse(await readFile('/absolute/path/matie-codex-pet.json', 'utf8'));
const result = await installMatiePet({ bundle, petsDirectory: '/absolute/path/test-pets' });
console.log(result.directory); // Local appearance only; memoryConnected and selected are false.
```

## Updates and recovery

Download a fresh file after changing the saved avatar/name, then repeat with
`--update`. The instance-derived Pet ID stays stable. The installer verifies the
recorded managed files before replacing them and preserves additional owner
files. Modified manifests/images, symlink targets and conflicting new filenames
stop the update without overwriting them. No existing custom Pet is adopted
without its matching installation record.

A short-lived `<pet-id>.install-lock` directory excludes concurrent installation.
A crash may leave the old package in its `previous` child. Confirm the installer
has stopped before recovery: if the final Pet directory is absent, move `previous`
back to its original location; if both exist, compare them and keep the wanted
copy before removing the lock. Never remove a lock merely because a tool timed
out. Re-run validation/installation after recovery. The installer does not edit
Codex config or undo independent MCP/model authorization.

## Platform contract

Current official guidance describes local desktop/terminal Pets and their scope:
[Pets](https://learn.chatgpt.com/docs/pets). The supported HTTPS install link is
listed in [Commands](https://learn.chatgpt.com/docs/reference/commands#pets).
Private Matie files use the local package route so no public image link is needed.
The desktop app's bundled `hatch-pet` contract supplies `pet.json` fields:
`id`, `displayName`, `description`, `spriteVersionNumber`, `spritesheetPath`.
This route is distinct from uploading or selecting a ChatGPT web Pet.
