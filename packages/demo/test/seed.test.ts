import { afterEach, expect, it, vi } from 'vitest';
import { fromSyncSqlite } from '../../core/src/db/sql.ts';
import { openMemoryDatabase } from '../../core/test/sqlite.ts';
import { verifyChain } from '../../core/src/journal/journal.ts';
import { manualDemoWorld } from '../src/seed.ts';
afterEach(() => vi.unstubAllGlobals());
it('[R13, R26] NAT05b1 · les vrais modules créent le jeu manuel, sans réponse puis sans réécriture de l’historique', async () => {
    const network = vi.fn(async () => { throw Error('Appel extérieur interdit'); });
    vi.stubGlobal('fetch', network);
    const raw = openMemoryDatabase();
    try {
        const w = await manualDemoWorld(fromSyncSqlite(raw));
        expect(await w.db.first('SELECT first_name,last_name FROM agents WHERE id=?', [w.alexId])).toEqual({ first_name: 'Camille', last_name: 'Exemple' });
        expect(await w.db.all("SELECT id FROM messages WHERE direction='out'")).toEqual([]);
        expect(await w.db.all('SELECT message_id FROM trial_outbox')).toEqual([]);
        expect((await w.db.all("SELECT id FROM messages WHERE direction='in'")).length).toBe(2);
        expect(w.trap.every(t => t.calls === 0)).toBe(true);
        expect((await verifyChain(await w.readEntries())).ok).toBe(true);
        expect(await w.db.first('SELECT status FROM properties WHERE id=?', [w.propertyId])).toEqual({ status: 'available' });
        expect(await w.db.first('SELECT status FROM appointments WHERE id=?', [w.appointmentId])).toEqual({ status: 'booked' });
        expect(await w.db.first('SELECT signed_at FROM visit_slips WHERE appointment_id=?', [w.demoVisitId])).toMatchObject({ signed_at: expect.any(String) });
        expect(network).not.toHaveBeenCalled();
    }
    finally {
        raw.close();
    }
});
