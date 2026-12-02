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
};
