import type { SqlDatabase } from '../db/sql.ts';
import { DEPOSIT_MAX_BYTES } from './depot.ts';

export interface FileDepositProof {
  kind: 'original' | 'photo';
  ref: string;
  sha256: string;
  size: number;
  publicImage?: { contentType: string; width: number; height: number };
}

/** Le journal est en ajout seul. Ses données sont écrites avec JSON.stringify par SqlJournalStore.
 * Le sujet indexé borne au bien autorisé, le fragment échappé borne à une référence ; le JSON est ensuite revérifié.
 */
export async function fileDepositProof(db: SqlDatabase, propertyId: string, ref: string, kind: 'original' | 'photo'): Promise<FileDepositProof | null> {
  const fragment = JSON.stringify({ ref }).slice(1, -1).replace(/[!_%]/g, (c) => `!${c}`);
  const row = await db.first<{ data: string }>("SELECT data FROM journal WHERE subject = ? AND type = 'studio.depot' AND data LIKE ? ESCAPE '!' ORDER BY seq DESC LIMIT 1", [`property:${propertyId}`, `%${fragment}%`]);
  if (!row) return null;
  let data: unknown; try { data = JSON.parse(row.data); } catch { return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const value = data as Partial<FileDepositProof>;
  if (value.ref !== ref || value.kind !== kind || typeof value.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(value.sha256) || !Number.isSafeInteger(value.size) || value.size! < 1 || value.size! > DEPOSIT_MAX_BYTES[kind]) return null;
  const image = value.publicImage;
  if (image && (typeof image !== 'object' || typeof image.contentType !== 'string' || !Number.isSafeInteger(image.width) || image.width < 1 || image.width > 65_535 || !Number.isSafeInteger(image.height) || image.height < 1 || image.height > 65_535)) return null;
  return { kind, ref, sha256: value.sha256, size: value.size!, ...(image ? { publicImage: { contentType: image.contentType, width: image.width, height: image.height } } : {}) };
}
