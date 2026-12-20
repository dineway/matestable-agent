# Releasing Matie

Run the following steps from a clean checkout. Use Node.js 24.9.0 for the Astro starters. Keep secrets, test accounts and private instances outside this workspace.

1. Select new versions for the changed packages in `packages/`. Both SDKs pin the exact contracts version when pnpm packs them. Changing contracts requires new SDK versions too. Keep the existing release hashes intact.
2. Run `pnpm install`, `pnpm build:matie-sdk` and `node scripts/document-matie-sdk.mjs`. Review any API changes. Then run `pnpm package:matie-sdk`. This prepares unpublished tarballs for both templates and switches their manifests to local files.
3. Update the two npm locks and run the local checks.

```sh
for skill in matie-create matie-playground-build; do
  (cd "skills/$skill/assets/starter" && npm install --package-lock-only --ignore-scripts --no-audit --no-fund)
done
pnpm test
```

4. Prepare each starter outside the checkout using the commands in the [README](README.md). Run `npm ci`, `npm run check` and `npm run build` in each. Run `npm run db:migrate:local` on the fresh independent instance. Check the contents of all three archives with `npm publish --dry-run --access public <tarball>`.
5. When authorized, publish the exact verified tarballs under `skills/matie-create/assets/starter/vendor/` to the public npm registry. For stable releases publish contracts first, then server and client, using `npm publish <tarball> --tag latest --access public`. Do not publish the workspace root. A successful submission may precede registry availability.
6. Check each version and distribution tag. Run `pnpm verify:registry --promote` only after all three versions are available. This checks registry bytes and npm integrity, performs an isolated installation and updates the template dependency pins and lockfile URLs. Keep the matching archives for verification and Agent bootstrap.
7. Repeat `pnpm test` and both clean starter installations and builds. Commit the sources, changelog, release manifest, archives and both locks together. Tag the verified commit. Repacking after promotion changes the templates back to local candidates.
