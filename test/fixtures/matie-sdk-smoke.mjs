import assert from 'node:assert/strict';
import { readFile, readdir, realpath, writeFile, mkdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dev } from 'astro';
import { createMatieClient } from '@matestable/matie-client-sdk';
import { installMatieAssets } from '@matestable/matie-client-sdk/assets';
import { prepareMatieUpgrade } from '@matestable/matie-client-sdk/upgrade';
import { personalRequest } from '@matestable/matie-server-sdk/http';
import { PersonalTasteStore } from '@matestable/matie-server-sdk/taste';
import { privateTasteDocument } from '@matestable/matie-server-sdk/taste/documents';
import { planPrivateTasteFieldEdit, resolveTasteMemoryField } from '@matestable/matie-server-sdk/taste/fields';
import { PersonalModelRunner } from '@matestable/matie-server-sdk/model/runner';
import { LocalChatGPTPlan } from '@matestable/matie-server-sdk/codex/local';
import { createRawMatieClient } from '@matestable/matie-server-sdk/examples/raw-client';
import { createNodeMatieServer, openNodeTasteDatabase } from '@matestable/matie-server-sdk/examples/node-host';
import { verifyMatieHttpContract } from '@matestable/matie-server-sdk/examples/conformance';
import { personalMcpTools } from '@matestable/matie-server-sdk/mcp';
import { tasteArchiveDigest, canonicalTasteArchive, validateTasteArchive } from '@matestable/matie-server-sdk/archive';
import { tasteDocumentSchema } from '@matestable/matie-contracts/taste-ui';

const artifacts = JSON.parse(await readFile('sdk-artifacts.json', 'utf8'));
assert.equal(typeof prepareMatieUpgrade, 'function');
assert.equal(typeof createNodeMatieServer, 'function'); assert.equal(typeof openNodeTasteDatabase, 'function'); assert.equal(typeof verifyMatieHttpContract, 'function');
assert.match(await readFile(new URL('./docs/upgrades.md', import.meta.resolve('@matestable/matie-client-sdk/package.json')), 'utf8'), /Source reversal never reverses database migrations/);
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
const migrationDirectory = new URL('./migrations/', import.meta.resolve('@matestable/matie-server-sdk/package.json'));
const migrations = (await readdir(migrationDirectory)).filter(name => name.endsWith('.sql')).sort();
for (const name of migrations) sqlite.exec(await readFile(new URL(name, migrationDirectory), 'utf8'));
const db = {
 all: async ({sql,values=[]}) => sqlite.prepare(sql).all(...values),
 batch: async statements => {
  sqlite.exec('BEGIN');
  try { const result=statements.map(({sql,values=[]})=>({changes:Number(sqlite.prepare(sql).run(...values).changes)})); sqlite.exec('COMMIT'); return result; }
  catch(error){sqlite.exec('ROLLBACK');throw error;}
 },
};
try {
 const planDirectory = process.cwd() + '/local-plan-fixture';
 const plan = await LocalChatGPTPlan.open({ directory: planDirectory });
 assert.deepEqual(await plan.status(), { activeProfileId: null, profiles: [] });
 const planCommand = fileURLToPath(new URL('./scripts/matie-plan.mjs', import.meta.resolve('@matestable/matie-server-sdk/package.json')));
 assert.deepEqual(JSON.parse(execFileSync(process.execPath, [planCommand, 'status', '--directory', planDirectory], { encoding: 'utf8' })), { activeProfileId: null, profiles: [] });
 await new PersonalTasteStore(db,'isolated-test-owner').initialize();
 assert.deepEqual(await new PersonalModelRunner(db,'isolated-test-owner').status(), { connections: [], pairs: [] });
 assert.equal(privateTasteDocument({ cabinet:'flavour',cabinets:[],fields:[],notes:[] }).fields.length,5);
 const editable = privateTasteDocument({ cabinet:'flavour',cabinets:[],fields:[],notes:[] }).fields[0];
 assert.equal(planPrivateTasteFieldEdit(editable,{cabinet:editable.cabinet,field:editable.id,version:editable.version,value:'Bright citrus'}).value,'Bright citrus');
 assert.throws(()=>resolveTasteMemoryField([editable],[],{category:'Dietary boundaries',fieldKey:editable.id}),{code:'TASTE_FIELD_INVALID'});
 const context={db,userId:'isolated-test-owner',setupAllowed:false,modelKeyAvailable:false};
 const client=createMatieClient({baseUrl:'https://isolated.example/api/personal',fetch:(url,init)=>personalRequest(new Request(url,init),context)});
 const raw=createRawMatieClient({baseUrl:'https://isolated.example/api/personal',fetch:(url,init)=>personalRequest(new Request(url,init),context)});
 assert.equal((await raw.document()).id,'flavour');
 const api=JSON.parse(await readFile(new URL('./docs/openapi.json',import.meta.resolve('@matestable/matie-server-sdk/package.json')),'utf8'));
 const mcp=JSON.parse(await readFile(new URL('./docs/mcp-tools.json',import.meta.resolve('@matestable/matie-server-sdk/package.json')),'utf8'));
 assert.ok(api.paths['/chat'].post.responses[200].content['text/event-stream']);
 assert.deepEqual(mcp.personal.tools,personalMcpTools);
 const vectors=JSON.parse(await readFile(new URL('./docs/archive-vectors.json',import.meta.resolve('@matestable/matie-server-sdk/package.json')),'utf8'));
 for(const vector of vectors.vectors){const archive=validateTasteArchive(vector.archive);assert.equal(canonicalTasteArchive(archive),vector.canonical);assert.equal(tasteArchiveDigest(archive),vector.digest);}
 assert.equal((await client.request('export')).version,2);
 assert.equal((await client.request('export?archiveVersion=1')).version,1);
 const world = await client.request('travel/state'); assert.equal(world.authority,'personal'); assert.equal(world.coins,120);
 const media = await client.request('travel/media/status'); assert.equal(media.ready,0); assert.equal(media.settings.image,null);
 const document=await client.getDocument('flavour');const field=document.fields.find(f=>f.id==='flavour:judgments');
 const saved=await client.saveField({cabinet:field.cabinet,field:field.id,version:field.version,value:'I prefer a clean finish.'});
 assert.equal(tasteDocumentSchema.safeParse(saved).success,true);
 assert.equal((await client.getDocument('flavour')).fields.find(f=>f.id===field.id).value,'I prefer a clean finish.');
 const overview = await client.getTaste(), state = await client.request('state');
 await mkdir('src/pages', { recursive: true });
 await writeFile('astro.config.mjs', 'export default { output: "server" };\n');
 await writeFile('src/pages/index.astro', `---
import TasteCabinets from '@matestable/matie-client-sdk/components/TasteCabinets.astro';
import PersonalMatie from '@matestable/matie-client-sdk/components/PersonalMatie.astro';
import OfficialPlayground from '@matestable/matie-client-sdk/components/StandalonePlayground.astro';
import { createMatieClient } from '@matestable/matie-client-sdk';
const overview = ${JSON.stringify(overview)};
const state = ${JSON.stringify(state)};
const environment = { apiBase: '/api/personal', mode: 'personal' as const, draftScope: state.draftScope, writable: true, overviewHref: '/taste', showEvidence: true };
const client = createMatieClient({ baseUrl: '/api/personal', fetch: async input => Response.json(String(input).endsWith('status') ? { owner: true, signedIn: true, initialized: true, setupAvailable: false } : state) });
---
<TasteCabinets initial={overview} {environment} />
<PersonalMatie {client}><section slot="playground">Owner custom scene</section></PersonalMatie>
<OfficialPlayground config={{ officialOrigin: 'https://matestable.com', namespace: 'garden' }} />
`);
 const preview = await dev({ root: process.cwd(), server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
 try {
  const response = await fetch(`http://127.0.0.1:${preview.address.port}/`); assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html,/Public Taste/);assert.match(html,/Private Taste/);assert.match(html,/Flavour &amp; texture/);
  assert.match(html,/Owner custom scene/);assert.match(html,/Connecting to Matie/);
  assert.doesNotMatch(html,/<astro-island|react-dom|react\/jsx-runtime/);
 } finally { await preview.stop(); }
 const css=await readFile(new URL(import.meta.resolve('@matestable/matie-client-sdk/taste.css')),'utf8');assert.match(css,/tokens\.css/);
 const assets = await installMatieAssets('public');
 assert.ok(assets.written > 0);
 assert.ok((await readFile('public/images/matie/playground/garden-atlas.webp')).length > 0);
 for (const name of ['hills', 'terrace', 'flowers', 'carousel', 'horse', 'wheel', 'wheel-base', 'cup', 'boat-base', 'boat', 'car']) {
  const sprite = await readFile(`public/images/matie/playground/flower-garden/${name}.webp`);
  assert.equal(sprite.toString('ascii', 8, 12), 'WEBP');
 }
 const mapVersion = JSON.parse(await readFile(new URL(import.meta.resolve('maplibre-gl/package.json')), 'utf8')).version;
 assert.match(await readFile(`public/vendor/matie-maplibre/${mapVersion}/maplibre-gl-worker.mjs`, 'utf8'), /maplibre-gl-shared\.mjs/);
 assert.ok((await readFile(`public/vendor/matie-maplibre/${mapVersion}/maplibre-gl-shared.mjs`)).length > 0);
 await writeFile('public/custom-theme.css', ':root { --brand: #123456; }');
 assert.equal((await installMatieAssets('public')).written, 0);
 assert.equal(await readFile('public/custom-theme.css', 'utf8'), ':root { --brand: #123456; }');
 for(const name of ['@matestable/matie-client-sdk','@matestable/matie-server-sdk','@matestable/matie-contracts']){
  const installed=await realpath(new URL(import.meta.resolve(`${name}/package.json`)));
  assert.ok(installed.startsWith(process.cwd()+'/node_modules/'),installed);
  const pkg=JSON.parse(await readFile(installed,'utf8'));assert.equal(pkg.version,artifacts.packages.find(item=>item.name===pkg.name).version);
  assert.doesNotMatch(JSON.stringify(pkg.dependencies),/workspace:|\.\.\//);
  assert.doesNotMatch(JSON.stringify({ dependencies: pkg.dependencies, peers: pkg.peerDependencies }), /"react(?:-dom)?"/);
 }
 console.log(`Clean installed artifacts: local plan export/command, owner HTTP edit/read, runner status, shared Taste documents, game/media state, schemas, Taste/personal/official UI SSR, installed assets with preserved customization, styles and all ${migrations.length} packaged migrations pass without repository imports or symlinks.`);
} finally { sqlite.close(); }
