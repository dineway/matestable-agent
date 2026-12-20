import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { personalMatieFixture } from './helpers/personal-matie.ts';
import { PersonalChatStore } from '@matestable/matie-server-sdk/chat/store';
import { defaultPersonalModel } from '@matestable/matie-server-sdk/settings';
import { personalTasteHash } from '@matestable/matie-server-sdk/model/context';
import { personalRequest } from '@matestable/matie-server-sdk/http';
import { validateTasteArchive, tasteArchiveDigest, MAX_TASTE_HISTORY_ARCHIVE_BYTES } from '@matestable/matie-server-sdk/archive';

async function savedChat(f: Awaited<ReturnType<typeof personalMatieFixture>>, status: 'completed' | 'failed' = 'completed') {
 const store = new PersonalChatStore(f.db, 'site-owner');
 const input = { chatId: randomUUID(), requestId: randomUUID(), text: 'How do I keep broth clear?', retry: false };
 const hash = personalTasteHash(await f.store.read());
 const { turn } = await store.begin(input, defaultPersonalModel, hash);
 await store.save(turn, status === 'completed' ? 'Keep a gentle simmer.' : 'Partial reply', status,
  status === 'failed' ? { code: 'MODEL_OFFLINE', message: 'The provider was unavailable.' } : undefined);
 return { input, hash, store };
}

for (const retention of ['retain', 'delete'] as const) test(`opt-in history survives a ${retention} handoff without replaying imported requests`, async () => {
 const a = await personalMatieFixture(), b = await personalMatieFixture('site-owner', 'https://destination.example');
 try {
  const saved = await savedChat(a, 'failed');
  assert.equal((await a.transfer.export()).version, 2);
  assert.ok(!('history' in await a.transfer.export()));
  const prepared = await a.transfer.prepare('https://destination.example', retention, 3);
  assert.equal(prepared.archive.version, 3);
  assert.deepEqual(await a.transfer.resume(prepared.transferId), prepared);
  assert.doesNotMatch(JSON.stringify(prepared.archive), /attempt_id|lease_until|owner_id|private_key|modelKey/);
  const receipt = await b.transfer.restore(prepared.archive);
  assert.deepEqual(await b.transfer.restore(prepared.archive), receipt);
  const restored = new PersonalChatStore(b.db, 'site-owner');
  assert.equal((await restored.read(saved.input.chatId)).turns[0].reply, 'Partial reply');
  assert.equal((await restored.read(saved.input.chatId)).turns[0].importedFrom, 'https://source.example');
  const release = await a.transfer.release(receipt); await b.transfer.activate(release);
  await assert.rejects(restored.begin({ ...saved.input, retry: true }, defaultPersonalModel, saved.hash), { code: 'MATIE_IMPORTED_REPLY' });
  const next = await restored.begin({ ...saved.input, requestId: randomUUID(), text: 'Continue with a new question.' }, defaultPersonalModel, saved.hash);
  assert.equal(next.started, true); await restored.stop(next.turn.id);
  assert.equal(a.sqlite.prepare('SELECT count(*) AS n FROM matie_personal_chats').get().n, retention === 'delete' ? 0 : 1);
  assert.equal((await b.store.read()).writable, true);
  const again = await b.transfer.export(3); assert.equal(again.version, 3);
  assert.equal(again.history.turns[0].sourceOrigin, 'https://source.example');
 } finally { a.sqlite.close(); b.sqlite.close(); }
});

test('history restore rolls back Taste and conversations together on a storage failure', async () => {
 const a = await personalMatieFixture(), b = await personalMatieFixture();
 try {
  await a.store.remember({ reference: 'note', kind: 'owner', title: 'Note', direct: true, text: 'I like clear broth.' }, [{ text: 'I like clear broth.', category: 'Food & flavour', basis: 'statement' }]);
  await savedChat(a); const archive = await a.transfer.export(3);
  b.sqlite.exec("CREATE TRIGGER fail_history BEFORE INSERT ON matie_personal_turns BEGIN SELECT RAISE(ABORT,'history write failed'); END;");
  await assert.rejects(b.transfer.restore(archive), /history write failed/);
  assert.equal((await b.store.read()).memories.length, 0);
  assert.equal(b.sqlite.prepare('SELECT count(*) AS n FROM matie_personal_chats').get().n, 0);
  assert.equal((await b.store.read()).writable, true);
 } finally { a.sqlite.close(); b.sqlite.close(); }
});

test('active replies block history export; expired partial replies become immutable interrupted records', async () => {
 const f = await personalMatieFixture();
 try {
  const store = new PersonalChatStore(f.db, 'site-owner');
  const input = { chatId: randomUUID(), requestId: randomUUID(), text: 'Explain stock.', retry: false };
  const { turn } = await store.begin(input, defaultPersonalModel, personalTasteHash(await f.store.read()));
  await assert.rejects(f.transfer.prepare('https://destination.example', 'retain', 3), { code: 'TASTE_CHAT_ACTIVE' });
  assert.equal((await f.store.read()).writable, true);
  f.sqlite.prepare('UPDATE matie_personal_turns SET lease_until=0 WHERE id=?').run(turn.id);
  const archive = await f.transfer.export(3); assert.equal(archive.version, 3);
  assert.equal(archive.history.turns[0].status, 'interrupted');
  assert.equal(tasteArchiveDigest(validateTasteArchive(JSON.parse(JSON.stringify(archive)))), tasteArchiveDigest(archive));
 } finally { f.sqlite.close(); }
});

test('restored context remains usable only until current Taste changes', async () => {
 const a = await personalMatieFixture(), b = await personalMatieFixture();
 try {
  const { input, hash } = await savedChat(a);
  const receipt = await b.transfer.restore(await a.transfer.export(3));
  await b.transfer.recoverBackup(receipt.transferId, 'replace-unavailable-source');
  const store = new PersonalChatStore(b.db, 'site-owner');
  assert.equal((await store.history(input.chatId, Number.MAX_SAFE_INTEGER, hash)).length, 1);
  await b.store.remember({ reference: 'new', kind: 'owner', title: 'Boundary', direct: true, text: 'Avoid peanuts.' }, [{ text: 'Avoid peanuts.', category: 'Dietary boundaries', basis: 'statement' }]);
  assert.equal((await store.history(input.chatId, Number.MAX_SAFE_INTEGER, personalTasteHash(await b.store.read()))).length, 0);
  assert.equal((await store.read(input.chatId)).turns[0].reply, 'Keep a gentle simmer.');
 } finally { a.sqlite.close(); b.sqlite.close(); }
});

test('history schemas reject missing conversations, duplicates, internal fields, invalid text and oversized backups', async () => {
 const f = await personalMatieFixture();
 try {
  await savedChat(f); const archive = await f.transfer.export(3); assert.equal(archive.version, 3);
  const invalid = structuredClone(archive); invalid.history.chats = [];
  assert.throws(() => validateTasteArchive(invalid), { code: 'TASTE_ARCHIVE_LINKS_INVALID' });
  assert.throws(() => validateTasteArchive({ ...archive, version: 2 }), { code: 'TASTE_ARCHIVE_INVALID' });
  const duplicate = structuredClone(archive); duplicate.history.turns.push(duplicate.history.turns[0]);
  assert.throws(() => validateTasteArchive(duplicate), { code: 'TASTE_ARCHIVE_DUPLICATES' });
  const secret = structuredClone(archive); Object.assign(secret.history.turns[0], { attempt_id: 'not-transferable' });
  assert.throws(() => validateTasteArchive(secret), { code: 'TASTE_ARCHIVE_INVALID' });
  const unicode = structuredClone(archive); unicode.history.turns[0].reply = 'bad\ud800';
  assert.throws(() => validateTasteArchive(unicode), { code: 'TASTE_ARCHIVE_ENCODING_INVALID' });
  assert.throws(() => validateTasteArchive({ ...archive, padding: 'x'.repeat(MAX_TASTE_HISTORY_ARCHIVE_BYTES) }), { code: 'TASTE_ARCHIVE_TOO_LARGE' });
 } finally { f.sqlite.close(); }
});

test('migration preserves an existing frozen v2 transfer and HTTP negotiates opt-in history', async () => {
 const f = await personalMatieFixture('site-owner', 'https://source.example', true, '0012_chat_memory_baseline.sql');
 try {
  const prepared = await f.transfer.prepare('https://destination.example', 'retain');
  f.sqlite.exec(await readFile('packages/matie-server/migrations/0013_conversation_archives.sql', 'utf8'));
  assert.deepEqual(await f.transfer.resume(prepared.transferId), prepared);
  await f.transfer.cancel(prepared.transferId);
  await savedChat(f);
  const response = await personalRequest(new Request('https://source.example/api/personal/export?archiveVersion=3'), { db: f.db, userId: 'site-owner', setupAllowed: false, modelKeyAvailable: false });
  assert.equal(response.status, 200); assert.equal((await response.json()).history.turns.length, 1);
 } finally { f.sqlite.close(); }
});
