/** Contrat local de NAT05b1 ; aucune route ni surface de production ne l’ouvre. */
export const DEMO_ORIGIN = 'https://demo.aimmo.invalid';
export const DEMO_FORMAT = 'aimmo-demo/1';
export const DEMO_MAX_SEED_BYTES = 16 * 1024 * 1024;
export const DEMO_MAX_REQUEST_BYTES = 1024 * 1024;
export interface DemoFacts {
    format: typeof DEMO_FORMAT;
    invented: true;
    now: string;
    networkId: string;
    agentId: string;
    propertyId: string;
    reference: string;
    sellerId: string;
    visitId: string;
}
export interface DemoSeed {
    bytes: Uint8Array<ArrayBuffer>;
    facts: DemoFacts;
    sha256: string;
}
export interface DemoAccess {
    generation: string;
    token: string;
    facts: DemoFacts;
}
export type DemoCommand = {
    type: 'start' | 'reset' | 'close';
} | {
    type: 'request';
    generation: string;
    url: string;
    method: string;
    headers?: [
        string,
        string
    ][];
    body?: ArrayBuffer;
};
export type DemoAnswer = {
    kind: 'ready';
    access: DemoAccess;
} | {
    kind: 'closed';
} | {
    kind: 'response';
    status: number;
    headers: [
        string,
        string
    ][];
    body: ArrayBuffer;
} | {
    kind: 'refused';
    code: 'invalid' | 'closed' | 'stale' | 'unavailable';
    message: string;
};
