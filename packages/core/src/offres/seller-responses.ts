/**
 * DS082b · le choix personnel d'un vendeur, tenu par M09 [R57, R59, R161, R165].
 * Aucune écriture dans offer_responses, aucune signature, aucun envoi. L'agent garde le circuit R57 avec sa preuve.
 */
import type { Acces } from '../acces/acces.ts';
import type { Viewer } from '../acces/droits.ts';
import { FicheClient } from '../db/fiche-client.ts';
import type { SqlDatabase } from '../db/sql.ts';
import { openFile } from '../dossiers/acces-dossier.ts';
import { localTime } from '../envoi/horaires.ts';
import type { ClientViewer } from '../espaces/entree.ts';
import { LIVE_MANDATE_MANDANTS, placeholders } from '../espaces/lecture.ts';
import { espaceViewer, sellerWindows, type SellerWindow } from '../espaces/sources-vendeur.ts';
import { FicheUnique } from '../fiche/fusion.ts';
import { appendEvent } from '../journal/journal.ts';
import type { JournalStore } from '../journal/types.ts';
import { TransmissionOffres, liveOffer } from './transmission.ts';

type Failure = { ok: false; rule: string | null; code: string };
export type SellerResponseChoice = 'acceptee' | 'refusee';
export interface PersonalOfferResponse { id: string; outcome: SellerResponseChoice; respondedAt: string }
type Row = { id: string; outcome: SellerResponseChoice; responded_at: string; person_id: string };
type Context = { propertyId: string; since: string; window: SellerWindow; members: string[]; root: string };
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const valueOf = (r: Row): PersonalOfferResponse => ({ id: r.id, outcome: r.outcome, respondedAt: r.responded_at });

export class SellerOfferResponses {
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly fiche: FicheUnique;
  private readonly transmission: TransmissionOffres;
  constructor(private readonly db: SqlDatabase, private readonly acces: Acces, private readonly journal: JournalStore, options: { now?: () => Date; newId?: () => string } = {}) {
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.fiche = new FicheUnique(db, new FicheClient(db, { now: this.now }), { now: this.now });
    this.transmission = new TransmissionOffres(db, acces, journal, { now: this.now });
  }

  private async refuse(client: ClientViewer, offerId: string, code: string, rule: string | null = 'R161'): Promise<Failure> {
    await appendEvent(this.journal, { type: 'offre.reponse_personnelle_refusee', actor: `client:${client.sessionId}`, subject: `person:${client.personId}`, data: { rule, code } }, this.now);
    return { ok: false, rule, code };
  }

  private async context(client: ClientViewer, offerId: string): Promise<{ ok: true; value: Context } | Failure> {
    if (!client.sides.includes('vendeur') || !ID.test(offerId)) return this.refuse(client, offerId, 'not_party');
    const offer = await this.db.first<{ property_id: string; received_at: string }>('SELECT property_id, received_at FROM offer_register WHERE id = ? AND network_id = ?', [offerId, client.networkId]);
    if (!offer) return this.refuse(client, offerId, 'not_party');
    const window = (await sellerWindows(this.db, this.fiche, client.networkId, client.personId)).find((w) => w.propertyId === offer.property_id);
    if (!window || offer.received_at < window.since) return this.refuse(client, offerId, 'not_party');
    return { ok: true, value: { propertyId: offer.property_id, since: window.since, window, members: await this.fiche.membersOf(client.personId), root: await this.fiche.rootOf(client.personId) } };
  }

  private mine(offerId: string, members: readonly string[]): Promise<Row | null> {
    return this.db.first<Row>(`SELECT id, outcome, responded_at, person_id FROM seller_offer_responses WHERE offer_id = ? AND person_id IN (${placeholders(members.length)}) ORDER BY responded_at, id LIMIT 1`, [offerId, ...members]);
  }

  /** La vue minimale de sa propre réponse, sans identité d'acquéreur ni choix d'un autre mandant. */
  async forSeller(client: ClientViewer, offerId: string): Promise<{ ok: true; value: { offerId: string; amountEur: number; receivedAt: string; recordedAt: string; validUntil: string; conditions: string[]; response: PersonalOfferResponse | null; mayRespond: boolean; reason: string | null } } | Failure> {
    const own = await this.context(client, offerId);
    if (!own.ok) return own;
    const found = await this.transmission.offerFor(espaceViewer(client.networkId), offerId, false);
    if (!found.ok) return found;
    const response = await this.mine(offerId, own.value.members);
    const reason = response ? 'already_answered' : await this.unavailable(offerId, own.value.propertyId, found.offer);
    await appendEvent(this.journal, { type: 'offre.reponse_personnelle_lue', actor: `client:${client.sessionId}`, subject: `person:${client.personId}`, data: { offer: offerId, rule: 'R161' } }, this.now);
    return { ok: true, value: { offerId, amountEur: found.offer.amountEur, receivedAt: found.offer.receivedAt, recordedAt: found.offer.at, validUntil: found.offer.validUntil, conditions: found.offer.conditions.map((condition) => condition.kind), response: response ? valueOf(response) : null, mayRespond: reason === null, reason } };
  }

  private async unavailable(offerId: string, propertyId: string, offer: Parameters<TransmissionOffres['stateOf']>[0]): Promise<string | null> {
    const property = await this.db.first<{ status: string; active: string }>('SELECT p.status, a.status AS active FROM properties p JOIN agents a ON a.id = p.agent_id AND a.network_id = p.network_id WHERE p.id = ?', [propertyId]);
    if (!property || !['available', 'under_offer'].includes(property.status) || property.active !== 'active' || await this.db.first('SELECT 1 FROM sale_files f JOIN sale_file_stops s ON s.file_id = f.id WHERE f.offer_id = ?', [offerId])) return 'withdrawn';
    const state = await this.transmission.stateOf(offer);
    if (state === 'echue') return 'expired';
    if (state !== 'transmise') return state === 'recue' ? 'not_transmitted' : 'already_decided';
    if (await this.db.first('SELECT 1 FROM offer_proposals WHERE offer_id = ?', [offerId])) return 'negotiating';
    if (await this.db.first(`SELECT 1 FROM properties p WHERE p.id = ? AND (
      EXISTS (SELECT 1 FROM offer_responses r JOIN offer_register other_ ON other_.id = r.offer_id WHERE other_.property_id = p.id AND other_.id <> ? AND r.outcome = 'acceptee' AND ${liveOffer('other_')})
      OR EXISTS (SELECT 1 FROM proposal_responses r JOIN offer_proposals q ON q.id = r.proposal_id JOIN offer_register other_ ON other_.id = q.offer_id WHERE other_.property_id = p.id AND other_.id <> ? AND r.outcome = 'acceptee' AND ${liveOffer('other_')})
      OR EXISTS (SELECT 1 FROM sale_files f WHERE f.property_id = p.id AND f.offer_id <> ? AND ${openFile('f')}))`, [propertyId, offerId, offerId, offerId])) return 'other_accepted';
    return null;
  }

  /** Le choix vient du vendeur connecté, son heure du serveur ; le registre global reste intact [R57]. */
  async respond(client: ClientViewer, offerId: string, input: Record<string, unknown>): Promise<{ ok: true; value: PersonalOfferResponse; counted: boolean } | Failure> {
    const own = await this.context(client, offerId);
    if (!own.ok) return own;
    if (Object.keys(input).some((key) => key !== 'outcome') || (input.outcome !== 'acceptee' && input.outcome !== 'refusee')) return this.refuse(client, offerId, 'invalid', null);
    const c = own.value, known = await this.mine(offerId, c.members);
    if (known) return known.outcome === input.outcome ? this.confirm(client, offerId, known, false) : this.refuse(client, offerId, 'already_answered', null);
    const found = await this.transmission.offerFor(espaceViewer(client.networkId), offerId, false);
    if (!found.ok) return found;
    const reason = await this.unavailable(offerId, c.propertyId, found.offer);
    if (reason) return this.refuse(client, offerId, reason, reason === 'expired' ? 'R59' : 'R57');
    const at = this.now(), id = this.newId(), day = localTime(at, 'Europe/Paris').date;
    const changed = await this.db.run(
      `WITH mandants AS (${LIVE_MANDATE_MANDANTS})
       INSERT INTO seller_offer_responses (id, network_id, offer_id, person_id, outcome, responded_at, actor)
       SELECT ?, o.network_id, o.id, ?, ?, ?, ? FROM offer_register o JOIN properties p ON p.id = o.property_id AND p.network_id = o.network_id
       WHERE o.id = ? AND o.network_id = ? AND p.status IN ('available', 'under_offer') AND ? <= o.valid_until
         AND EXISTS (SELECT 1 FROM agents a WHERE a.id = p.agent_id AND a.network_id = p.network_id AND a.status = 'active')
         AND EXISTS (SELECT 1 FROM mandants m WHERE m.property_id = p.id AND m.id = ? AND m.person_id IN (${placeholders(c.members.length)}))
         AND NOT EXISTS (SELECT 1 FROM mandants m WHERE m.property_id = p.id AND (m.signed_at > ? OR (m.signed_at = ? AND m.id > ?)))
         AND EXISTS (SELECT 1 FROM offer_transmissions t WHERE t.offer_id = o.id)
         AND NOT EXISTS (SELECT 1 FROM offer_responses r WHERE r.offer_id = o.id)
         AND NOT EXISTS (SELECT 1 FROM offer_proposals q WHERE q.offer_id = o.id)
         AND NOT EXISTS (SELECT 1 FROM sale_files f JOIN sale_file_stops s ON s.file_id = f.id WHERE f.offer_id = o.id)
         AND NOT EXISTS (SELECT 1 FROM seller_offer_responses r WHERE r.offer_id = o.id AND r.person_id IN (${placeholders(c.members.length)}))
         AND NOT EXISTS (SELECT 1 FROM offer_responses r JOIN offer_register other_ ON other_.id = r.offer_id WHERE other_.property_id = p.id AND other_.id <> o.id AND r.outcome = 'acceptee' AND ${liveOffer('other_')})
           AND NOT EXISTS (SELECT 1 FROM proposal_responses r JOIN offer_proposals q ON q.id = r.proposal_id JOIN offer_register other_ ON other_.id = q.offer_id WHERE other_.property_id = p.id AND other_.id <> o.id AND r.outcome = 'acceptee' AND ${liveOffer('other_')})
           AND NOT EXISTS (SELECT 1 FROM sale_files f WHERE f.property_id = p.id AND f.offer_id <> o.id AND ${openFile('f')})
       ON CONFLICT (offer_id, person_id) DO NOTHING`,
      [client.networkId, client.networkId, id, c.root, input.outcome, at.toISOString(), `client:${client.sessionId}`, offerId, client.networkId, day, c.window.latest.id, ...c.members, c.window.latest.signed_at, c.window.latest.signed_at, c.window.latest.id, ...c.members],
    );
    const response = await this.mine(offerId, c.members);
    if (!response || response.outcome !== input.outcome) return this.refuse(client, offerId, response ? 'already_answered' : 'offer_changed', 'R57');
    return this.confirm(client, offerId, response, changed.changes === 1);
  }

  private async confirm(client: ClientViewer, offerId: string, response: Row, counted: boolean): Promise<{ ok: true; value: PersonalOfferResponse; counted: boolean }> {
    // Chaque confirmation est tracée, y compris la reprise d'une réponse perdue après l'écriture.
    await appendEvent(this.journal, { type: 'offre.reponse_personnelle', actor: `client:${client.sessionId}`, subject: `person:${client.personId}`, data: { offer: offerId, rule: 'R57', response: response.id, outcome: response.outcome, respondedAt: response.responded_at, counted } }, this.now);
    return { ok: true, value: valueOf(response), counted };
  }

  /** Lecture de travail par le côté agent, sous les droits du module offres, sans envoi ni choix automatique. */
  async forAgent(viewer: Viewer, offerId: string): Promise<{ ok: true; value: (PersonalOfferResponse & { sellerName: string | null })[] } | Failure> {
    const offer = await this.transmission.offerFor(viewer, offerId, false);
    if (!offer.ok) return offer;
    const rows = await this.db.all<Row>('SELECT id, outcome, responded_at, person_id FROM seller_offer_responses WHERE offer_id = ? AND network_id = ? ORDER BY responded_at, id', [offerId, viewer.networkId]);
    const values: (PersonalOfferResponse & { sellerName: string | null })[] = [];
    for (const row of rows) {
      const person = await this.acces.readFiche(viewer, row.person_id);
      values.push({ ...valueOf(row), sellerName: person.ok && person.view === 'full' ? `${person.value.person.first_name ?? ''} ${person.value.person.last_name ?? ''}`.trim() || null : null });
    }
    await appendEvent(this.journal, { type: 'offre.reponses_personnelles_lues', actor: `${viewer.role}:${viewer.userId}`, subject: `offer:${offerId}`, data: { rule: 'R16', count: values.length } }, this.now);
    return { ok: true, value: values };
  }
}
