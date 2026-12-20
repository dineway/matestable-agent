import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const registry = 'https://registry.npmjs.org';
const roots = ['matie-create', 'matie-playground-build'].map(name => resolve('skills', name, 'assets/starter'));
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const manifests = await Promise.all(roots.map(root => readJson(join(root, 'sdk-artifacts.json'))));
const packages = [];
for (const item of manifests[0].packages) {
  const metadata = JSON.parse(execFileSync('npm', ['view', `${item.name}@${item.version}`, '--json', `--registry=${registry}`], { encoding: 'utf8' }));
  assert.equal(metadata.name, item.name);
  assert.equal(metadata.version, item.version);
  assert.equal(new URL(metadata.dist.tarball).origin, registry);
  const response = await fetch(metadata.dist.tarball, { redirect: 'error' });
  assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(createHash('sha256').update(bytes).digest('hex'), item.sha256, `${item.name}: registry artifact differs from the tested archive`);
  assert.equal(`sha512-${createHash('sha512').update(bytes).digest('base64')}`, metadata.dist.integrity);
  for (let index = 0; index < roots.length; index++) {
    assert.deepEqual(manifests[index].packages.find(candidate => candidate.name === item.name), item);
    assert.equal(createHash('sha256').update(await readFile(join(roots[index], 'vendor', item.file))).digest('hex'), item.sha256);
  }
  packages.push({ ...item, integrity: metadata.dist.integrity, tarball: metadata.dist.tarball });
}

const manifest = { format: 'matie-sdk-artifacts/1', published: true, packages };
const directory = await mkdtemp(join(tmpdir(), 'matie-registry-consumer-'));
try {
  const dependencies = Object.fromEntries(packages.map(item => [item.name, item.version]));
  await writeFile(join(directory, 'package.json'), JSON.stringify({ private: true, type: 'module', dependencies: { ...dependencies, astro: '7.4.7' }, overrides: dependencies }, null, 2));
  await writeFile(join(directory, 'sdk-artifacts.json'), JSON.stringify(manifest));
  execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', `--registry=${registry}`], { cwd: directory, stdio: 'inherit' });
  const lock = await readJson(join(directory, 'package-lock.json'));
  for (const item of packages) {
    assert.equal(lock.packages[`node_modules/${item.name}`].resolved, item.tarball);
    assert.equal(lock.packages[`node_modules/${item.name}`].integrity, item.integrity);
  }
  await copyFile(resolve('test/fixtures/matie-sdk-smoke.mjs'), join(directory, 'smoke.mjs'));
  execFileSync(process.execPath, ['smoke.mjs'], { cwd: directory, stdio: 'inherit' });
  if (process.argv.includes('--promote')) {
    for (const root of roots) {
      const metadata = await readJson(join(root, 'package.json'));
      const lock = await readJson(join(root, 'package-lock.json'));
      for (const item of packages) {
        const installed = lock.packages?.[`node_modules/${item.name}`];
        assert.equal(installed?.version, item.version, 'Promote the already tested candidate lockfile.');
        assert.equal(installed?.integrity, item.integrity, 'The locked candidate must match the registry bytes.');
        metadata.dependencies[item.name] = item.version;
        metadata.overrides[item.name] = item.version;
        lock.packages[''].dependencies[item.name] = item.version;
        // npm can retain a file URL when the registry version has identical bytes.
        installed.resolved = item.tarball;
      }
      await writeFile(join(root, 'package.json'), JSON.stringify(metadata, null, 2) + '\n');
      await writeFile(join(root, 'package-lock.json'), JSON.stringify(lock, null, 2) + '\n');
      await writeFile(join(root, 'sdk-artifacts.json'), JSON.stringify(manifest, null, 2) + '\n');
    }
  }
  await mkdir(resolve("reports/matie-sdk"), { recursive: true });
  await writeFile(resolve('reports/matie-sdk/astro-registry-release.json'), JSON.stringify({ verifiedAt: new Date().toISOString(), registry, packages, cleanRegistryInstall: true, installedSmoke: 'passed', promotedStarters: process.argv.includes('--promote'), hostedDeployment: false }, null, 2) + '\n');
  console.log('Registry artifacts match the tested archives; fresh registry installation and native Astro/API smoke checks passed.');
} finally {
  await rm(directory, { recursive: true, force: true });
}
