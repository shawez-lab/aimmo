import { expect, it } from 'vitest';
import type { PropertySheet } from '../src/annonces/index.ts';
import { InstallationsBien, expectedPieces, installationVerdict, type InstallationFacts } from '../src/dossiers/index.ts';
import { PROOF, setupDossier } from './dossiers-jeu.ts';
import { describeWithSqlite } from './sqlite.ts';

const sheet = (buildYear: number | null, heating: PropertySheet['characteristics']['heating'] = 'individuel_gaz'): PropertySheet => ({
  characteristics: { bedrooms: 3, floor: null, floorsTotal: 2, buildYear, heating, outdoor: [], landM2: 400, parkingSpaces: null, elevator: false },
  energy: null,
  coownership: { isCoownership: false },
  risks: null,
  media: [],
});

const diag = (facts: InstallationFacts, buildYear: number | null = 1965) =>
  expectedPieces('home', sheet(buildYear), 2027, undefined, facts)!.pieces.filter((p) => p.piece === 'electricite' || p.piece === 'gaz').map((p) => `${p.piece}:${p.reason}`);

it('[R60] AU084 · le constat : une maison de 1965 rénovée en 2018, sans gaz, ne demande plus ni électricité ni gaz', () => {
  // Avant AU084, l'âge du bâtiment seul décidait : les deux diagnostics étaient demandés.
  expect(diag({})).toEqual(['electricite:installation_plus_15_ans', 'gaz:chauffage_gaz']);
  const renovated: InstallationFacts = {
    electricite: { present: true, since: 2018, proof: 'certificat_conformite', version: 1 },
    gaz: { present: false, since: null, proof: 'declaration_vendeur', version: 1 },
  };
  expect(diag(renovated)).toEqual([]);
  expect(expectedPieces('home', sheet(1965), 2027, undefined, renovated)!.installations).toEqual([
    { installation: 'electricite', verdict: 'recente', since: 2018, proof: 'certificat_conformite' },
    { installation: 'gaz', verdict: 'absente', since: null, proof: 'declaration_vendeur' },
  ]);
});

it('[R60] AU084 · l’âge de chaque installation décide, prouvé par un certificat ou une facture, jamais par la parole seule', () => {
  // Une maison de 1965 au gaz posé en 2010 : 17 ans, le gaz est demandé, sur la déclaration ; l'électricité, faute de mieux, sur le bâtiment.
  expect(diag({ gaz: { present: true, since: 2010, proof: 'facture_travaux', version: 1 } })).toEqual(['electricite:installation_plus_15_ans', 'gaz:installation_declaree_plus_15_ans']);
  // 15 ans pile comptent ; 14 ans, non.
  expect(diag({ electricite: { present: true, since: 2012, proof: 'facture_travaux', version: 1 } })).toContain('electricite:installation_declaree_plus_15_ans');
  expect(diag({ electricite: { present: true, since: 2013, proof: 'facture_travaux', version: 1 } })).toEqual(['gaz:chauffage_gaz']);
  // Une année récente sur la seule parole du vendeur ne retire rien : l'âge du bâtiment en tient lieu.
  expect(diag({ electricite: { present: true, since: 2020, proof: 'declaration_vendeur', version: 1 } })).toContain('electricite:installation_plus_15_ans');
  expect(installationVerdict({ present: true, since: 2020, proof: 'declaration_vendeur', version: 1 }, 2027)).toBe('non_tranche');
  // Le gaz déclaré présent sans année, dans un logement ancien : demandé, et la raison le dit.
  expect(diag({ gaz: { present: true, since: null, proof: 'declaration_vendeur', version: 1 } }, 1965)).toContain('gaz:installation_gaz_declaree');
  // Bâtiment inconnu, électricité rénovée prouvée : rien ; gaz absent : rien. L'année inconnue n'invente plus de pièce.
  expect(diag({ electricite: { present: true, since: 2019, proof: 'certificat_conformite', version: 1 }, gaz: { present: false, since: null, proof: 'declaration_vendeur', version: 1 } }, null)).toEqual([]);
  // Sans déclaration, rien ne change pour un local commercial ni pour la lecture prudente.
  expect(diag({}, null)).toEqual(['electricite:annee_construction_inconnue', 'gaz:chauffage_gaz']);
  expect(expectedPieces('commercial', sheet(1930), 2027)!.installations).toEqual([]);
  expect(expectedPieces('home', sheet(1965), 2027)!.installations.map((r) => r.verdict)).toEqual(['non_declaree', 'non_declaree']);
});

describeWithSqlite('AU084 · installations du bien, déclarées avec preuve', () => {
  const setup = async () => {
    const t = await setupDossier('maison');
    t.storage.refs.add(PROOF);
    const inst = new InstallationsBien(t.db, t.acces, t.journal, { now: t.now, proofs: t.storage });
    return { ...t, inst };
  };

  it('[R60] [R17] la déclaration prouvée fixe la demande exacte ; une correction s’ajoute, la plus récente vaut, rien ne s’efface', async () => {
    const t = await setup();
    const before = await t.pieces.status(t.agent, t.fileId);
    expect(before.ok && before.value.missing).toEqual(expect.arrayContaining(['electricite', 'gaz']));
    // La maison du jeu est de 2008 : en 2027, 19 ans ; son tableau électrique refait en 2016, sans gaz.
    expect(await t.inst.record(t.agent, t.propertyId, { installation: 'electricite', present: true, since: 2016, proof: 'certificat_conformite', proofRef: PROOF })).toEqual({
      ok: true,
      value: { installation: 'electricite', present: true, since: 2016, proof: 'certificat_conformite', version: 1 },
    });
    expect((await t.inst.record(t.agent, t.propertyId, { installation: 'gaz', present: false, proof: 'declaration_vendeur', proofRef: PROOF })).ok).toBe(true);
    const after = await t.pieces.status(t.agent, t.fileId);
    if (!after.ok) throw new Error('statut');
    expect(after.value.lines.map((l) => l.piece)).not.toEqual(expect.arrayContaining(['electricite']));
    expect(after.value.lines.some((l) => l.piece === 'gaz' || l.piece === 'electricite')).toBe(false);
    expect(after.value.installations.map((r) => `${r.installation}:${r.verdict}`)).toEqual(['electricite:recente', 'gaz:absente']);
    // Une pièce devenue inutile n'est plus attendue, mais se range encore si l'âge du bâtiment la ferait demander : un
    // diagnostic fait avant la déclaration n'est pas refusé. Elle ne compte pas pour dire le dossier complet.
    expect((await t.pieces.add(t.agent, t.fileId, { piece: 'gaz', ref: t.upload(), issuedOn: '2027-02-20' })).ok).toBe(true);
    expect(await t.pieces.add(t.agent, t.fileId, { piece: 'plomb', ref: t.upload(), issuedOn: '2027-02-20' })).toMatchObject({ ok: false, code: 'not_expected' });
    // Le diagnostiqueur trouve une chaudière au gaz posée avec la maison : la direction corrige, le gaz revient.
    expect(await t.inst.record(t.direction, t.propertyId, { installation: 'gaz', present: true, since: 2008, proof: 'facture_travaux', proofRef: PROOF })).toMatchObject({ ok: true, value: { version: 2 } });
    const corrected = await t.pieces.status(t.agent, t.fileId);
    expect(corrected.ok && corrected.value.lines.find((l) => l.piece === 'gaz')?.reason).toBe('installation_declaree_plus_15_ans');
    const rows = await t.db.all<{ version: number; present: number }>("SELECT version, present FROM property_installations WHERE installation = 'gaz' ORDER BY version");
    expect(rows.map((r) => [Number(r.version), Number(r.present)])).toEqual([[1, 0], [2, 1]]);
    await expect(t.db.run('UPDATE property_installations SET present = 1')).rejects.toThrow(/ne change plus/);
    await expect(t.db.run('DELETE FROM property_installations')).rejects.toThrow(/rien ne s'efface/);
  });

  it('[R60] une installation vieillit jusqu’à l’acte : jugée l’année de l’acte, jamais celle de l’ouverture seule (relecture de Codex)', async () => {
    const t = await setup();
    // Tableau refait en 2013 : 14 ans en 2027, 15 ans en 2028.
    expect((await t.inst.record(t.agent, t.propertyId, { installation: 'electricite', present: true, since: 2013, proof: 'facture_travaux', proofRef: PROOF })).ok).toBe(true);
    const now = await t.pieces.status(t.agent, t.fileId);
    expect(now.ok && now.value.lines.some((l) => l.piece === 'electricite')).toBe(false);
    // Un acte signé en décembre 2027 : pas de diagnostic ; signé en 2028 : le diagnostic est demandé.
    t.setClock(new Date('2028-01-10T12:00:00.000Z'));
    const dec = await t.pieces.status(t.agent, t.fileId, { deedDay: '2027-12-20' });
    expect(dec.ok && dec.value.lines.some((l) => l.piece === 'electricite')).toBe(false);
    const jan = await t.pieces.status(t.agent, t.fileId, { deedDay: '2028-01-08' });
    expect(jan.ok && jan.value.lines.find((l) => l.piece === 'electricite')?.reason).toBe('installation_declaree_plus_15_ans');
    expect(expectedPieces('home', sheet(1965), 2027, undefined, { electricite: { present: true, since: 2013, proof: 'facture_travaux', version: 1 } }, 2028)!.pieces.map((p) => p.piece)).toContain('electricite');
    // Une rénovation de 2028, déclarée avant que l'acte de décembre 2027 soit rapporté, ne vaut pas pour lui : la
    // déclaration de 2013, rangée avant l'acte, reste celle de la vente.
    expect((await t.inst.record(t.agent, t.propertyId, { installation: 'electricite', present: true, since: 2028, proof: 'certificat_conformite', proofRef: PROOF })).ok).toBe(true);
    const late = await t.pieces.status(t.agent, t.fileId, { deedDay: '2027-12-20' });
    expect(late.ok && late.value.installations[0]).toMatchObject({ verdict: 'recente', since: 2013 });
    // Et même lue seule, une rénovation postérieure à l'année jugée ne tranche rien : le bâtiment reprend la main.
    expect(installationVerdict({ present: true, since: 2028, proof: 'certificat_conformite', version: 2 }, 2027)).toBe('non_tranche');
    expect(diag({ electricite: { present: true, since: 2028, proof: 'certificat_conformite', version: 2 } })).toContain('electricite:installation_plus_15_ans');
    // Ce diagnostic exigé pour l'acte se range encore, même si la rénovation le rend inutile aujourd'hui (relecture de Codex).
    expect((await t.pieces.add(t.agent, t.fileId, { piece: 'electricite', ref: t.upload(), issuedOn: '2027-12-01' })).ok).toBe(true);
  });

  it('[R60] une déclaration rangée après l’acte ne vaut pas pour lui : la précédente, ou le bâtiment (relecture de Codex)', async () => {
    const t = await setup();
    // Le gaz posé avec la maison (2008), déclaré en 2027 ; la vente est signée le 20 décembre 2027.
    expect((await t.inst.record(t.agent, t.propertyId, { installation: 'gaz', present: true, since: 2008, proof: 'facture_travaux', proofRef: PROOF })).ok).toBe(true);
    // Janvier 2028 : le gaz est supprimé et déclaré absent, avant que l'acte ne soit rapporté.
    t.setClock(new Date('2028-01-10T12:00:00.000Z'));
    expect((await t.inst.record(t.agent, t.propertyId, { installation: 'gaz', present: false, proof: 'declaration_vendeur', proofRef: PROOF })).ok).toBe(true);
    const today = await t.pieces.status(t.agent, t.fileId);
    expect(today.ok && today.value.lines.some((l) => l.piece === 'gaz')).toBe(false);
    const deed = await t.pieces.status(t.agent, t.fileId, { deedDay: '2027-12-20' });
    expect(deed.ok && deed.value.lines.find((l) => l.piece === 'gaz')?.reason).toBe('installation_declaree_plus_15_ans');
  });

  it('[R16] seuls l’agent du bien et la direction déclarent ; chaque refus au journal, rien de rangé', async () => {
    const t = await setup();
    const input = { installation: 'gaz', present: false, proof: 'declaration_vendeur', proofRef: PROOF };
    expect(await t.inst.record(t.sam, t.propertyId, input)).toMatchObject({ ok: false, rule: 'R16' });
    const compliance = { role: 'compliance' as const, networkId: t.network.id, userId: 'conformite-1' };
    expect(await t.inst.record(compliance, t.propertyId, input)).toMatchObject({ ok: false });
    expect(await t.inst.record(t.agent, 'bien-inconnu', input)).toMatchObject({ ok: false });
    const refused = (await t.journal.bySubject(`property:${t.propertyId}`)).filter((e) => e.type === 'acces.refuse');
    expect(refused.length).toBeGreaterThanOrEqual(2);
    expect(await t.db.first('SELECT 1 FROM property_installations')).toBeNull();
  });

  it('[R10] une saisie fautive est refusée sans rien ranger : installation, présence, année, preuve', async () => {
    const t = await setup();
    const ok = { installation: 'electricite', present: true, since: 2016, proof: 'certificat_conformite', proofRef: PROOF };
    expect(await t.inst.record(t.agent, t.propertyId, { ...ok, installation: 'eau' })).toMatchObject({ code: 'bad_installation' });
    expect(await t.inst.record(t.agent, t.propertyId, { ...ok, present: 'oui' })).toMatchObject({ code: 'bad_presence' });
    for (const since of [2028, 1700, '2016', 2016.5]) expect(await t.inst.record(t.agent, t.propertyId, { ...ok, since })).toMatchObject({ code: 'bad_year' });
    // Plus ancienne que la maison (2008) : impossible, rien n'est retiré.
    expect(await t.inst.record(t.agent, t.propertyId, { ...ok, since: 2001 })).toMatchObject({ code: 'before_build' });
    expect(await t.inst.record(t.agent, t.propertyId, { ...ok, present: false })).toMatchObject({ code: 'absence_with_year' });
    expect(await t.inst.record(t.agent, t.propertyId, { ...ok, proof: 'photo' })).toMatchObject({ code: 'bad_proof_kind' });
    expect(await t.inst.record(t.agent, t.propertyId, { ...ok, proofRef: 'mon-fichier.pdf' })).toMatchObject({ code: 'bad_proof' });
    expect(await t.inst.record(t.agent, t.propertyId, { ...ok, proofRef: 'preuves/0b6f1d2e-9999-4a2b-8c3d-000000000777.pdf' })).toMatchObject({ code: 'not_stored' });
    expect(await t.db.first('SELECT 1 FROM property_installations')).toBeNull();
  });

  it('un terrain n’a pas d’installation à déclarer', async () => {
    const t = await setupDossier('terrain');
    t.storage.refs.add(PROOF);
    const inst = new InstallationsBien(t.db, t.acces, t.journal, { now: t.now, proofs: t.storage });
    expect(await inst.record(t.agent, t.propertyId, { installation: 'gaz', present: false, proof: 'declaration_vendeur', proofRef: PROOF })).toMatchObject({ code: 'not_housing' });
  });

  it('[R13] au journal : l’installation et sa présence, jamais la preuve ni l’année', async () => {
    const t = await setup();
    const direction = { ...t.direction, userId: '20160000-1111-4111-8111-111111111111' };
    await t.inst.record(direction, t.propertyId, { installation: 'electricite', present: true, since: 2016, proof: 'certificat_conformite', proofRef: PROOF });
    const events = (await t.journal.bySubject(`property:${t.propertyId}`)).filter((e) => e.type === 'obligations.installation_rangee');
    expect(events).toHaveLength(1);
    // Le millésime interdit est aussi un fragment légitime de l'acteur inventé : le schéma ferme les valeurs privées.
    expect(events[0]).toEqual({
      seq: expect.any(Number), at: t.now().toISOString(), type: 'obligations.installation_rangee',
      actor: `direction:${direction.userId}`, subject: `property:${t.propertyId}`,
      data: { rule: 'R60', installation: 'electricite', present: true, version: 1 },
      prevHash: expect.stringMatching(/^[0-9a-f]{64}$/), hash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });
});
