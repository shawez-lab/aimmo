/** Défense du seul Worker. La fermeture des navigations et du réseau de sa WebView reste à prouver par NAT05b2. */
export function sealDemoWorkerNetwork(scope: object): void {
    function denied(): never { throw new Error('Réseau fermé dans cette démonstration'); }
    for (const name of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport']) {
        Object.defineProperty(scope, name, { value: denied, writable: false, configurable: false });
    }
    Object.defineProperty(scope, 'fetch', { value: async () => denied(), writable: false, configurable: false });
    Object.defineProperty(scope, 'SharedArrayBuffer', { value: undefined, writable: false, configurable: false });
}
