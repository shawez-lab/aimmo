/** Adaptateur de la fabrique compilée pour Node : aucun import de Vitest hors de ses essais. */
import { DatabaseSync } from 'node:sqlite';
export const sqlite = { DatabaseSync };
export const sqliteRequired = true;
export function openMemoryDatabase() { return new DatabaseSync(':memory:'); }
export function describeWithSqlite(): never { throw new Error('Un groupe de tests ne fait pas partie du générateur'); }
