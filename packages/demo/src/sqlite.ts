import type { Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { fromSyncSqlite, type SqlDatabase, type SqlValue } from '../../core/src/db/sql.ts';
export interface DemoDatabase {
    db: SqlDatabase;
    close(): void;
}
/** Ferme également les VFS compilés que la configuration de démarrage ne retire pas. */
export function disablePersistentVfs(sqlite: Sqlite3Static): void {
    if (Object.prototype.toString.call(sqlite.wasm.heap8u().buffer) !== '[object ArrayBuffer]') {
        throw new Error('Mémoire partagée interdite dans la démonstration');
    }
    for (const name of ['kvvfs', 'opfs', 'opfs-sahpool', 'opfs-wl']) {
        const pointer = sqlite.capi.sqlite3_vfs_find(name);
        if (pointer && sqlite.capi.sqlite3_vfs_unregister(pointer) !== 0)
            throw new Error('Stockage persistant non fermé');
        if (sqlite.capi.sqlite3_vfs_find(name))
            throw new Error('Stockage persistant encore présent');
    }
}
/** Désérialise seulement en mémoire ; aucun VFS persistant n’est choisi. Le buffer est détenu par SQLite jusqu’à close. */
export function sqliteMemory(sqlite: Sqlite3Static, bytes: Uint8Array<ArrayBuffer>): DemoDatabase {
    const database = new sqlite.oo1.DB(':memory:', 'c');
    try {
        const padded = new Uint8Array(bytes.length + 20);
        padded.set(bytes);
        const pointer = sqlite.wasm.allocFromTypedArray(padded);
        database.checkRc(sqlite.capi.sqlite3_deserialize(database.pointer!, 'main', pointer, bytes.length, padded.length, sqlite.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite.capi.SQLITE_DESERIALIZE_RESIZEABLE));
        const db = fromSyncSqlite({ exec(sql) { database.exec(sql); }, prepare(sql) {
                return {
                    run(...bind: SqlValue[]) { database.exec({ sql, bind }); return { changes: database.changes() }; },
                    all(...bind: SqlValue[]) { return database.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' }); },
                    get(...bind: SqlValue[]) { return database.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' })[0]; },
                };
            } });
        return { db, close() { database.close(); } };
    }
    catch (error) {
        database.close();
        throw error;
    }
}
