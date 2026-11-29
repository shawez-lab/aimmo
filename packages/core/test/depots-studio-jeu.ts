import { appendEvent } from '../src/journal/journal.ts';
import type { JournalStore } from '../src/journal/types.ts';

/** Faits de dépôt inventés pour les tests métier sans stockage binaire. Les essais d'intégration déposent les vrais octets. */
export async function inventedStudioDeposit(journal: JournalStore, propertyId: string, ref: string, sha256: string, kind: 'original' | 'photo', now: () => Date): Promise<void> {
  await appendEvent(journal, { type: 'studio.depot', actor: 'systeme:essai', subject: `property:${propertyId}`, data: { rule: 'R130', kind, ref, size: 500, sha256, ...(kind === 'photo' ? { publicImage: { contentType: 'image/jpeg', width: 16, height: 12 } } : {}) } }, now);
}
