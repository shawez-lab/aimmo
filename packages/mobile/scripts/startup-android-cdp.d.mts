export interface CdpScript { source: string; scriptId: string; capture: string }
export interface CdpClient { onParsed(callback: (value: any) => void): void; send(method: string, params?: any): Promise<any> }
export function checkedTarget(values: unknown, port: number): string;
export function collectSdkInjection(client: CdpClient): Promise<CdpScript>;
export function mergeAndroidInjection<T extends { injected: any[] }>(input: T, script: CdpScript): T;
export function captureFromSocket(endpoint: string): Promise<CdpScript>;
