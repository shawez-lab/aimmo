export type SessionSlot = 'primary' | 'management';
export interface SessionValues { primary: string | null; management: string | null }
export interface SessionBackend { read(): Promise<unknown>; write(values: SessionValues): Promise<void> }
export interface LegacyStorage { getItem(key: string): string | null; removeItem(key: string): void }
export interface NativeSession {
  readonly ready: Promise<void>;
  get(slot: SessionSlot): string | null;
  set(slot: SessionSlot, value: string): Promise<void>;
  replace(values: SessionValues): Promise<void>;
  forget(refused?: string): Promise<void>;
  launchId(): string;
}
const unavailable = () => new Error('connexion_indisponible');
const slots: readonly SessionSlot[] = ['primary', 'management'];
const names: Readonly<Record<SessionSlot, string>> = { primary: 'aimmo.cle', management: 'aimmo.cle.direction' };
const empty = (): SessionValues => ({ primary: null, management: null });
function token(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || value.length < 32 || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) throw unavailable();
  return value;
}

/** Le cache ne rend que des écritures confirmées par le rangement natif. Aucune clé ne revient dans localStorage. */
export function createNativeSession(backend: SessionBackend, legacy?: LegacyStorage): NativeSession {
  let values = empty(), loaded = false, launch = '', generation = 0, clearAll = false;
  const blocked = new Set<string>();
  const ready = (async () => {
    const raw = await backend.read();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw unavailable();
    const read = raw as Record<string, unknown>;
    if (typeof read.initialized !== 'boolean' || typeof read.launchId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(read.launchId)) throw unavailable();
    const kept: SessionValues = { primary: token(read.primary), management: token(read.management) };
    if (!read.initialized) {
      for (const slot of slots) kept[slot] = token(legacy?.getItem(names[slot]) ?? null);
      // Même vide, ce premier rangement marque la migration comme faite : une ancienne valeur ne renaît plus.
      await backend.write(kept);
    }
    for (const slot of slots) legacy?.removeItem(names[slot]);
    values = kept;
    launch = read.launchId;
    loaded = true;
  })().catch(() => { throw unavailable(); });
  // La promesse publique garde son refus ; cette queue absorbe seulement le refus pour autoriser une tentative suivante.
  let tail: Promise<unknown> = ready.catch(() => {});
  const visible = (): SessionValues => ({
    primary: clearAll || (values.primary && blocked.has(values.primary)) ? null : values.primary,
    management: clearAll || (values.management && blocked.has(values.management)) ? null : values.management,
  });
  const enqueue = (run: () => Promise<void>): Promise<void> => {
    const result = tail.then(async () => { await ready; await run(); }).catch(() => { throw unavailable(); });
    tail = result.catch(() => {});
    return result;
  };
  const validSlot = (slot: SessionSlot) => { if (!slots.includes(slot)) throw unavailable(); };
  return Object.freeze({
    ready,
    get(slot: SessionSlot) { validSlot(slot); if (!loaded) throw unavailable(); return visible()[slot]; },
    launchId() { if (!loaded) throw unavailable(); return launch; },
    async set(slot: SessionSlot, value: string) {
      validSlot(slot);
      const kept = token(value);
      if (kept === null) return Promise.reject(unavailable());
      const mine = generation;
      return enqueue(async () => {
        if (mine !== generation) throw unavailable();
        const next = visible();
        next[slot] = kept;
        await backend.write(next);
        // Une sortie peut arriver pendant l'écriture : la valeur ne reconnecte alors personne.
        if (mine !== generation) throw unavailable();
        values = next;
        clearAll = false;
        if (kept) blocked.delete(kept);
      });
    },
    async replace(nextValues: SessionValues) {
      const next = { primary: token(nextValues.primary), management: token(nextValues.management) };
      const mine = generation;
      return enqueue(async () => {
        if (mine !== generation) throw unavailable();
        await backend.write(next);
        if (mine !== generation) throw unavailable();
        values = next;
        clearAll = false;
        blocked.clear();
      });
    },
    forget(refused?: string) {
      generation++;
      if (refused === undefined) clearAll = true; else blocked.add(refused);
      return enqueue(async () => {
        const next = visible();
        await backend.write(next);
        values = next;
      });
    },
  });
}
