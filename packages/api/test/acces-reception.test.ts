import { constants, createHash, generateKeyPairSync, publicEncrypt } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { ENCRYPTED_APP_URL, encryptInvitation, invitationOaepLabel, prepareEncryptedRecipient, serializeEncryptedInvitation } from '../outils/acces-chiffre.ts';

const keys = generateKeyPairSync('rsa', { modulusLength: 3072 });
const other = generateKeyPairSync('rsa', { modulusLength: 3072 });
const publicDer = keys.publicKey.export({ type: 'spki', format: 'der' });
const privateDer = keys.privateKey.export({ type: 'pkcs8', format: 'der' });
const spki = publicDer.toString('base64');
const fingerprint = createHash('sha256').update(publicDer).digest('hex');
const at = new Date('2026-12-02T18:00:00.000Z');
const link = ENCRYPTED_APP_URL + '#invitation=' + 'A'.repeat(43); // Inventé, construit au runtime seulement.
const session = 'b'.repeat(32);
const repo = 'repos/shawez-lab/aimmo';
const validContext = { manualControlReturned: true, privateContextEstablished: true, deliveryProven: true };
const intent = {
  version: 1, repository: 'shawez-lab/aimmo', repositoryId: 123, workflowId: 456,
  workflowPath: '.github/workflows/creer-acces.yml', workflowBlobSha: 'c'.repeat(40),
  headSha: 'd'.repeat(40), actorId: 789, runId: 111, attempt: 2, artifactId: 222,
  recipientSpki: spki, recipientKeySha256: fingerprint, origin: 'https://aimmo-api.shawez.workers.dev',
};
type Receiver = typeof import('../outils/ouvrir-acces-chiffre.ts');
async function receiver(): Promise<Receiver> {
  const actual = await import('../outils/ouvrir-acces-chiffre.ts');
  async function quiet<T>(work: (capture: (line: string) => void) => Promise<T>): Promise<T> {
    const printed: unknown[] = [];
    const spies = [
      vi.spyOn(console, 'log').mockImplementation((...x) => { printed.push(x); }),
      vi.spyOn(console, 'error').mockImplementation((...x) => { printed.push(x); }),
      vi.spyOn(process.stdout, 'write').mockImplementation((value: string | Uint8Array) => { printed.push(String(value)); return true; }),
      vi.spyOn(process.stderr, 'write').mockImplementation((value: string | Uint8Array) => { printed.push(String(value)); return true; }),
    ];
    try { const result = await work(line => { printed.push(line); }); assertNoSecret(printed); return result; }
    finally { spies.forEach(spy => spy.mockRestore()); }
  }
  return { ...actual,
    receiveEncryptedInvitation: (input, deps, context) => quiet(capture => actual.receiveEncryptedInvitation(input, { ...deps, log: line => { capture(line); deps.log(line); } }, context)),
    initializeEncryptedRecipient: (deps, context) => quiet(capture => actual.initializeEncryptedRecipient({ ...deps, log: line => { capture(line); deps.log(line); } }, context)),
  };
}
function zip(body: string | Buffer, variant = 'valid'): Buffer {
  const script = `import io,sys,json,zipfile,base64,stat
v=json.loads(sys.stdin.read()); out=io.BytesIO()
with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:
 name={'traversal':'../invitation-chiffree.json','absolute':'/invitation-chiffree.json','directory':'invitation-chiffree.json/'}.get(v['variant'],'invitation-chiffree.json')
 info=zipfile.ZipInfo(name); info.compress_type=zipfile.ZIP_STORED if v['variant']=='stored' else zipfile.ZIP_DEFLATED
 if v['variant']=='symlink': info.create_system=3;info.external_attr=(stat.S_IFLNK|0o777)<<16
 if v['variant']=='special': info.create_system=3;info.external_attr=(stat.S_IFIFO|0o600)<<16
 z.writestr(info,base64.b64decode(v['body']))
 if v['variant'] in ('duplicate','extra'):z.writestr(name if v['variant']=='duplicate' else 'extra.txt',b'x')
sys.stdout.buffer.write(out.getvalue())`;
  const result = spawnSync('/usr/bin/python3', ['-c', script], { input: JSON.stringify({ variant, body: (typeof body === 'string' ? Buffer.from(body) : body).toString('base64') }), maxBuffer: 65536 });
  if (result.status !== 0) throw new Error('test_archive_refused');
  return result.stdout;
}
function fixture(body?: string | Buffer) {
  const envelope = encryptInvitation(prepareEncryptedRecipient(spki, ENCRYPTED_APP_URL), link, at);
  const bytes = zip(body ?? serializeEncryptedInvitation(envelope));
  const run = {
    id: intent.runId, workflow_id: intent.workflowId, path: intent.workflowPath, event: 'workflow_dispatch',
    head_branch: 'main', head_sha: intent.headSha, status: 'completed', conclusion: 'success', run_attempt: intent.attempt,
    actor: { id: intent.actorId }, triggering_actor: { id: intent.actorId },
    repository: { id: intent.repositoryId, full_name: intent.repository }, head_repository: { id: intent.repositoryId, full_name: intent.repository },
  };
  const artifact = {
    id: intent.artifactId, name: `invitation-chiffree-${intent.runId}-${intent.attempt}`, expired: false,
    size_in_bytes: bytes.length, digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex'), expires_at: '2026-12-03T18:00:00Z',
    workflow_run: { id: intent.runId, repository_id: intent.repositoryId, head_repository_id: intent.repositoryId, head_branch: 'main', head_sha: intent.headSha },
  };
  const events: string[] = [], outputs: string[] = [], sent: Record<string, unknown>[] = [];
  const responses: Record<string, unknown> = {
    [repo]: { id: intent.repositoryId, full_name: intent.repository },
    [`${repo}/actions/workflows/${intent.workflowId}`]: { id: intent.workflowId, path: intent.workflowPath, state: 'active' },
    [`${repo}/git/commits/${intent.headSha}`]: { sha: intent.headSha },
    [`${repo}/contents/${intent.workflowPath}?ref=${intent.headSha}`]: { path: intent.workflowPath, type: 'file', sha: intent.workflowBlobSha },
    [`${repo}/actions/runs/${intent.runId}`]: run,
    [`${repo}/actions/runs/${intent.runId}/attempts/${intent.attempt}`]: structuredClone(run),
    [`${repo}/actions/artifacts/${intent.artifactId}`]: artifact,
    [`${repo}/actions/artifacts/${intent.artifactId}/zip`]: bytes,
  };
  const messages: unknown[] = [
    { version: 1, type: 'key', session, pkcs8: privateDer.toString('base64') },
    { version: 1, type: 'shown', session }, { version: 1, type: 'closed', session },
  ];
  let date = new Date(at);
  const port = {
    send: vi.fn(async (value: Record<string, unknown>) => { events.push('send:' + String(value.type)); sent.push(value); }),
    read: vi.fn(async () => { events.push('private-read'); return messages.shift(); }),
    close: vi.fn(async () => { events.push('private-close'); }),
  };
  const deps = {
    read: vi.fn(async (path: string, _format: 'json' | 'zip') => { events.push('rest:' + path); if (!(path in responses)) throw new Error('invented private API detail'); return responses[path]; }),
    channel: vi.fn(async () => { events.push('channel'); return port; }),
    now: () => new Date(date), session: () => session, log: (value: string) => outputs.push(value),
  };
  return { deps, responses, port, messages, sent, outputs, events, envelope, bytes, run, artifact, setDate: (value: Date) => { date = value; } };
}
function assertNoSecret(values: unknown[]) {
  const text = JSON.stringify(values);
  expect(text.includes(link)).toBe(false); expect(text.includes(privateDer.toString('base64'))).toBe(false);
  expect(text.includes('invitation=')).toBe(false); expect(text.includes(other.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'))).toBe(false);
  expect(text.includes('PRIVATE KEY')).toBe(false); expect(text.includes('invented private API detail')).toBe(false);
}

describe('ACC02 · provenance publique terminée avant la remise privée', () => {
  it('[R13] reçoit le vrai OAEP ACC01 seulement après les deux lectures de provenance et ne publie aucun secret', async () => {
    const r = await receiver(), f = fixture(), printed: unknown[] = [];
    const spies = [vi.spyOn(console, 'log').mockImplementation((...x) => { printed.push(x); }), vi.spyOn(console, 'error').mockImplementation((...x) => { printed.push(x); })];
    try { expect(await r.receiveEncryptedInvitation(intent, f.deps, validContext)).toBe(true); } finally { spies.forEach(x => x.mockRestore()); }
    const channelAt = f.events.indexOf('channel');
    expect(channelAt > 0).toBe(true); expect(f.events.slice(channelAt).some(x => x.startsWith('rest:'))).toBe(false);
    expect(f.deps.read.mock.calls.filter(x => x[0] === `${repo}/actions/runs/${intent.runId}`).length).toBe(2);
    expect(f.sent.map(x => x.type)).toEqual(['open', 'display']);
    expect(f.sent[0]).toMatchObject({ operation: 'receive', fingerprint, session, ...validContext });
    expect(f.sent[1]?.url === link).toBe(true); expect(f.port.close).toHaveBeenCalledOnce();
    assertNoSecret([...f.outputs, ...printed]);
  });
  const changes: [string, (f: ReturnType<typeof fixture>) => void][] = [
    ['dépôt', f => { (f.responses[repo] as { id: number }).id++; }],
    ['workflow', f => { (f.responses[`${repo}/actions/workflows/${intent.workflowId}`] as { path: string }).path = '.github/workflows/other.yml'; }],
    ['blob approuvé', f => { (f.responses[`${repo}/contents/${intent.workflowPath}?ref=${intent.headSha}`] as { sha: string }).sha = 'e'.repeat(40); }],
    ['commit', f => { (f.responses[`${repo}/git/commits/${intent.headSha}`] as { sha: string }).sha = 'e'.repeat(40); }],
    ['événement', f => { f.run.event = 'pull_request'; }], ['branche', f => { f.run.head_branch = 'other'; }],
    ['acteur', f => { f.run.triggering_actor.id++; }], ['fork', f => { f.run.head_repository.id++; }],
    ['tentative courante', f => { f.run.run_attempt++; }], ['ancien succès', f => { f.run.conclusion = 'failure'; }],
    ['tentative exacte', f => { (f.responses[`${repo}/actions/runs/${intent.runId}/attempts/${intent.attempt}`] as { run_attempt: number }).run_attempt++; }],
    ['nom artefact', f => { f.artifact.name += '-old'; }], ['artefact échu', f => { f.artifact.expired = true; }],
    ['run artefact', f => { f.artifact.workflow_run.id++; }], ['digest absent', f => { f.artifact.digest = ''; }],
    ['digest différent', f => { f.artifact.digest = 'sha256:' + '0'.repeat(64); }], ['taille', f => { f.artifact.size_in_bytes = 65537; }],
  ];
  it.each(changes)('[R13] %s ferme avant coffre et masque les erreurs', async (_name, change) => {
    const r = await receiver(), f = fixture(); change(f);
    expect(await r.receiveEncryptedInvitation(intent, f.deps, validContext)).toBe(false);
    expect(f.deps.channel).not.toHaveBeenCalled(); assertNoSecret(f.outputs);
  });
  it('[R13] la dérive au retour du téléchargement ne sollicite jamais le coffre', async () => {
    const r = await receiver(), f = fixture(); const original = f.deps.read.getMockImplementation()!;
    f.deps.read.mockImplementation(async (path, format) => { const result = await original(path, format); if (format === 'zip') f.run.run_attempt++; return result; });
    expect(await r.receiveEncryptedInvitation(intent, f.deps, validContext)).toBe(false); expect(f.deps.channel).not.toHaveBeenCalled();
  });
  it.each(['manualControlReturned', 'privateContextEstablished', 'deliveryProven'] as const)('[R13] contexte %s absent ferme avant toute API ou coffre', async field => {
    const r = await receiver(), f = fixture();
    expect(await r.receiveEncryptedInvitation(intent, f.deps, { ...validContext, [field]: false })).toBe(false);
    expect(f.deps.read).not.toHaveBeenCalled(); expect(f.deps.channel).not.toHaveBeenCalled();
  });
  it.each([
    ['clé privée', { recipientSpki: privateDer.toString('base64') }], ['empreinte', { recipientKeySha256: '0'.repeat(64) }],
    ['origine', { origin: 'https://other.example.test' }], ['dépôt', { repository: 'other/invented' }],
    ['run absent', { runId: 0 }], ['tentative ambiguë', { attempt: 1.5 }], ['champ inconnu', { extra: true }],
  ])('[R13] reçu %s non épinglé ferme avant toute API', async (_name, change) => {
    const r = await receiver(), f = fixture();
    expect(await r.receiveEncryptedInvitation({ ...intent, ...change as object }, f.deps, validContext)).toBe(false);
    expect(f.deps.read).not.toHaveBeenCalled(); expect(f.deps.channel).not.toHaveBeenCalled();
  });
});

describe('ACC02 · ZIP standard et enveloppe canonique avant toute clé', () => {
  it('[R13] le vrai lecteur Python retourne uniquement le membre public en mémoire', async () => {
    const r = await receiver(), f = fixture();
    const body = await r.extractInvitationZip(f.bytes);
    expect(body.equals(Buffer.from(serializeEncryptedInvitation(f.envelope)))).toBe(true);
  });
  it.each(['traversal', 'absolute', 'directory', 'symlink', 'special', 'duplicate', 'extra'])('[R13] archive %s refusée par le vrai lecteur standard', async kind => {
    const r = await receiver();
    await expect(r.extractInvitationZip(zip('{}', kind))).rejects.toThrow('access_reception_refused');
  });
  it('[R13] archives et membre hors borne ou tronqués ferment sans sortie brute', async () => {
    const r = await receiver(), f = fixture();
    for (const data of [Buffer.alloc(65537), zip('A'.repeat(4097)), f.bytes.subarray(0, 20)]) {
      await expect(r.extractInvitationZip(data)).rejects.toThrow('access_reception_refused');
    }
  });
  it('[R13] CRC du vrai ZIP et UTF8 invalide ferment avant le coffre', async () => {
    const r = await receiver(), f = fixture(), payload = serializeEncryptedInvitation(f.envelope), bytes = zip(payload, 'stored');
    const position = bytes.indexOf(Buffer.from(payload)); expect(position >= 0).toBe(true); bytes[position + 20] = bytes[position + 20]! ^ 1;
    await expect(r.extractInvitationZip(bytes)).rejects.toThrow('access_reception_refused');
    f.responses[`${repo}/actions/artifacts/${intent.artifactId}/zip`] = bytes;
    f.artifact.size_in_bytes = bytes.length; f.artifact.digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
    expect(await r.receiveEncryptedInvitation(intent, f.deps, validContext)).toBe(false); expect(f.deps.channel).not.toHaveBeenCalled();
    const invalid = fixture(Buffer.from([0xff]));
    expect(await r.receiveEncryptedInvitation(intent, invalid.deps, validContext)).toBe(false); expect(invalid.deps.channel).not.toHaveBeenCalled();
  });
  const invalidBodies = [
    ['doublon', (f: ReturnType<typeof fixture>) => serializeEncryptedInvitation(f.envelope).replace('{', '{"version":1,')],
    ['champ inconnu', (f: ReturnType<typeof fixture>) => JSON.stringify({ ...f.envelope, extra: true }) + '\n'],
    ['espace', (f: ReturnType<typeof fixture>) => ' ' + serializeEncryptedInvitation(f.envelope)],
    ['sans newline', (f: ReturnType<typeof fixture>) => serializeEncryptedInvitation(f.envelope).trim()],
    ['autre destinataire', (f: ReturnType<typeof fixture>) => serializeEncryptedInvitation({ ...f.envelope, recipientKeySha256: '0'.repeat(64) })],
    ['ciphertext court', (f: ReturnType<typeof fixture>) => serializeEncryptedInvitation({ ...f.envelope, ciphertextHex: f.envelope.ciphertextHex.slice(2) })],
    ['date passée', (f: ReturnType<typeof fixture>) => serializeEncryptedInvitation({ ...f.envelope, createdAt: '2026-11-30T18:00:00.000Z', expiresAt: '2026-12-01T18:00:00.000Z' })],
    ['date future', (f: ReturnType<typeof fixture>) => serializeEncryptedInvitation({ ...f.envelope, createdAt: '2026-12-03T18:00:00.000Z', expiresAt: '2026-12-04T18:00:00.000Z' })],
  ] as const;
  it.each(invalidBodies)('[R13] enveloppe %s ne lit pas le coffre', async (_name, make) => {
    const r = await receiver(), first = fixture(); let body: string;
    // Une longueur incorrecte peut encore être dans la borne de format publique ACC01.
    try { body = make(first); } catch { body = JSON.stringify({ ...first.envelope, ciphertextHex: first.envelope.ciphertextHex.slice(2) }) + '\n'; }
    const f = fixture(body);
    expect(await r.receiveEncryptedInvitation(intent, f.deps, validContext)).toBe(false); expect(f.deps.channel).not.toHaveBeenCalled();
  });
});

describe('ACC02 · privé éphémère, erreurs et générations', () => {
  it.each(['key', 'label', 'url', 'session', 'protocol'])('[R13] mauvais %s ne dessine aucun code et ne dévoile rien', async kind => {
    const r = await receiver(); let f = fixture();
    if (kind === 'key') f.messages[0] = { version: 1, type: 'key', session, pkcs8: other.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64') };
    if (kind === 'session') f.messages[0] = { version: 1, type: 'key', session: '0'.repeat(32), pkcs8: privateDer.toString('base64') };
    if (kind === 'protocol') f.messages[0] = { version: 1, type: 'key', session, pkcs8: privateDer.toString('base64'), extra: true };
    if (kind === 'label' || kind === 'url') {
      const envelope = { ...f.envelope };
      const clear = kind === 'url' ? 'https://other.example.test/app/#invitation=' + 'A'.repeat(43) : link;
      envelope.ciphertextHex = publicEncrypt({ key: keys.publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256', oaepLabel: kind === 'label' ? Buffer.alloc(0) : invitationOaepLabel(envelope) }, Buffer.from(clear)).toString('hex');
      f = fixture(serializeEncryptedInvitation(envelope));
    }
    expect(await r.receiveEncryptedInvitation(intent, f.deps, validContext)).toBe(false);
    expect(f.sent.some(x => x.type === 'display')).toBe(false); expect(f.port.close).toHaveBeenCalledOnce(); assertNoSecret(f.outputs);
  });
  it('[R13] annulation pendant le retour du coffre invalide le résultat avant dessin', async () => {
    const r = await receiver(), f = fixture(), controller = new AbortController(); const read = f.port.read.getMockImplementation()!;
    f.port.read.mockImplementation(async () => { const result = await read(); controller.abort(); return result; });
    expect(await r.receiveEncryptedInvitation(intent, f.deps, { ...validContext, signal: controller.signal })).toBe(false);
    expect(f.sent.some(x => x.type === 'display')).toBe(false); expect(f.port.close).toHaveBeenCalledOnce();
  });
  it('[R13] une expiration durant le coffre ne dessine rien', async () => {
    const r = await receiver(), f = fixture(); const read = f.port.read.getMockImplementation()!;
    f.port.read.mockImplementation(async () => { const result = await read(); f.setDate(new Date('2026-12-03T18:00:00.000Z')); return result; });
    expect(await r.receiveEncryptedInvitation(intent, f.deps, validContext)).toBe(false); expect(f.sent.some(x => x.type === 'display')).toBe(false);
  });
  it('[R13] une panne privée ne relance jamais une API et ferme sans valeur', async () => {
    const r = await receiver(), f = fixture(); f.port.read.mockRejectedValue(new Error('invented private API detail ' + link));
    expect(await r.receiveEncryptedInvitation(intent, f.deps, validContext)).toBe(false);
    const i = f.events.indexOf('channel'); expect(f.events.slice(i).some(x => x.startsWith('rest:'))).toBe(false);
    expect(f.port.close).toHaveBeenCalledOnce(); assertNoSecret(f.outputs);
  });
  it('[R13] un échec de fermeture ne peut annoncer une remise terminée', async () => {
    const r = await receiver(), f = fixture(); f.port.close.mockRejectedValue(new Error('invented private API detail ' + link));
    expect(await r.receiveEncryptedInvitation(intent, f.deps, validContext)).toBe(false); assertNoSecret(f.outputs);
  });
  it('[R13] annulation attend la vraie fermeture, même si celle-ci a déjà commencé', async () => {
    const r = await receiver(), f = fixture(), controller = new AbortController(); let finish: (() => void) | undefined, complete = false;
    f.port.close.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    const read = f.port.read.getMockImplementation()!;
    f.port.read.mockImplementation(async () => { const result = await read(); controller.abort(); return result; });
    const done = r.receiveEncryptedInvitation(intent, f.deps, { ...validContext, signal: controller.signal }).then(value => { complete = true; return value; });
    await vi.waitFor(() => expect(f.port.close).toHaveBeenCalledOnce());
    const completedBeforeClose = complete; finish?.(); const result = await done;
    expect(completedBeforeClose).toBe(false); expect(result).toBe(false);
  });
});

describe('ACC02 · initialisation distincte déjà autorisée, sans remplacement', () => {
  function initial(messages: unknown[]) {
    const sent: Record<string, unknown>[] = [], outputs: string[] = [];
    const port = { send: vi.fn(async (x: Record<string, unknown>) => { sent.push(x); }), read: vi.fn(async () => messages.shift()), close: vi.fn(async () => {}) };
    const generate = vi.fn(() => ({ pkcs8: Buffer.from(privateDer), spki, fingerprint }));
    return { port, sent, outputs, generate, deps: { channel: vi.fn(async () => port), session: () => session, generate, log: (s: string) => outputs.push(s) } };
  }
  it('[R13] ne génère et n’écrit qu’après la preuve d’absence, puis remet seulement le SPKI public', async () => {
    const r = await receiver(), f = initial([{ version: 1, type: 'absent', session }, { version: 1, type: 'stored', session }]);
    const result = await r.initializeEncryptedRecipient(f.deps, validContext);
    expect(result?.spki === spki).toBe(true); expect(result?.recipientKeySha256 === fingerprint).toBe(true);
    expect(f.sent.map(x => x.type)).toEqual(['open', 'store']); expect(f.generate).toHaveBeenCalledOnce();
    expect(f.sent[0]).toMatchObject({ operation: 'initialize', ...validContext }); expect(f.port.close).toHaveBeenCalledOnce(); assertNoSecret(f.outputs);
  });
  it('[R13] item existant ou réponse étrangère : aucune génération ni écriture, aucun remplacement', async () => {
    const r = await receiver();
    for (const message of [{ version: 1, type: 'error', session, code: 'exists' }, { version: 1, type: 'absent', session: '0'.repeat(32) }]) {
      const f = initial([message]); expect((await r.initializeEncryptedRecipient(f.deps, validContext)) === null).toBe(true);
      expect(f.generate).not.toHaveBeenCalled(); expect(f.sent.some(x => x.type === 'store')).toBe(false); expect(f.port.close).toHaveBeenCalledOnce();
    }
  });
  it('[R13] course à l’ajout ou refus du coffre : pas de public ni de secours secret', async () => {
    const r = await receiver(), f = initial([{ version: 1, type: 'absent', session }, { version: 1, type: 'error', session, code: 'exists' }]);
    expect((await r.initializeEncryptedRecipient(f.deps, validContext)) === null).toBe(true); expect(f.generate).toHaveBeenCalledOnce();
    expect(f.port.close).toHaveBeenCalledOnce(); assertNoSecret(f.outputs);
  });
  it('[R13] conditions opérationnelles non établies : aucune lecture du coffre ni clé', async () => {
    const r = await receiver(), f = initial([]);
    expect((await r.initializeEncryptedRecipient(f.deps, { ...validContext, manualControlReturned: false })) === null).toBe(true);
    expect(f.deps.channel).not.toHaveBeenCalled(); expect(f.generate).not.toHaveBeenCalled();
  });
  it('[R13] une clé générée non canonique ne peut laisser un item inutilisable', async () => {
    const r = await receiver(), f = initial([{ version: 1, type: 'absent', session }, { version: 1, type: 'stored', session }]);
    f.generate.mockImplementation(() => ({ pkcs8: Buffer.concat([privateDer, Buffer.from([0])]), spki, fingerprint }));
    expect((await r.initializeEncryptedRecipient(f.deps, validContext)) === null).toBe(true);
    expect(f.sent.some(x => x.type === 'store')).toBe(false); assertNoSecret(f.outputs);
  });
});

describe('ACC02 · transport privé borné et commandes sans shell', () => {
  it('[R13] une malformation après deux réponses en attente invalide tout le canal', async () => {
    const r = await receiver(), folder = mkdtempSync(join(tmpdir(), 'aimmo-channel-proof-'));
    const binary = join(folder, 'invented-host.mjs'), marker = join(folder, 'ready');
    const source = '#!' + process.execPath + '\n' + `import {writeSync,writeFileSync} from 'node:fs';
const frame=value=>{const b=Buffer.from(JSON.stringify(value));const h=Buffer.alloc(4);h.writeUInt32BE(b.length);return Buffer.concat([h,b]);};
writeSync(3,Buffer.concat([frame({version:1,type:'shown',session:${JSON.stringify(session)}}),frame({version:1,type:'closed',session:${JSON.stringify(session)}}),Buffer.from([0,0,64,1])]));
writeFileSync(${JSON.stringify(marker)},'ready');setTimeout(()=>process.exit(0),100);`;
    writeFileSync(binary, source, { mode: 0o700 });
    const port = r.createNativeChannel(binary, { mode: '--proof-fd', timeoutMs: 1000 });
    let acceptedBoth = false;
    try {
      await vi.waitFor(() => expect(existsSync(marker)).toBe(true)); await new Promise<void>(resolve => setImmediate(resolve));
      try { await port.read(); await port.read(); acceptedBoth = true; } catch { /* Fixed refusal is expected. */ }
    } finally { await port.close(); rmSync(folder, { recursive: true, force: true }); }
    expect(acceptedBoth).toBe(false);
  });
  it('[R13] exécutables gh et natif doivent être locaux, réguliers et épinglés avant usage', async () => {
    const r = await receiver(), folder = mkdtempSync(join(tmpdir(), 'aimmo-executable-proof-'));
    try {
      const path = join(folder, 'tool'), alias = join(folder, 'alias'); writeFileSync(path, 'invented executable', { mode: 0o700 });
      const digest = createHash('sha256').update(readFileSync(path)).digest('hex'); symlinkSync(path, alias);
      expect(r.checkedExecutable(path, digest)).toBe(path);
      expect(() => r.checkedExecutable(path, '0'.repeat(64))).toThrow('access_reception_refused');
      expect(() => r.checkedExecutable(alias, digest)).toThrow('access_reception_refused');
      chmodSync(path, 0o600); expect(() => r.checkedExecutable(path, digest)).toThrow('access_reception_refused');
    } finally { rmSync(folder, { recursive: true, force: true }); }
  });
  it('[R13] les frames sont typées, exactes et bornées avant leur émission', async () => {
    const r = await receiver();
    const frame = { version: 1, type: 'display', session, url: link };
    expect(r.decodePrivateFrame(r.encodePrivateFrame(frame)).type === 'display').toBe(true);
    for (const value of [{ ...frame, extra: true }, { ...frame, version: 2 }, { ...frame, session: 'bad' }, { ...frame, type: 'arbitrary' }, { ...frame, url: 'https://other.example.test/' }]) {
      expect(() => r.encodePrivateFrame(value)).toThrow('access_reception_refused');
    }
    for (const bytes of [Buffer.from([0, 0, 0, 0]), Buffer.from([0, 0, 64, 1]), Buffer.alloc(3)]) {
      expect(() => r.decodePrivateFrame(bytes)).toThrow('access_reception_refused');
    }
  });
  it('[R13] lecteur gh REST construit seulement des GET bornés, sans shell ni sortie brute', async () => {
    const r = await receiver(), calls: unknown[] = [];
    const run = vi.fn(async (command: string, args: string[], options: { maxBytes: number; timeoutMs: number }) => { calls.push({ command, args, options }); return Buffer.from('{"ok":true}'); });
    const read = r.createGhReader('/invented/gh', run);
    await read(`${repo}/actions/runs/111`, 'json');
    expect(calls.length).toBe(1); expect(run.mock.calls[0]?.[1]).toEqual(['api', '--method', 'GET', `${repo}/actions/runs/111`]);
    expect(run.mock.calls[0]?.[2].maxBytes).toBeLessThanOrEqual(262144); expect(run.mock.calls[0]?.[2].timeoutMs).toBeLessThanOrEqual(30000);
    await expect(read('https://other.example.test/', 'json')).rejects.toThrow('access_reception_refused');
    expect(calls.length).toBe(1);
  });
  it('[R13] le vrai transport borne stdout, stderr et durée, et ferme avec un texte fixe', async () => {
    const r = await receiver();
    for (const script of ["process.stdout.write('X'.repeat(5000))", "process.stderr.write('X'.repeat(5000));process.exit(1)", 'setInterval(()=>{},1000)']) {
      await expect(r.runBounded(process.execPath, ['-e', script], { maxBytes: 1024, timeoutMs: script.startsWith('setInterval') ? 30 : 3000 })).rejects.toThrow('access_reception_refused');
    }
    const read = r.createGhReader('/invented/gh', async () => { throw new Error('invented private API detail'); });
    await expect(read(`${repo}/actions/runs/111`, 'json')).rejects.toThrow('access_reception_refused');
  });
  it('[R13] CLI sans contexte ferme avant gh, coffre ou interface, avec texte fixe', () => {
    const path = fileURLToPath(new URL('../outils/ouvrir-acces-chiffre.ts', import.meta.url));
    const result = spawnSync(process.execPath, ['--experimental-strip-types', path, '--recevoir'], { encoding: 'utf8', env: { PATH: '/nonexistent' }, timeout: 5000 });
    expect(result.status).toBe(1); expect(result.stdout.trim()).toBe(''); expect(result.stderr.trim()).toBe('Accès indisponible.');
    assertNoSecret([result.stdout, result.stderr]);
  });
  it('[R13] les scripts globaux et l’émetteur ACC01 restent hors du raccord privé', () => {
    const source = readFileSync(new URL('../outils/acces-chiffre.ts', import.meta.url), 'utf8');
    expect(source.includes('oaepLabel: invitationOaepLabel(metadata)')).toBe(true);
    expect(source.includes('privateDecrypt')).toBe(false);
  });
});
