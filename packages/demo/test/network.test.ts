import { expect, it, vi } from 'vitest';
import { sealDemoWorkerNetwork } from '../src/network.ts';
it('[R26] NAT05b1 · aucune primitive réseau ne rejoint l’hôte et le verrou ne peut pas être remplacé', async () => {
    const transport = vi.fn();
    const scope: Record<string, unknown> = { fetch: transport, XMLHttpRequest: transport, WebSocket: transport, EventSource: transport, WebTransport: transport, SharedArrayBuffer };
    const unrelatedStorage = { draft: 'brouillon inventé conservé' };
    sealDemoWorkerNetwork(scope);
    await expect((scope.fetch as typeof fetch)('https://elsewhere.example.test/')).rejects.toThrow('Réseau fermé');
    for (const name of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport']) {
        expect(() => new (scope[name] as new () => object)()).toThrow('Réseau fermé');
        expect(Object.getOwnPropertyDescriptor(scope, name)).toMatchObject({ configurable: false, writable: false });
    }
    expect(scope.SharedArrayBuffer).toBeUndefined();
    expect(Reflect.set(scope, 'fetch', transport)).toBe(false);
    expect(transport).not.toHaveBeenCalled();
    expect(unrelatedStorage).toEqual({ draft: 'brouillon inventé conservé' });
});
