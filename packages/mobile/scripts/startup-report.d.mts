export const STARTUP_GZIP_BUDGET: 49152;
export interface SourceMeasure { bytes: number; gzipBytes: number; sha256: string }
export interface StartupReport {
  format: number; platform: 'android' | 'ios'; scenario: string; sdkVersion: string; gzipLevel: 9; measurement: string;
  webCatalogue: { files: Array<SourceMeasure & { path: string }>; gzipBytes: number };
  nativeServed: { files: Array<SourceMeasure & { path: string }>; gzipBytes: number };
  injected: { files: Array<SourceMeasure & { index: number; kind: string }>; alreadyInHtml: boolean; standaloneGzipBytes: number };
  observedRequests: number; observedCodePaths: string[]; pluginNames: string[];
  nativeTotalGzipBytes: number; budgetGzipBytes: number; withinBudget: boolean;
}
export function makeStartupReport(source: unknown): StartupReport;
