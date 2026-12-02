export interface IOSUITestOptions {
  root?: string;
  run?: (command: string, args: readonly string[], options?: { capture?: boolean }) => string;
  nonce?: () => string;
}
export function runIOSUITests(options?: IOSUITestOptions): {
  simulatorId: string;
  model: string;
  runtime: string;
  resultBundle: string;
  startupReport: string;
  startupDiagnostic: string;
};
export function collectIOSStartupReport(root: string, simulatorId: string, run: NonNullable<IOSUITestOptions['run']>): string;
export function collectIOSStartupDiagnostic(root: string, simulatorId: string, run: NonNullable<IOSUITestOptions['run']>): string;
