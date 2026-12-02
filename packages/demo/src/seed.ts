/** NAT05b1 · jeu inventé par les modules métier, sans réponse automatique ni histoire réécrite. Outil de build uniquement. */
import type { InboundRow } from '../../core/src/reception/reception.ts';
import type { SqlDatabase } from '../../core/src/db/sql.ts';
import { conversationIdOf } from '../../core/src/captation/relais.ts';
import { BUYER_EMAIL, JOURNEY, SELLER_EMAIL, journeyWorld, type JourneyWorld } from '../../core/test/parcours-complet.ts';
async function receiveManually(w: JourneyWorld, raw: {
    submissionId: string;
    firstName: string;
    email: string;
    message: string;
    propertyRef?: string;
}): Promise<string> {
    const result = await w.captation.chaine.receive(w.network.id, 'site_form', raw, {}, {
        beforeReply: async () => {
            const rows = await w.db.all<InboundRow & {
                person_id: string;
            }>('SELECT * FROM inbound_messages WHERE network_id = ? AND received_at = ? AND person_id IS NOT NULL', [w.network.id, w.now().toISOString()]);
            if (rows.length !== 1)
                throw new Error('Un seul message inventé est attendu avant réponse');
            const row = rows[0]!, qualified = await w.captation.qualification.qualify(row.id);
            if (!qualified)
                throw new Error('Qualification inventée absente');
            await w.captation.attribution.attribute(qualified.id);
            await w.captation.rappels.forQualification(qualified.id);
            if (!await w.captation.relais.takeOver(w.agent, row.person_id, conversationIdOf(row)))
                throw new Error('Reprise humaine refusée');
        },
    });
    if (result.length !== 1 || result[0]!.status !== 'silent')
        throw new Error('Une conversation de démonstration ne doit recevoir aucune réponse automatique');
    const person = await w.db.first<{
        person_id: string;
    }>("SELECT person_id FROM person_identifiers WHERE network_id = ? AND kind = 'email' AND value = ?", [w.network.id, raw.email]);
    if (!person)
        throw new Error('Personne inventée absente');
    return person.person_id;
}
export async function manualDemoWorld(database: SqlDatabase): Promise<JourneyWorld & {
    demoVisitId: string;
}> {
    const w = await journeyWorld({ database, agentIdentity: { firstName: 'Camille', lastName: 'Exemple' } });
    for (const step of JOURNEY) {
        if (step.id === 'premier_message')
            w.seller = await receiveManually(w, { submissionId: 'demo-vendeur-humain', firstName: 'Léa', email: SELLER_EMAIL, message: 'Bonjour, je souhaite vendre mon appartement à Dijon rapidement. Pouvez-vous m’accompagner dans mon projet ?' });
        else if (step.id === 'acquereur') {
            w.setClock(new Date('2027-02-26T09:00:00.000Z'));
            w.buyer = await receiveManually(w, { submissionId: 'demo-acquereur-humain', firstName: 'Noé', email: BUYER_EMAIL, message: 'Bonjour, je cherche à acheter à Dijon et souhaite visiter cet appartement. Mon budget est de 210 000 €.', propertyRef: w.reference });
            const project = await w.db.first<{
                id: string;
            }>("SELECT id FROM projects WHERE person_id = ? AND kind = 'buy'", [w.buyer]);
            if (!project)
                throw new Error('Projet inventé absent');
            w.buyerProject = project.id;
        }
        else
            await step.run(w);
        if (step.id === 'visite')
            break;
    }
    if ((await w.db.all("SELECT id FROM messages WHERE direction = 'out'")).length || w.trap.some(t => t.calls !== 0))
        throw new Error('Un envoi a été tenté pendant la fabrication du jeu');
    const visit = await w.db.first<{
        appointment_id: string;
    }>("SELECT v.appointment_id FROM visits v JOIN visit_slips s ON s.appointment_id=v.appointment_id WHERE v.property_id=? AND v.person_id=? AND s.signed_at IS NOT NULL", [w.propertyId, w.buyer]);
    if (!visit)
        throw new Error('Visite inventée signée absente');
    return { ...w, demoVisitId: visit.appointment_id };
}
