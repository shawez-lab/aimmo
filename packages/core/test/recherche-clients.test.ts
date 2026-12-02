import { afterEach, describe, expect, it } from 'vitest';
import { Acces, SqlJournalStore, type JournalStore, type SqlDatabase, type Viewer } from '../src/index.ts';
import { identifierHash, contactKeyHash } from '../src/fiche/empreinte.ts';
import { clientSearchWorld } from './clients-search-world.ts';
import { describeWithSqlite } from './sqlite.ts';
const worlds: Awaited<ReturnType<typeof clientSearchWorld>>[] = [];
const world = async () => { const w = await clientSearchWorld(); worlds.push(w); return w; };
afterEach(() => { for (const w of worlds.splice(0)) w.raw.close(); });
const summaries = (r: any) => { expect(r.ok).toBe(true); return r.value.items; };

describeWithSqlite('DS003a · recherche privée bornée de clients', () => {
  it('[R16, R13] téléphone complet normalisé : ses seuls clients, synthèse fermée sans numéro', async () => {
    const w = await world(), r = await w.acces.searchPersons(w.viewer, { phone: '06 00 00 00 01' });
    expect(summaries(r)).toEqual([{ id: w.mine, firstName: 'CamilleRechercheInventee', lastName: 'ExempleInventé', lastContactAt: null }]);
    expect((r as any).value.more).toBe(false);
    const lines = await w.journal.all(); expect(lines.at(-1)?.type).toBe('fiches.recherche');
    for (const e of lines) { expect(Object.keys(e.data).sort()).toEqual(['count', 'persons', 'role', 'rule']); expect(e.data).toMatchObject({ rule: 'R16', role: 'agent' }); }
    expect(JSON.stringify(lines)).not.toContain('+33600000001'); expect(JSON.stringify(lines)).not.toContain('06 00 00 00 01'); expect(JSON.stringify(lines)).not.toContain('CamilleRechercheInventee');
  });
  it('[R16] WhatsApp et fiches réunies donnent une seule fiche gardée ; annulation retire le numéro du groupe', async () => {
    const w = await world(), member = (await w.person(w.n, null, 'AliasInvente')).id;
    await w.unique.addIdentifier({ networkId: w.n, personId: member, kind: 'whatsapp', value: '+33600000002' });
    const merge = await w.unique.merge({ survivorId: w.mine, mergedId: member, reason: 'Doublon inventé' });
    expect(summaries(await w.acces.searchPersons(w.viewer, { phone: '0033 6 00 00 00 02' })).map((p: any) => p.id)).toEqual([w.mine]);
    await w.unique.undoMerge(merge.id, { journal: w.journal, actor: 'direction:recherche-inventee' });
    expect(summaries(await w.acces.searchPersons(w.viewer, { phone: '+33600000002' }))).toEqual([]);
  });
  it('[R16] une chaîne de fiches réunies garde le dernier échange de tous ses membres autorisés', async () => {
    const w = await world(), alias = (await w.person(w.n, null, 'AliasEnChaineInvente')).id, last = (await w.person(w.n, null, 'DernierAliasInvente')).id;
    await w.unique.addIdentifier({ networkId: w.n, personId: last, kind: 'whatsapp', value: '+33600000002' });
    const project = (await w.project(last, 'buy', 'closed')).id;
    await w.fiches.linkProjectProperty({ networkId: w.n, agentId: w.a, projectId: project, propertyId: w.property, role: 'interested' });
    await w.db.run('UPDATE persons SET last_contact_at = ? WHERE id = ?', ['2026-11-02T09:00:00.000Z', last]);
    await w.unique.merge({ survivorId: alias, mergedId: last, reason: 'Premier doublon inventé' });
    await w.unique.merge({ survivorId: w.mine, mergedId: alias, reason: 'Deuxième doublon inventé' });
    const r = await w.acces.searchPersons(w.viewer, { phone: '+33600000002', propertyId: w.property, projectKind: 'buy', stage: 'closed' });
    expect(summaries(r)).toEqual([{ id: w.mine, firstName: 'CamilleRechercheInventee', lastName: 'ExempleInventé', lastContactAt: '2026-11-02T09:00:00.000Z' }]);
  });
  it('[R16] une fusion avec un autre agent reste fermée avant la limite ; la direction garde sa portée réseau', async () => {
    const w = await world(); await w.db.run('UPDATE persons SET agent_id = NULL WHERE id = ?', [w.theirs]);
    await w.unique.merge({ survivorId: w.mine, mergedId: w.theirs, reason: 'Fusion inventée sous relecture' });
    await w.db.run('UPDATE persons SET agent_id = ? WHERE id = ?', [w.b, w.theirs]);
    expect(summaries(await w.acces.searchPersons(w.viewer, { phone: '+33600000001' }))).toEqual([]);
    for (const role of ['direction', 'compliance'] as const) expect(summaries(await w.acces.searchPersons({ ...w.viewer, role }, { phone: '+33600000001' })).map((p: any) => p.id)).toEqual([w.mine]);
  });
  it('[R16] le bien commun ne révèle pas le client de son autre agent', async () => {
    const w = await world(); expect(summaries(await w.acces.searchPersons(w.viewer, { propertyId: w.property })).map((p: any) => p.id)).toEqual([w.mine]);
    expect(summaries(await w.acces.searchPersons({ ...w.viewer, userId: w.b }, { propertyId: w.property })).map((p: any) => p.id)).toEqual([w.theirs]);
    expect(summaries(await w.acces.searchPersons(w.viewer, { propertyId: 'bien_inconnu' }))).toEqual([]);
  });
  it('[R16] bien, type et étape concernent un même projet', async () => {
    const w = await world(); await w.project(w.mine, 'buy', 'closed');
    expect(summaries(await w.acces.searchPersons(w.viewer, { projectKind: 'sell', stage: 'closed' }))).toEqual([]);
    expect(summaries(await w.acces.searchPersons(w.viewer, { propertyId: w.property, projectKind: 'buy' }))).toEqual([]);
    expect(summaries(await w.acces.searchPersons(w.viewer, { propertyId: w.property, projectKind: 'sell', stage: 'new' })).map((p: any) => p.id)).toEqual([w.mine]);
  });
  it('[R17, R16] une empreinte d’effacement dans un membre, identifiant ou clé de contact, exclut avant la limite', async () => {
    const w = await world(), member = (await w.person(w.n, null, 'AliasEffaceInvente')).id;
    await w.unique.merge({ survivorId: w.mine, mergedId: member, reason: 'Doublon inventé' });
    await w.db.run('INSERT INTO contact_keys (network_id, person_id, key, created_at) VALUES (?, ?, ?, ?)', [w.n, member, await contactKeyHash(w.n, 'inventé'), w.now().toISOString()]);
    expect(summaries(await w.acces.searchPersons(w.viewer, { phone: '+33600000001' }))).toEqual([]);
  });
  it('[R17] le préfixe d’empreinte dans un vrai identifiant non effacé ne suffit pas à le masquer', async () => {
    const w = await world(); await w.unique.addIdentifier({ networkId: w.n, personId: w.mine, kind: 'email', value: '#sha256:x@example.test' });
    expect(summaries(await w.acces.searchPersons(w.viewer, { projectKind: 'sell' })).map((p: any) => p.id)).toEqual([w.mine]);
  });
  it('[R16] 50 synthèses et more seulement pour la 51e autorisée ; les effacés ne consomment pas la fenêtre', async () => {
    const w = await world();
    for (let i = 0; i < 49; i++) await w.project((await w.person(w.n, w.a, 'ClientInvente' + i)).id);
    const exact = await w.acces.searchPersons(w.viewer, { projectKind: 'sell' }); expect(summaries(exact)).toHaveLength(50); expect((exact as any).value.more).toBe(false);
    await w.project((await w.person(w.n, w.a, 'ClientSuivantInvente')).id);
    for (let i = 0; i < 2; i++) {
      const id = (await w.person(w.n, w.a, 'ClientEffaceInvente' + i)).id; await w.project(id);
      await w.db.run('UPDATE persons SET last_contact_at = ? WHERE id = ?', ['2026-11-02T09:00:00.000Z', id]);
      await w.db.run('INSERT INTO person_identifiers (id, network_id, person_id, kind, value, created_at) VALUES (?, ?, ?, ?, ?, ?)', [crypto.randomUUID(), w.n, id, 'phone', await identifierHash(w.n, 'phone', '+33600000003'), w.now().toISOString()]);
    }
    const r = await w.acces.searchPersons(w.viewer, { projectKind: 'sell' }); expect(summaries(r)).toHaveLength(50); expect((r as any).value.more).toBe(true);
    expect(summaries(r).map((p: any) => p.id)).toEqual([...summaries(r)].sort((a: any, b: any) => a.id.localeCompare(b.id)).map((p: any) => p.id));
  });
  it.each(['partner', 'assistant', 'accountant'] as const)('[R16] %s ne lit aucune synthèse', async (role) => {
    const w = await world(); expect(await w.acces.searchPersons({ ...w.viewer, role }, { phone: '+33600000001' })).toMatchObject({ ok: false, rule: 'R16', code: 'role' });
  });
  it('[R16] les clients des autres agents ne prennent aucune place dans la fenêtre', async () => {
    const w = await world();
    for (let i = 0; i < 52; i++) { const id = (await w.person(w.n, w.b, 'ClientAutreAgentInvente' + i)).id; await w.project(id, 'sell', 'new', w.b); await w.db.run('UPDATE persons SET last_contact_at = ? WHERE id = ?', ['2026-11-02T09:00:00.000Z', id]); }
    const r = await w.acces.searchPersons(w.viewer, { projectKind: 'sell' }); expect(summaries(r).map((p: any) => p.id)).toEqual([w.mine]); expect((r as any).value.more).toBe(false);
  });
  it('[R16] un bien retiré du fichier commun et un alias externe retiré n’ouvrent pas la recherche', async () => {
    const w = await world(); await w.db.run("INSERT INTO property_links (id, network_id, property_id, kind, value, created_at, retired_at) VALUES (?, ?, ?, 'portal', ?, ?, ?)", [crypto.randomUUID(), w.n, w.property, 'alias_retire_invente', w.now().toISOString(), w.now().toISOString()]);
    expect(summaries(await w.acces.searchPersons(w.viewer, { propertyId: 'alias_retire_invente' }))).toEqual([]);
    await w.db.run("UPDATE properties SET agent_id = ?, status = 'withdrawn' WHERE id = ?", [w.b, w.property]);
    expect(summaries(await w.acces.searchPersons(w.viewer, { propertyId: w.property }))).toEqual([]);
  });
  it('[R82, R16] un dossier d’agent incomplet ferme aussi la nouvelle porte', async () => {
    const w = await world();
    await w.db.run("INSERT INTO agent_file_pieces (id, network_id, agent_id, kind, version, ref, issued_on, is_draft, recorded_by, recorded_at) VALUES (?, ?, ?, 'assurance_rcp', 1, ?, '2026-11-01', 1, ?, ?)", [crypto.randomUUID(), w.n, w.a, 'piece-inventee-recherche', w.a, w.now().toISOString()]);
    expect(await w.acces.searchPersons(w.viewer, { projectKind: 'sell' })).toMatchObject({ ok: false, code: 'agent_file_incomplete' });
  });
  it('[R16] les objets particuliers et champs inconnus sont refusés sans requête de synthèse', async () => {
    const w = await world();
    for (const raw of [new Date(), Object.assign(Object.create(null), { phone: '+33600000001' }), Object.assign(Object.create({ inherited: true }), { stage: 'new' }), [], {}, { stage: 'new', constructor: 'terme-invente' }]) expect(await w.acces.searchPersons(w.viewer, raw)).toEqual({ ok: false, rule: null, code: 'invalid_search' });
    expect((await w.journal.all()).some((e) => e.type === 'fiches.recherche')).toBe(false);
  });
  it('[R16] un départ pendant l’audit est relu avant réponse', async () => {
    const w = await world(), journal = new SqlJournalStore(w.db), append = journal.append.bind(journal);
    journal.append = async (entry) => { await append(entry); if (entry.type === 'fiches.recherche') await w.db.run("UPDATE agents SET status = 'left' WHERE id = ?", [w.a]); };
    const acces = new Acces(w.db, w.fiches, w.unique, journal, { now: w.now });
    expect(await acces.searchPersons(w.viewer, { phone: '+33600000001' })).toMatchObject({ ok: false, code: 'agent_inactive' });
  });
  it.each(['  Étape 2 - vérifiée  ', ''])('[R16] recherche littéralement une étape permise par le stockage, même vide : %j', async (stage) => {
    const w = await world(), project = await w.project(w.mine, 'sell', stage); await w.person(w.n, w.a, 'ClientSansProjetInvente');
    expect((await w.db.first<{ stage: string }>('SELECT stage FROM projects WHERE id = ?', [project.id]))!.stage).toBe(stage);
    expect(summaries(await w.acces.searchPersons(w.viewer, { stage })).map((p: any) => p.id)).toEqual([w.mine]);
  });
  it('[R16] le parseur core accepte 2 Kio de JSON sémantique, puis refuse un octet supplémentaire', async () => {
    const w = await world(), overhead = new TextEncoder().encode(JSON.stringify({ stage: '' })).byteLength, stage = 'é'.repeat((2048 - overhead) / 2);
    expect(new TextEncoder().encode(JSON.stringify({ stage })).byteLength).toBe(2048);
    await w.project(w.mine, 'sell', stage);
    expect(summaries(await w.acces.searchPersons(w.viewer, { stage })).map((p: any) => p.id)).toEqual([w.mine]);
    expect(await w.acces.searchPersons(w.viewer, { stage: stage + 'a' })).toEqual({ ok: false, rule: null, code: 'invalid_search' });
  });
  it.each([52, 50])('[R16] une fenêtre de %s clients qui change pendant l’audit est refusée sans indicateur inexact', async (count) => {
    const w = await world(); for (let i = 1; i < count; i++) await w.project((await w.person(w.n, w.a, 'FenetreInvente' + i)).id);
    let selected: string[] = [], queries = 0, changed = false;
    const proxy: SqlDatabase = { ...w.db, all: async <T>(sql: string, args?: readonly any[]) => { const rows = await w.db.all<T>(sql, args); if (sql.includes('WITH RECURSIVE')) { queries++; if (queries === 1) selected = (rows as { id: string }[]).map((r) => r.id); } return rows; } };
    const journal = new SqlJournalStore(w.db), append = journal.append.bind(journal);
    journal.append = async (entry) => { await append(entry); if (entry.type === 'fiches.recherche' && !changed) { changed = true; if (count === 52) await w.db.run('UPDATE persons SET agent_id = ? WHERE id = ?', [w.b, selected[0]!]); else await w.project((await w.person(w.n, w.a, 'NouveauPendantAuditInvente')).id); } };
    const acces = new Acces(proxy, w.fiches, w.unique, journal, { now: w.now });
    expect(await acces.searchPersons(w.viewer, { projectKind: 'sell' })).toEqual({ ok: false, rule: null, code: 'search_changed' });
    expect(queries).toBe(2); expect((await journal.all()).filter((e) => e.type === 'fiches.recherche')).toHaveLength(1);
  });
  it('[R16] le départ ou le réseau mensonger est relu à chaque recherche', async () => {
    const w = await world(); await w.db.run("UPDATE agents SET status = 'left' WHERE id = ?", [w.a]);
    expect(await w.acces.searchPersons(w.viewer, { projectKind: 'sell' })).toMatchObject({ ok: false, code: 'agent_inactive' });
    expect(await w.acces.searchPersons({ ...w.viewer, userId: w.b, networkId: w.other }, { projectKind: 'buy' })).toMatchObject({ ok: false, code: 'agent_inactive' });
  });
  it('[R16] une réattribution entre sélection et réponse ferme la recherche', async () => {
    const w = await world(); let changed = false;
    const proxy: SqlDatabase = { ...w.db, all: async <T>(sql: string, args?: readonly any[]) => { const r = await w.db.all<T>(sql, args); if (!changed && sql.includes('WITH RECURSIVE')) { changed = true; await w.db.run('UPDATE persons SET agent_id = ? WHERE id = ?', [w.b, w.mine]); } return r; } };
    const acces = new Acces(proxy, w.fiches, w.unique, w.journal, { now: w.now });
    expect(await acces.searchPersons(w.viewer, { phone: '+33600000001' })).toEqual({ ok: false, rule: null, code: 'search_changed' }); expect(changed).toBe(true);
  });
  it('[R17, R16] un effacement pendant l’audit retire le résultat avant réponse', async () => {
    const w = await world(), journal = new SqlJournalStore(w.db), append = journal.append.bind(journal);
    journal.append = async (entry) => { await append(entry); if (entry.type === 'fiches.recherche') await w.db.run('INSERT INTO contact_keys (network_id, person_id, key, created_at) VALUES (?, ?, ?, ?)', [w.n, w.mine, await contactKeyHash(w.n, 'cle-inventee-effacee'), w.now().toISOString()]); };
    const acces = new Acces(w.db, w.fiches, w.unique, journal, { now: w.now });
    expect(await acces.searchPersons(w.viewer, { phone: '+33600000001' })).toEqual({ ok: false, rule: null, code: 'search_changed' });
  });
  it('[R16] une fusion annulée après sélection ne garde pas le téléphone ni le projet de l’ancien membre', async () => {
    const w = await world(), alias = (await w.person(w.n, null, 'MembreInvente')).id;
    await w.unique.addIdentifier({ networkId: w.n, personId: alias, kind: 'whatsapp', value: '+33600000002' });
    await w.project(alias, 'buy', 'closed'); const merge = await w.unique.merge({ survivorId: w.mine, mergedId: alias, reason: 'Doublon inventé' });
    let undone = false;
    const proxy: SqlDatabase = { ...w.db, all: async <T>(sql: string, args?: readonly any[]) => { const r = await w.db.all<T>(sql, args); if (!undone && sql.includes('WITH RECURSIVE')) { undone = true; await w.unique.undoMerge(merge.id, { journal: w.journal, actor: 'direction:recherche-inventee' }); } return r; } };
    const acces = new Acces(proxy, w.fiches, w.unique, w.journal, { now: w.now });
    expect(await acces.searchPersons(w.viewer, { phone: '+33600000002', projectKind: 'buy', stage: 'closed' })).toEqual({ ok: false, rule: null, code: 'search_changed' }); expect(undone).toBe(true);
  });
  it('[R16] à identifiants identiques, les noms et dates sont relus même si leur ordre change', async () => {
    const w = await world(), second = (await w.person(w.n, w.a, 'SecondClientInvente')).id; await w.project(second);
    let first = '', queries = 0;
    const proxy: SqlDatabase = { ...w.db, all: async <T>(sql: string, args?: readonly any[]) => { const rows = await w.db.all<T>(sql, args); if (sql.includes('WITH RECURSIVE')) { queries++; if (queries === 1) first = (rows as { id: string }[])[0]!.id; } return rows; } };
    const journal = new SqlJournalStore(w.db), append = journal.append.bind(journal), latest = '2026-11-02T09:00:00.000Z';
    journal.append = async (entry) => { await append(entry); if (entry.type === 'fiches.recherche') await w.db.run('UPDATE persons SET first_name = ?, last_contact_at = ? WHERE id = ?', ['NomReluInvente', latest, first === w.mine ? second : w.mine]); };
    const acces = new Acces(proxy, w.fiches, w.unique, journal, { now: w.now }), result = await acces.searchPersons(w.viewer, { projectKind: 'sell' });
    expect(summaries(result)[0]).toMatchObject({ id: first === w.mine ? second : w.mine, firstName: 'NomReluInvente', lastContactAt: latest });
    expect(summaries(result)).toHaveLength(2); expect(queries).toBe(2); expect((await journal.all()).filter((e) => e.type === 'fiches.recherche')).toHaveLength(1);
  });
  it('[R16, R13] le journal inaccessible ne laisse sortir aucune donnée', async () => {
    const w = await world(), blocked = new SqlJournalStore(w.db); blocked.append = async () => { throw new Error('Journal inventé indisponible'); };
    const acces = new Acces(w.db, w.fiches, w.unique, blocked, { now: w.now });
    await expect(acces.searchPersons(w.viewer, { phone: '+33600000001' })).rejects.toThrow('Journal inventé indisponible');
  });
});
