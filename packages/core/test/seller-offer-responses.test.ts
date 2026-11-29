import { expect, it } from 'vitest';
import { SellerOfferResponses } from '../src/offres/seller-responses.ts';
import { TransmissionOffres } from '../src/offres/transmission.ts';
import type { ClientViewer } from '../src/espaces/entree.ts';
import { setupOffre } from './offres-jeu.ts';
import { describeWithSqlite } from './sqlite.ts';

// Réseau, vendeurs, acquéreurs et offres entièrement inventés.
async function setup() {
  const t = await setupOffre();
  await t.db.run("UPDATE properties SET status = 'available' WHERE id = ?", [t.propertyId]);
  const offer = await t.record();
  const transmission = new TransmissionOffres(t.db, t.acces, t.journal, { now: t.now });
  expect(await transmission.transmit(t.agent, offer.id, { via: 'telephone' })).toMatchObject({ ok: true });
  const responses = new SellerOfferResponses(t.db, t.acces, t.journal, { now: t.now });
  const seller: ClientViewer = { kind: 'client', personId: t.personId, networkId: t.network.id, sessionId: 'seance-inventee', sides: ['vendeur'] };
  return { ...t, offer, transmission, responses, seller };
}

describeWithSqlite('DS082b · réponse personnelle du vendeur par M09', () => {
  it('[R57, R161, R165] le vendeur choisit lui-même, une seule fois, sans modifier l’état collectif ni envoyer de message', async () => {
    const t = await setup();
    const before = await t.db.all('SELECT id FROM messages');
    const [first, again] = await Promise.all([t.responses.respond(t.seller, t.offer.id, { outcome: 'acceptee' }), t.responses.respond(t.seller, t.offer.id, { outcome: 'acceptee' })]);
    expect(first).toMatchObject({ ok: true, value: { outcome: 'acceptee', respondedAt: t.now().toISOString() } });
    expect(again).toMatchObject({ ok: true, value: { outcome: 'acceptee' } });
    expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(1);
    expect(await t.db.all('SELECT offer_id FROM offer_responses')).toHaveLength(0);
    expect(await t.transmission.stateOf(t.offer)).toBe('transmise');
    expect(await t.db.all('SELECT id FROM messages')).toEqual(before);
    expect(await t.responses.respond(t.seller, t.offer.id, { outcome: 'refusee' })).toMatchObject({ ok: false, code: 'already_answered' });
    await expect(t.db.run("UPDATE seller_offer_responses SET outcome = 'refusee'")).rejects.toThrow();
    await expect(t.db.run('DELETE FROM seller_offer_responses')).rejects.toThrow();
  });

  it('[R161] autre personne, autre réseau, autre côté, identifiant injecté et champs choisis par le client sont refusés', async () => {
    const t = await setup();
    for (const viewer of [{ ...t.seller, personId: t.buyerId }, { ...t.seller, networkId: 'autre-reseau' }, { ...t.seller, sides: ['acquereur'] as ClientViewer['sides'] }]) expect(await t.responses.respond(viewer, t.offer.id, { outcome: 'acceptee' })).toMatchObject({ ok: false, rule: 'R161' });
    for (const id of ['<img src=x>', '0612345678', 'inconnue']) expect(await t.responses.respond(t.seller, id, { outcome: 'acceptee' })).toMatchObject({ ok: false, rule: 'R161' });
    expect(await t.responses.respond(t.seller, t.offer.id, { outcome: 'acceptee', personId: t.buyerId })).toMatchObject({ ok: false, code: 'invalid' });
    expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(0);
    expect(JSON.stringify(await t.journal.all())).not.toContain('<img src=x>');
  });

  it('[R57, R59, R161] une offre échue, retirée ou déjà décidée ne reçoit pas de nouvelle réponse personnelle', async () => {
    for (const state of ['expired', 'withdrawn', 'answered'] as const) {
      const t = await setup();
      if (state === 'expired') t.setClock(new Date('2027-03-11T08:00:00.000Z'));
      if (state === 'withdrawn') await t.db.run("UPDATE properties SET status = 'withdrawn' WHERE id = ?", [t.propertyId]);
      if (state === 'answered') await t.transmission.respond(t.agent, t.offer.id, { outcome: 'refusee', proofRef: 'preuves/00000001-0000-4000-8000-000000000000.txt', respondedAt: t.now().toISOString() });
      expect(await t.responses.respond(t.seller, t.offer.id, { outcome: 'acceptee' }), state).toMatchObject({ ok: false });
      expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(0);
    }
  });

  it('[R16, R57, R161] chaque co-mandant garde son propre choix, lu seulement par le bon agent ou la direction', async () => {
    const t = await setup();
    const co = await t.store.createPerson({ networkId: t.network.id, agentId: t.alexId, firstName: 'Camille', lastName: 'Coexemple' });
    const doc = await t.db.first<{ document_id: string }>('SELECT document_id FROM signed_documents WHERE mandate_id = ?', [t.mandateId]);
    await t.db.run('INSERT INTO document_co_mandants (document_id, person_id, network_id, position, added_at) VALUES (?, ?, ?, 1, ?)', [doc!.document_id, co.id, t.network.id, t.now().toISOString()]);
    const other = { ...t.seller, personId: co.id, sessionId: 'seance-co-inventee' };
    expect(await t.responses.respond(t.seller, t.offer.id, { outcome: 'acceptee' })).toMatchObject({ ok: true });
    const untouched = await t.responses.forSeller(other, t.offer.id);
    expect(untouched).toMatchObject({ ok: true, value: { response: null, mayRespond: true } });
    expect(JSON.stringify(untouched)).not.toContain(t.personId);
    t.setClock(new Date(t.now().getTime() + 1000));
    expect(await t.responses.respond(other, t.offer.id, { outcome: 'refusee' })).toMatchObject({ ok: true });
    expect(await t.responses.forSeller(t.seller, t.offer.id)).toMatchObject({ ok: true, value: { response: { outcome: 'acceptee' }, mayRespond: false } });
    const agent = await t.responses.forAgent(t.agent, t.offer.id);
    expect(agent.ok && agent.value.map((x) => x.outcome)).toEqual(['acceptee', 'refusee']);
    expect(JSON.stringify(agent)).not.toContain(t.buyerId);
    expect(await t.responses.forAgent(t.direction, t.offer.id)).toMatchObject({ ok: true });
    for (const viewer of [t.sam, { ...t.agent, networkId: 'autre-reseau' }, { ...t.direction, role: 'compliance' as const }]) expect(await t.responses.forAgent(viewer, t.offer.id)).toMatchObject({ ok: false });
    expect(await t.db.all('SELECT offer_id FROM offer_responses')).toHaveLength(0);
    const events = (await t.journal.all()).filter((e) => e.type === 'offre.reponse_personnelle');
    expect(events.map((e) => e.subject)).toEqual([`person:${t.personId}`, `person:${co.id}`]);
  });

  it('[R57, R161] sans transmission, en négociation, agent parti, ou hors période : aucun choix nouveau', async () => {
    for (const state of ['untransmitted', 'negotiating', 'agent_left', 'before_period'] as const) {
      const t = await setup();
      let id = t.offer.id;
      if (state === 'untransmitted') id = (await t.record()).id;
      if (state === 'negotiating') await t.db.run("INSERT INTO offer_proposals (id, offer_id, network_id, seq, side, amount_eur, valid_until, proof_ref, created_by, at) VALUES ('proposition-inventee', ?, ?, 1, 'vendeur', 207000, '2027-03-10', 'preuves/proposition.pdf', ?, ?)", [id, t.network.id, `agent:${t.alexId}`, t.now().toISOString()]);
      if (state === 'agent_left') await t.db.run("UPDATE agents SET status = 'left' WHERE id = ?", [t.alexId]);
      if (state === 'before_period') {
        const at = '2027-03-02T10:00:00.000Z';
        await t.db.run("INSERT INTO mandates (id, network_id, agent_id, person_id, property_id, signed_at, source_kind, recorded_by, created_at) VALUES ('mandat-suivant', ?, ?, ?, ?, ?, 'referral', 'agent:test', ?)", [t.network.id, t.alexId, t.buyerId, t.propertyId, at, at]);
        const seq = Number((await t.db.first<{ n: number }>('SELECT MAX(seq) AS n FROM mandate_register WHERE network_id = ?', [t.network.id]))!.n) + 1;
        await t.db.run("INSERT INTO mandate_register (network_id, seq, kind, mandate_id, number_value, number, agent_id, property_id, signed_at, at, actor, prev_hash, hash) VALUES (?, ?, 'inscription', 'mandat-suivant', 99, 'T-099', ?, ?, ?, ?, 'agent:test', 'x', 'h-suivant')", [t.network.id, seq, t.alexId, t.propertyId, at, at]);
        expect(await t.responses.forSeller({ ...t.seller, personId: t.buyerId }, id)).toMatchObject({ ok: false, rule: 'R161' });
      }
      expect(await t.responses.respond(t.seller, id, { outcome: 'acceptee' }), state).toMatchObject({ ok: false });
      expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(0);
    }
  });


  it('[R57, R161] une situation modifiée entre lecture et écriture ferme la garde atomique', async () => {
    const t = await setup();
    let changed = false;
    const db = { ...t.db, run: async (sql: string, params?: Parameters<typeof t.db.run>[1]) => {
      if (!changed && sql.includes('INSERT INTO seller_offer_responses')) { changed = true; await t.db.run("UPDATE properties SET status = 'withdrawn' WHERE id = ?", [t.propertyId]); }
      return t.db.run(sql, params);
    } };
    const responses = new SellerOfferResponses(db, t.acces, t.journal, { now: t.now });
    expect(await responses.respond(t.seller, t.offer.id, { outcome: 'acceptee' })).toMatchObject({ ok: false, code: 'offer_changed' });
    expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(0);
  });

  it('[R13, R57] une confirmation perdue pendant la panne du journal se reprend sans double choix', async () => {
    const t = await setup();
    let broken = true;
    const journal = { ...t.journal, last: () => t.journal.last(), all: () => t.journal.all(), bySubject: (s: string) => t.journal.bySubject(s), byPeriod: (a: string, b: string) => t.journal.byPeriod(a, b), append: async (...args: Parameters<typeof t.journal.append>) => { if (broken && args[0].type === 'offre.reponse_personnelle') throw new Error('panne inventée'); return t.journal.append(...args); } };
    const responses = new SellerOfferResponses(t.db, t.acces, journal, { now: t.now });
    await expect(responses.respond(t.seller, t.offer.id, { outcome: 'refusee' })).rejects.toThrow('panne inventée');
    broken = false;
    expect(await responses.respond(t.seller, t.offer.id, { outcome: 'refusee' })).toMatchObject({ ok: true, counted: false });
    expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(1);
    expect((await t.journal.all()).filter((e) => e.type === 'offre.reponse_personnelle')).toHaveLength(1);
  });


  it('[R57] une offre déjà retenue pour le bien ferme les nouveaux choix, sans dévoiler cette autre offre', async () => {
    const t = await setup(), other = await t.record({ amountEur: 206000 });
    expect(await t.transmission.transmit(t.agent, other.id, { via: 'telephone' })).toMatchObject({ ok: true });
    expect(await t.transmission.respond(t.agent, other.id, { outcome: 'acceptee', proofRef: 'preuves/00000001-0000-4000-8000-000000000000.txt', respondedAt: t.now().toISOString() })).toMatchObject({ ok: true });
    const view = await t.responses.forSeller(t.seller, t.offer.id);
    expect(view).toMatchObject({ ok: true, value: { mayRespond: false, reason: 'other_accepted', recordedAt: t.now().toISOString() } });
    expect(JSON.stringify(view)).not.toContain(other.id);
    expect(await t.responses.respond(t.seller, t.offer.id, { outcome: 'acceptee' })).toMatchObject({ ok: false, code: 'other_accepted' });
    expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(0);
  });


  it('[R57] une autre acceptation pendant le refus personnel ferme aussi la garde atomique', async () => {
    const t = await setup(), other = await t.record({ amountEur: 206000 });
    expect(await t.transmission.transmit(t.agent, other.id, { via: 'telephone' })).toMatchObject({ ok: true });
    let changed = false;
    const db = { ...t.db, run: async (sql: string, params?: Parameters<typeof t.db.run>[1]) => {
      if (!changed && sql.includes('INSERT INTO seller_offer_responses')) {
        changed = true;
        expect(await t.transmission.respond(t.agent, other.id, { outcome: 'acceptee', proofRef: 'preuves/00000001-0000-4000-8000-000000000000.txt', respondedAt: t.now().toISOString() })).toMatchObject({ ok: true });
      }
      return t.db.run(sql, params);
    } };
    const responses = new SellerOfferResponses(db, t.acces, t.journal, { now: t.now });
    expect(await responses.respond(t.seller, t.offer.id, { outcome: 'refusee' })).toMatchObject({ ok: false, code: 'offer_changed' });
    expect(changed).toBe(true);
    expect(await t.db.all('SELECT id FROM seller_offer_responses')).toHaveLength(0);
  });

});
