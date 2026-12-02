import type { SqlDatabase, SqlValue } from '../db/sql.ts';
import { PROJECT_KINDS, type ProjectKind } from '../db/types.ts';
import { normalizePhone } from '../fiche/normalize.ts';
import type { Viewer } from './droits.ts';

export interface ClientSearch { phone?: string; propertyId?: string; projectKind?: ProjectKind; stage?: string }
export interface ClientSummary { id: string; firstName: string | null; lastName: string | null; lastContactAt: string | null }
export interface ClientSearchPage { items: ClientSummary[]; more: boolean }
export const CLIENT_SEARCH_LIMIT = 50;
const FIELDS = new Set(['phone', 'propertyId', 'projectKind', 'stage']);
/** Aucun numéro incomplet, opérateur, champ inconnu ou objet particulier ne devient une requête SQL. */
export function parseClientSearch(raw: unknown): ClientSearch | null {
  if (!raw || typeof raw !== 'object' || Object.getPrototypeOf(raw) !== Object.prototype) return null;
  const input = raw as Record<string, unknown>, keys = Object.keys(input);
  if (!keys.length || keys.some((key) => !FIELDS.has(key))) return null;
  const value: ClientSearch = {};
  if ('phone' in input) {
    if (typeof input.phone !== 'string' || input.phone.length > 40) return null;
    const phone = normalizePhone(input.phone); if (!phone) return null; value.phone = phone;
  }
  if ('propertyId' in input) {
    if (typeof input.propertyId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(input.propertyId)) return null;
    value.propertyId = input.propertyId;
  }
  if ('projectKind' in input) {
    if (typeof input.projectKind !== 'string' || !(PROJECT_KINDS as readonly string[]).includes(input.projectKind)) return null;
    value.projectKind = input.projectKind as ProjectKind;
  }
  if ('stage' in input) {
    if (typeof input.stage !== 'string') return null;
    value.stage = input.stage;
  }
  // Même borne que le corps HTTP : le stockage accepte toute étape littérale, chaîne vide comprise.
  if (new TextEncoder().encode(JSON.stringify(input)).byteLength > 2048) return null;
  return value;
}

/** Même forme entière que isHashedIdentifier, en SQL standard, pour exclure AVANT LIMIT. */
function erased(value: string): string {
  const rest = [...'0123456789abcdef'].reduce((sql, digit) => `replace(${sql}, '${digit}', '')`, `substr(${value}, 9)`);
  return `(length(${value}) = 72 AND substr(${value}, 1, 8) = '#sha256:' AND ${rest} = '')`;
}
/** La fermeture récursive reste dans la base : aucun annuaire de téléphones ou de fiches n'arrive en mémoire. */
export function selectClientSummaries(db: SqlDatabase, viewer: Viewer, filters: ClientSearch): Promise<ClientSummary[]> {
  const params: SqlValue[] = [viewer.networkId, viewer.networkId, viewer.networkId];
  const conditions = ['p.network_id = ?', 'EXISTS (SELECT 1 FROM family f WHERE f.root_id = p.id)'];
  if (viewer.role === 'agent') {
    conditions.push(`EXISTS (SELECT 1 FROM family f JOIN persons m ON m.id = f.member_id WHERE f.root_id = p.id AND m.agent_id = ?)`);
    conditions.push(`NOT EXISTS (SELECT 1 FROM family f JOIN persons m ON m.id = f.member_id WHERE f.root_id = p.id AND m.agent_id IS NOT NULL AND m.agent_id <> ?)`);
    params.push(viewer.userId, viewer.userId);
  }
  conditions.push(`NOT EXISTS (SELECT 1 FROM family f JOIN person_identifiers i ON i.person_id = f.member_id WHERE f.root_id = p.id AND ${erased('i.value')})`);
  conditions.push(`NOT EXISTS (SELECT 1 FROM family f JOIN contact_keys k ON k.person_id = f.member_id WHERE f.root_id = p.id AND ${erased('k.key')})`);
  if (filters.phone) {
    conditions.push("EXISTS (SELECT 1 FROM family f JOIN person_identifiers i ON i.person_id = f.member_id WHERE f.root_id = p.id AND i.network_id = ? AND i.kind IN ('phone', 'whatsapp') AND i.value = ?)");
    params.push(viewer.networkId, filters.phone);
  }
  if (filters.propertyId !== undefined || filters.projectKind !== undefined || filters.stage !== undefined) {
    const project = ['f.root_id = p.id', 'pr.network_id = ?']; params.push(viewer.networkId);
    if (filters.projectKind) { project.push('pr.kind = ?'); params.push(filters.projectKind); }
    if (filters.stage !== undefined) { project.push('pr.stage = ?'); params.push(filters.stage); }
    if (filters.propertyId) {
      project.push(`EXISTS (SELECT 1 FROM project_properties l JOIN properties b ON b.id = l.property_id AND b.network_id = l.network_id WHERE l.project_id = pr.id AND l.network_id = ? AND l.property_id = ?${viewer.role === 'agent' ? " AND (b.agent_id = ? OR b.status IN ('available', 'under_offer'))" : ''})`);
      params.push(viewer.networkId, filters.propertyId); if (viewer.role === 'agent') params.push(viewer.userId);
    }
    conditions.push(`EXISTS (SELECT 1 FROM family f JOIN projects pr ON pr.person_id = f.member_id WHERE ${project.join(' AND ')})`);
  }
  return db.all<ClientSummary>(`WITH RECURSIVE family(root_id, member_id) AS (
    SELECT p.id, p.id FROM persons p WHERE p.network_id = ? AND NOT EXISTS (SELECT 1 FROM person_merges m WHERE m.merged_id = p.id AND m.undone_at IS NULL)
    UNION
    SELECT f.root_id, m.merged_id FROM family f JOIN person_merges m ON m.survivor_id = f.member_id WHERE m.network_id = ? AND m.undone_at IS NULL
  ) SELECT c.* FROM (
      SELECT p.id, p.first_name AS "firstName", p.last_name AS "lastName",
        (SELECT max(m.last_contact_at) FROM family f JOIN persons m ON m.id = f.member_id WHERE f.root_id = p.id) AS "lastContactAt"
      FROM persons p WHERE ${conditions.join(' AND ')}
    ) c ORDER BY CASE WHEN c."lastContactAt" IS NULL THEN 1 ELSE 0 END, c."lastContactAt" DESC, c.id LIMIT ${CLIENT_SEARCH_LIMIT + 1}`, params);
}
