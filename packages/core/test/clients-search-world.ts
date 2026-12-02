import { Acces, FicheClient, FicheUnique, SqlJournalStore, applyMigrations, fromSyncSqlite, type Viewer } from '../src/index.ts';
import { loadMigrations } from './migrations.ts';
import { openMemoryDatabase } from './sqlite.ts';

/** Chaque nom, numéro, réseau, bien et projet de ce monde est inventé. */
export async function clientSearchWorld() {
  const raw = openMemoryDatabase(), db = fromSyncSqlite(raw), now = () => new Date('2026-11-02T10:00:00.000Z');
  await applyMigrations(db, loadMigrations());
  const fiches = new FicheClient(db, { now }), unique = new FicheUnique(db, fiches, { now }), journal = new SqlJournalStore(db);
  const n = (await fiches.createNetwork('Réseau recherche inventé')).id, other = (await fiches.createNetwork('Autre réseau inventé')).id;
  const a = (await fiches.createAgent({ networkId: n, firstName: 'Agent', lastName: 'Recherche inventée' })).id;
  const b = (await fiches.createAgent({ networkId: n, firstName: 'Autre', lastName: 'Agent inventé' })).id;
  const c = (await fiches.createAgent({ networkId: other, firstName: 'Agent', lastName: 'Réseau distant inventé' })).id;
  const person = async (networkId = n, agentId: string | null = a, name = 'CamilleRechercheInventee') => fiches.createPerson({ networkId, agentId, firstName: name, lastName: 'ExempleInventé' });
  const mine = (await person()).id, theirs = (await person(n, b, 'AutreClientInvente')).id, foreign = (await person(other, c, 'ClientAutreReseauInvente')).id;
  for (const [personId, networkId, agentId] of [[mine, n, a], [theirs, n, b], [foreign, other, c]] as const) await unique.addIdentifier({ personId: personId!, networkId: networkId!, agentId, kind: 'phone', value: '06 00 00 00 01' });
  const property = (await fiches.createProperty({ networkId: n, agentId: a, reference: 'REF-RECHERCHE-INVENTEE', kind: 'home', status: 'available' })).id;
  const project = async (personId: string, kind: 'sell' | 'buy' = 'sell', stage = 'new', agentId = a) => fiches.createProject({ networkId: n, agentId, personId, kind, stage });
  const sale = (await project(mine)).id;
  await fiches.linkProjectProperty({ networkId: n, agentId: a, projectId: sale, propertyId: property, role: 'owned' });
  const otherProject = (await project(theirs, 'buy', 'new', b)).id;
  await fiches.linkProjectProperty({ networkId: n, agentId: b, projectId: otherProject, propertyId: property, role: 'interested' });
  const viewer: Viewer = { role: 'agent', networkId: n, userId: a };
  const acces = new Acces(db, fiches, unique, journal, { now });
  return { raw, db, now, fiches, unique, journal, acces, n, other, a, b, c, mine, theirs, foreign, property, sale, viewer, person, project };
}
