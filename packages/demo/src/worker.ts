import { DemoEngine, demoRefusal } from './engine.ts';
import { DEMO_MAX_SEED_BYTES, type DemoAnswer, type DemoCommand, type DemoFacts } from './contract.ts';
import type { DemoDatabase } from './sqlite.ts';
export interface DemoPort {
    onmessage: ((event: {
        data: unknown;
    }) => void) | null;
    postMessage(message: {
        id: number | null;
        answer: DemoAnswer;
    }): void;
}
export interface DemoExpected {
    seedSha256: string;
    wasmSha256: string;
    facts: DemoFacts;
}
export type DemoWasmLoader = (wasm: Uint8Array<ArrayBuffer>) => Promise<(seed: Uint8Array<ArrayBuffer>) => DemoDatabase>;
const sha = async (bytes: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
/** L’hôte fournit les seuls assets emballés ; leurs empreintes attendues viennent du build, jamais du message reçu. */
export function attachDemoWorker(port: DemoPort, expected: DemoExpected, load: DemoWasmLoader): void {
    let engine: DemoEngine | null = null, tail = Promise.resolve(), stopped = false;
    port.onmessage = ({ data }) => {
        tail = tail.then(async () => {
            let id: number | null = null;
            try {
                if (!data || typeof data !== 'object')
                    throw Error('Message invalide');
                const value = data as {
                    id?: unknown;
                    type?: unknown;
                    seed?: unknown;
                    wasm?: unknown;
                    command?: DemoCommand;
                };
                if (!Number.isSafeInteger(value.id) || (value.id as number) < 1)
                    throw Error('Identifiant invalide');
                id = value.id as number;
                if (stopped) {
                    port.postMessage({ id, answer: value.type === 'command' && value.command?.type === 'close' ? { kind: 'closed' } : demoRefusal('closed') });
                    return;
                }
                if (value.type === 'boot') {
                    if (engine || !(value.seed instanceof ArrayBuffer) || !(value.wasm instanceof ArrayBuffer) || value.seed.byteLength > DEMO_MAX_SEED_BYTES || value.wasm.byteLength > 8 * 1024 * 1024 || await sha(value.seed) !== expected.seedSha256 || await sha(value.wasm) !== expected.wasmSha256) {
                        port.postMessage({ id, answer: demoRefusal('invalid') });
                        return;
                    }
                    const open = await load(new Uint8Array(value.wasm));
                    engine = new DemoEngine({ bytes: new Uint8Array(value.seed), sha256: expected.seedSha256, facts: expected.facts }, open);
                    port.postMessage({ id, answer: await engine.dispatch({ type: 'start' }) });
                    return;
                }
                if (value.type !== 'command' || !value.command) {
                    port.postMessage({ id, answer: demoRefusal('invalid') });
                    return;
                }
                if (value.command.type === 'close')
                    stopped = true;
                port.postMessage({ id, answer: engine ? await engine.dispatch(value.command) : value.command.type === 'close' ? { kind: 'closed' } : demoRefusal('closed') });
            }
            catch {
                port.postMessage({ id, answer: demoRefusal('unavailable') });
            }
        });
    };
}
