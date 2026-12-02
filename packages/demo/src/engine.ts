import { handleRequest, type ApiConfig } from '../../api/src/app.ts';
import { sha256Hex } from '../../api/src/index.ts';
import { DEMO_FORMAT, DEMO_MAX_REQUEST_BYTES, DEMO_MAX_SEED_BYTES, DEMO_ORIGIN, type DemoAccess, type DemoAnswer, type DemoCommand, type DemoFacts, type DemoSeed } from './contract.ts';
import type { DemoDatabase } from './sqlite.ts';
type OpenMemory = (bytes: Uint8Array<ArrayBuffer>) => Promise<DemoDatabase> | DemoDatabase;
interface Session {
    database: DemoDatabase;
    access: DemoAccess;
    config: ApiConfig;
}
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const factsValid = (f: DemoFacts): boolean => f?.format === DEMO_FORMAT && f.invented === true && [f.networkId, f.agentId, f.propertyId, f.reference, f.sellerId, f.visitId].every(x => typeof x === 'string' && ID.test(x)) && typeof f.now === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(f.now) && Number.isFinite(Date.parse(f.now)) && new Date(f.now).toISOString() === f.now;
export const demoRefusal = (code: 'invalid' | 'closed' | 'stale' | 'unavailable'): DemoAnswer => ({ kind: 'refused', code, message: { invalid: 'Cette demande ne peut pas être ouverte dans la démonstration.', closed: 'La démonstration est fermée. Ouvrez une nouvelle séance.', stale: 'La démonstration a été remise à zéro. Relisez cet écran.', unavailable: 'La démonstration est indisponible. Fermez-la puis réessayez.' }[code] });
const refuse = demoRefusal;
const offline = async (): Promise<never> => { throw new Error('Source extérieure absente de cette démonstration'); };
/** Moteur du Worker uniquement : file unique pour requête, reset et fermeture. Aucun accès à un stockage de fenêtre. */
export class DemoEngine {
    private readonly seed: DemoSeed;
    private session: Session | null = null;
    private closed = false;
    private tail: Promise<void> = Promise.resolve();
    constructor(seed: DemoSeed, private readonly openMemory: OpenMemory) {
        this.seed = { bytes: seed.bytes.slice(), facts: Object.freeze({ ...seed.facts }), sha256: seed.sha256 };
    }
    dispatch(command: DemoCommand): Promise<DemoAnswer> {
        const work = this.tail.then(() => this.perform(command));
        this.tail = work.then(() => undefined, () => undefined);
        return work;
    }
    private async start(): Promise<DemoAnswer> {
        if (!factsValid(this.seed.facts) || this.seed.bytes.length < 100 || this.seed.bytes.length > DEMO_MAX_SEED_BYTES || new TextDecoder().decode(this.seed.bytes.subarray(0, 16)) !== 'SQLite format 3\0' || !this.seed.sha256.match(/^[a-f0-9]{64}$/))
            return refuse('invalid');
        const actual = [...new Uint8Array(await crypto.subtle.digest('SHA-256', this.seed.bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
        if (actual !== this.seed.sha256)
            return refuse('invalid');
        const database = await this.openMemory(this.seed.bytes.slice());
        try {
            const facts = this.seed.facts;
            if (!await database.db.first("SELECT id FROM agents WHERE id=? AND network_id=? AND status='active'", [facts.agentId, facts.networkId]))
                throw Error('Agent inventé absent');
            const token = crypto.randomUUID() + crypto.randomUUID(), access = { generation: crypto.randomUUID(), token, facts: { ...facts } };
            const config: ApiConfig = { db: database.db, apiKeys: JSON.stringify([{ sha256: await sha256Hex(token), role: 'agent', userId: facts.agentId, networkId: facts.networkId }]), mode: 'essai', now: () => new Date(facts.now), fetchPublicData: offline, captationRollout: { open: false, connected: [] }, automationRolloutOpen: false };
            this.session = { database, access, config };
            return { kind: 'ready', access: { ...access, facts: { ...facts } } };
        }
        catch (error) {
            database.close();
            throw error;
        }
    }
    private async perform(command: DemoCommand): Promise<DemoAnswer> {
        try {
            if (!command || typeof command !== 'object')
                return refuse('invalid');
            if (command.type === 'close') {
                this.closed = true;
                const old = this.session;
                this.session = null;
                if (old) {
                    old.config.apiKeys = undefined;
                    old.database.close();
                }
                return { kind: 'closed' };
            }
            if (this.closed)
                return refuse('closed');
            if (command.type === 'reset') {
                const old = this.session;
                this.session = null;
                if (old) {
                    old.config.apiKeys = undefined;
                    old.database.close();
                }
                return await this.start();
            }
            if (command.type === 'start')
                return this.session ? refuse('invalid') : await this.start();
            if (command.type !== 'request')
                return refuse('invalid');
            const state = this.session;
            if (!state)
                return refuse('closed');
            if (command.generation !== state.access.generation)
                return refuse('stale');
            if (!['GET', 'HEAD', 'POST'].includes(command.method) || typeof command.url !== 'string' || command.url.length > 4096)
                return refuse('invalid');
            const url = new URL(command.url);
            if (url.origin !== DEMO_ORIGIN || url.username || url.password || url.hash || !(url.pathname.startsWith('/v1/') || url.pathname.startsWith('/app/') || url.pathname.startsWith('/medias/') || url.pathname.startsWith('/certificat-photo/')))
                return refuse('invalid');
            if (command.body !== undefined && (!(command.body instanceof ArrayBuffer) || command.body.byteLength > DEMO_MAX_REQUEST_BYTES || command.method !== 'POST'))
                return refuse('invalid');
            const headers = new Headers(command.headers);
            for (const name of headers.keys())
                if (!['authorization', 'content-type', 'x-aimmo-sha256'].includes(name))
                    return refuse('invalid');
            const response = await handleRequest(new Request(url, { method: command.method, headers, ...(command.body === undefined ? {} : { body: command.body }) }), state.config);
            return { kind: 'response', status: response.status, headers: [...response.headers], body: await response.arrayBuffer() };
        }
        catch {
            return refuse('unavailable');
        }
    }
}
