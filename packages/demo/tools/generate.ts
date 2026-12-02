/** Fabrique Node seulement : aucune base existante n’entre dans cet outil. */
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fromSyncSqlite } from '../../core/src/db/sql.ts';
import { manualDemoWorld } from '../src/seed.ts';
import { DEMO_FORMAT, type DemoSeed } from '../src/contract.ts';
export async function generatedSeed(): Promise<DemoSeed> {
    const raw = new DatabaseSync(':memory:'), dir = await mkdtemp(join(tmpdir(), 'aimmo-demo-seed-'));
    try {
        const w = await manualDemoWorld(fromSyncSqlite(raw));
        const file = join(dir, 'seed.sqlite');
        raw.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
        const bytes = Uint8Array.from(await readFile(file));
        return { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), facts: { format: DEMO_FORMAT, invented: true, now: w.now().toISOString(), networkId: w.network.id, agentId: w.alexId, propertyId: w.propertyId, reference: w.reference, sellerId: w.seller, visitId: w.demoVisitId } };
    }
    finally {
        raw.close();
        await rm(dir, { recursive: true, force: true });
    }
}
