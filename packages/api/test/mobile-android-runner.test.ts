import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('NAT01 · le lanceur utilise le SDK installé même quand adb est absent du PATH', () => {
  const workflow = readFileSync(new URL('../../../.github/workflows/mobile.yml', import.meta.url), 'utf8');
  const wait = workflow.split('\n').find((line) => line.trim().endsWith('adb wait-for-device') || line.trim().endsWith('adb" wait-for-device'))!.trim();
  const boot = workflow.match(/\$\(([^\n]+?) shell getprop sys\.boot_completed/)!;
  const directory = mkdtempSync(join(tmpdir(), 'aimmo android sdk '));
  try {
    mkdirSync(join(directory, 'platform-tools'));
    writeFileSync(join(directory, 'platform-tools/adb'), '#!/bin/sh\ncase "$1" in wait-for-device) exit 0;; shell) printf "1\\n";; *) exit 2;; esac\n', { mode: 0o755 });
    const result = spawnSync('/bin/bash', ['-e', '-c', wait + '\n' + boot[1] + ' shell getprop sys.boot_completed'], { encoding: 'utf8', env: { ANDROID_HOME: directory, PATH: '/path-without-adb' } });
    expect(result.stderr).toBe(''); expect(result.status).toBe(0); expect(result.stdout.trim()).toBe('1');
    expect(workflow.indexOf('assembleDebugAndroidTest')).toBeLessThan(workflow.indexOf('emulator\" -avd'));
    expect(workflow).toContain('sh gradlew --no-daemon :app:assembleDebugAndroidTest');
    expect(workflow).toContain('sh gradlew --no-daemon :app:connectedDebugAndroidTest');
    expect(workflow).toMatch(/sdkmanager"[^\n]*'platform-tools'/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
