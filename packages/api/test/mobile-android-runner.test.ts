import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('NAT01 · le lanceur utilise le SDK installé même quand adb est absent du PATH', () => {
  const workflow = readFileSync(new URL('../../../.github/workflows/mobile.yml', import.meta.url), 'utf8');
  const wait = workflow.match(/(?:"[^"\n]*\/adb"|adb) wait-for-device/)![0];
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

it('NAT01 · un émulateur qui ne fournit aucun appareil arrête l’étape et montre son diagnostic', () => {
  const workflow = readFileSync(new URL('../../../.github/workflows/mobile.yml', import.meta.url), 'utf8');
  const failure = workflow.match(/if ! timeout 120 [\s\S]*?\n\s*fi/)![0];
  const directory = mkdtempSync(join(tmpdir(), 'aimmo emulator absent '));
  try {
    mkdirSync(join(directory, 'platform-tools')); mkdirSync(join(directory, 'bin'));
    writeFileSync(join(directory, 'platform-tools/adb'), '#!/bin/sh\nexit 7\n', { mode: 0o755 });
    // Le minuteur réel est fourni par Ubuntu. Ce double ne fait attendre personne : il simule son échec de commande.
    writeFileSync(join(directory, 'bin/timeout'), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });
    writeFileSync(join(directory, 'aimmo-emulator.log'), 'fixture-emulator-unavailable\n');
    const result = spawnSync('/bin/bash', ['-e', '-c', failure], { encoding: 'utf8', env: { ANDROID_HOME: directory, RUNNER_TEMP: directory, PATH: join(directory, 'bin') + ':/usr/bin:/bin' } });
    expect(result.status).toBe(1); expect(result.stdout).toBe('fixture-emulator-unavailable\n');
    expect(workflow).toContain('path: ${{ runner.temp }}/aimmo-emulator.log');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
