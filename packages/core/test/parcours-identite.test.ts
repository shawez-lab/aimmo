import { expect, it } from 'vitest';
import { fromSyncSqlite } from '../src/db/sql.ts';
import { journeyWorld } from './parcours-complet.ts';
import { describeWithSqlite, openMemoryDatabase } from './sqlite.ts';

describeWithSqlite('NAT05b1 · identité inventée avant création',()=>{
  it('[R13] les options choisissent Camille Exemple et la base injectée avant tout journal, sans changer le défaut',async()=>{
    const raw=openMemoryDatabase();
    try {
      const db=fromSyncSqlite(raw),w=await journeyWorld({database:db,agentIdentity:{firstName:'Camille',lastName:'Exemple'}});
      expect(w.db).toBe(db);
      expect(await db.first('SELECT first_name,last_name FROM agents WHERE id=?',[w.alexId])).toEqual({first_name:'Camille',last_name:'Exemple'});
      expect(JSON.stringify(await w.readEntries())).not.toMatch(/Alex|Parcours|Camille|Exemple/);
      const normal=await journeyWorld();
      expect(await normal.db.first('SELECT first_name,last_name FROM agents WHERE id=?',[normal.alexId])).toEqual({first_name:'Alex',last_name:'Parcours'});
    }finally{raw.close();}
  });
});
