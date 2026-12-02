import { expect, it, vi } from 'vitest';
import { attachDemoWorker, type DemoPort } from '../src/worker.ts';
import type { DemoAnswer, DemoFacts } from '../src/contract.ts';
it('[R26] NAT05b1 · fermer avant le chargement est terminal et ne charge jamais SQLite', async () => {
    const answers: DemoAnswer[] = [], load = vi.fn();
    const port: DemoPort = { onmessage: null, postMessage: ({ answer }) => answers.push(answer) };
    const facts: DemoFacts = { format: 'aimmo-demo/1', invented: true, now: '2027-01-01T09:00:00.000Z', networkId: 'reseau', agentId: 'agent', propertyId: 'bien', reference: 'B-1', sellerId: 'vendeur', visitId: 'visite' };
    attachDemoWorker(port, { facts, seedSha256: '0'.repeat(64), wasmSha256: '0'.repeat(64) }, load);
    port.onmessage!({ data: { id: 1, type: 'command', command: { type: 'close' } } });
    port.onmessage!({ data: { id: 2, type: 'boot', seed: new ArrayBuffer(0), wasm: new ArrayBuffer(0) } });
    port.onmessage!({ data: { id: 3, type: 'command', command: { type: 'reset' } } });
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    expect(answers).toMatchObject([{ kind: 'closed' }, { kind: 'refused', code: 'closed' }, { kind: 'refused', code: 'closed' }]);
    expect(load).not.toHaveBeenCalled();
});
