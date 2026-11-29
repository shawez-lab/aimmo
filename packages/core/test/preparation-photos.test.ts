import { expect, it } from 'vitest';
import { CertificatsPhotos, DepotsStudio } from '../src/studio/index.ts';
import { setupAnnonce } from './annonces-jeu.ts';
import { describeWithSqlite } from './sqlite.ts';
import { publicPhotoFixture, jpegWithPrivateBlock } from './photos-publiques-jeu.ts';
import type { JournalData } from '../src/journal/types.ts';
import { appendEvent } from '../src/journal/journal.ts';

const sha = async (b: Uint8Array) => Buffer.from(await crypto.subtle.digest('SHA-256', b)).toString('hex');
async function setup() {
  const t = await setupAnnonce({ twin: false });
  const files = new Map<string, Uint8Array>();
  const deposits = new DepotsStudio(t.db, t.acces, t.journal, { put: async (ref, bytes) => { files.set(ref, bytes.slice()); } }, { now: t.now });
  const has = async (ref: string) => files.has(ref);
  const certs = new CertificatsPhotos(t.db, t.acces, t.journal, { has }, { now: t.now });
  const deposit = async (kind: 'original' | 'photo', bytes: Uint8Array) => {
    const result = await deposits.deposit(t.agent, t.propertyId, { kind, contentType: 'image/jpeg', edit: 'aucune', sha256: await sha(bytes), declaredSize: bytes.length, read: async () => bytes });
    if (!result.ok) throw new Error(result.code); return result.value;
  };
  const original = jpegWithPrivateBlock(), prepared = publicPhotoFixture();
  const a = await deposit('original', original), b = await deposit('photo', prepared);
  const input = { resultRef: b.ref, resultSha256: b.sha256, originalRef: a.ref, originalSha256: a.sha256, operations: [], processedOn: 'appareil', preparation: 'jpeg_srgb' };
  return { ...t, certs, files, deposit, original, prepared, a, b, input };
}

describeWithSqlite('DS019b2 · préparation technique déclarée à part', () => {
  it('[R46, R130] un JPEG préparé sans correction a ses propres octets et son certificat le dit honnêtement', async () => {
    const t = await setup(), result = await t.certs.record(t.agent, t.propertyId, t.input);
    expect(t.a.sha256).not.toBe(t.b.sha256); expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.code);
    expect(result.value.corrections).toEqual([]); expect(result.value.preparation?.kind).toBe('jpeg_srgb');
    expect(result.value.statement).toContain('JPEG sRGB'); expect(result.value.statement).toContain('pixels');
    expect(result.value.statement).not.toContain('publiée est l’original');
    expect(t.files.get(t.a.ref)).toEqual(t.original); expect(t.files.get(t.b.ref)).toEqual(t.prepared);
    expect(await t.certs.certificate(result.value.token)).toEqual(result.value);
    expect(await t.certs.record(t.agent, t.propertyId, t.input)).toEqual(result);
    expect(JSON.parse((await t.db.first<{data:string}>("SELECT data FROM journal WHERE type='studio.photo.certifiee'"))!.data)).toMatchObject({operations:[],preparation:'jpeg_srgb'});
  });

  it('[R130, R10] préparation inconnue, empreinte déclarée fausse et absence de preuve ne donnent aucun certificat', async () => {
    const t = await setup();
    for (const preparation of ['autre',null,1,{}]) expect(await t.certs.record(t.agent, t.propertyId, { ...t.input, preparation })).toMatchObject({ ok: false, code: 'preparation_inconnue' });
    for (const field of ['resultSha256', 'originalSha256']) expect(await t.certs.record(t.agent, t.propertyId, { ...t.input, [field]: 'c'.repeat(64) })).toMatchObject({ ok: false, rule: 'R130', code: 'empreinte_depot_differente' });
    const unproved = `biens/${t.propertyId}/originaux/99999999-0000-4000-8000-000000000000.jpg`; t.files.set(unproved, t.original);
    expect(await t.certs.record(t.agent, t.propertyId, { ...t.input, originalRef: unproved })).toMatchObject({ ok: false, rule: 'R130', code: 'preuve_depot_absente' });
    const noMode = { ...t.input, preparation: undefined };
    expect(await t.certs.record(t.agent, t.propertyId, noMode)).toMatchObject({ ok: false, code: 'empreinte_incoherente' });
    expect(await t.certs.publishable(t.propertyId)).toEqual([]);
  });

  it('[R130, R46] une ancienne preuve sans constat de format ne peut pas attester un nettoyage JPEG', async () => {
    const t = await setup();
    await appendEvent(t.journal, { type: 'studio.depot', actor: 'agent:exemple', subject: `property:${t.propertyId}`, data: { rule: 'R130', kind: 'photo', ref: t.b.ref, size: t.prepared.length, sha256: t.b.sha256 } }, t.now);
    expect(await t.certs.record(t.agent, t.propertyId, t.input)).toMatchObject({ ok: false, rule: 'R130', code: 'preuve_image_absente' });
  });

  it('[R16, R130] le fichier d’un autre agent ou une référence injectée est refusé avant de lire les preuves', async () => {
    const t = await setup();
    expect(await t.certs.record(t.sam, t.propertyId, t.input)).toMatchObject({ ok: false, rule: 'R16' });
    for (const ref of ['../original.jpg', t.a.ref.replace(t.propertyId, 'autre-bien'), t.a.ref + '?source=ailleurs']) expect(await t.certs.record(t.agent, t.propertyId, { ...t.input, originalRef: ref })).toMatchObject({ ok: false, code: 'sans_original' });
  });

  it('[R130, R17] la migration ajoute seulement une précision aux nouveaux certificats et garde les anciens immuables', async () => {
    const { withMigrationsBefore, loadMigrations } = await import('./migrations.ts');
    const { applyMigrations } = await import('../src/db/migrations.ts');
    const t = await withMigrationsBefore('4119_preparation_photos', () => setupAnnonce({ twin: false }));
    const result = `biens/${t.propertyId}/0b6f1d2e-1111-4a2b-8c3d-000000000001.jpg`, original = `biens/${t.propertyId}/originaux/0b6f1d2e-1111-4a2b-8c3d-00000000000a.jpg`;
    await t.db.run("INSERT INTO photo_certificates (id,token,property_id,network_id,result_ref,result_sha256,original_ref,original_sha256,operations,virtual_staging,processed_on,recorded_by,recorded_at,local_edits) VALUES ('historique',?,?,?,?,?,?,?, ?,0,'appareil','agent:essai',?,'[]')", ['e'.repeat(32), t.propertyId, t.network.id, result, 'b'.repeat(64), original, 'a'.repeat(64), JSON.stringify([{ op: 'contraste', amount: 12 }]), t.now().toISOString()]);
    const certs = new CertificatsPhotos(t.db,t.acces,t.journal,{has:async()=>true},{now:t.now}), before = await certs.certificate('e'.repeat(32));
    expect(before).not.toHaveProperty('preparation');
    await applyMigrations(t.db,loadMigrations());
    expect(await certs.certificate('e'.repeat(32))).toEqual(before);
    expect(await certs.record(t.agent,t.propertyId,{resultRef:result,resultSha256:'b'.repeat(64),originalRef:original,originalSha256:'a'.repeat(64),operations:[{op:'contraste',amount:12}],processedOn:'appareil'})).toEqual({ok:true,value:before});
    await expect(t.db.run("UPDATE photo_certificates SET publication_preparation='jpeg_srgb' WHERE id='historique'")).rejects.toThrow();
    await expect(t.db.run("DELETE FROM photo_certificates WHERE id='historique'")).rejects.toThrow();
    await expect(t.db.run("INSERT INTO photo_certificates SELECT 'faux','ffffffffffffffffffffffffffffffff',property_id,network_id,result_ref||'x',result_sha256,original_ref,original_sha256,operations,virtual_staging,processed_on,recorded_by,recorded_at,local_edits,'faux' FROM photo_certificates WHERE id='historique'")).rejects.toThrow();
  });

  it('[R16, R130] la preuve est celle du même sujet et du même ref, les jokers SQL restent littéraux et chaque champ est revérifié', async () => {
    const { fileDepositProof } = await import('../src/studio/preuves-depot.ts');
    const t = await setup(), propertyId = 'bien_invente', ref = `biens/${propertyId}/00000001-0000-4000-8000-000000000000.jpg`;
    const good = {kind:'photo',ref,size:500,sha256:'a'.repeat(64),publicImage:{contentType:'image/jpeg',width:16,height:12}};
    const event = (data: JournalData, subject = propertyId) => appendEvent(t.journal,{type:'studio.depot',actor:'systeme:essai',subject:`property:${subject}`,data},t.now);
    await event({...good,ref:ref.replace('bien_invente','bienXinvente')}); expect(await fileDepositProof(t.db,propertyId,ref,'photo')).toBeNull();
    await event(good,'autre'); expect(await fileDepositProof(t.db,propertyId,ref,'photo')).toBeNull();
    await event(good); expect(await fileDepositProof(t.db,propertyId,ref,'photo')).toEqual(good);
    for (const patch of [{sha256:'A'.repeat(64)},{kind:'original'},{size:0},{size:20*1024*1024+1},{publicImage:{contentType:'image/jpeg',width:0,height:12}},{publicImage:'autre'}]) {
      await event({...good,...patch}); expect(await fileDepositProof(t.db,propertyId,ref,'photo')).toBeNull();
    }
  });

});
