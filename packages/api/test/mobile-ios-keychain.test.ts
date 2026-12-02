import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL('../../../' + name, import.meta.url), 'utf8');
const app = 'packages/mobile/ios/App/';

it('[R16] le parcours de coffre est entièrement DEBUGsimulateur et intercepté avant toute WebView', () => {
  const probe = read(app + 'App/KeychainProbe.swift').trim();
  expect(probe.startsWith('#if DEBUG && targetEnvironment(simulator)')).toBe(true);
  expect(probe.endsWith('#endif')).toBe(true);
  expect(probe).not.toMatch(/WKWebView|CAPBridgeViewController|URLSession|evaluateJavaScript|UserDefaults/);
  const scene = read(app + 'App/SceneDelegate.swift');
  const hook = scene.indexOf('AimmoKeychainProbe.controllerIfNeeded()');
  expect(hook).toBeGreaterThan(0);
  expect(scene.lastIndexOf('#if DEBUG && targetEnvironment(simulator)', hook)).toBeGreaterThan(scene.lastIndexOf('#endif', hook));
  expect(scene.indexOf('#endif', hook)).toBeLessThan(scene.indexOf('window?.rootViewController = AimmoBridgeViewController()'));
  expect(scene.slice(hook, scene.indexOf('#endif', hook))).toContain('return');

});

it('[R13] le vrai rangement est utilisé, les seules sondes Security restent dans une extension de test fermée', () => {
  const probe = read(app + 'App/KeychainProbe.swift');
  expect(probe).toContain('AimmoSessionStore()');
  expect(probe).toContain('store.write('); expect(probe).toContain('store.read()');
  expect(probe).not.toMatch(/SecItemAdd|SecItemUpdate|kSecValueData|CryptoKit|AES|PBKDF/);
  const scene = read(app + 'App/SceneDelegate.swift');
  const extension = scene.indexOf('extension AimmoSessionStore');
  expect(extension).toBeGreaterThan(0);
  expect(scene.lastIndexOf('#if DEBUG && targetEnvironment(simulator)', extension)).toBeGreaterThan(scene.lastIndexOf('#endif', extension));
  expect(scene.slice(extension)).toContain('kSecAttrAccessibleWhenUnlockedThisDeviceOnly');
  expect(scene.slice(extension)).toContain('kSecAttrSynchronizable');
});

it('[R13] le vrai bundle référence la sonde et l’essai conserve sa paire seulement pendant le parcours et son nettoyage', () => {
  const project = read(app + 'App.xcodeproj/project.pbxproj');
  expect(project.match(/KeychainProbe\.swift in Sources/g)?.length).toBe(2);
  const ui = read(app + 'AppUITests/AimmoShellUITests.swift');
  expect(ui).toContain('func testRealKeychainPairSurvivesTerminationAndIsErased()');
  expect(ui).toContain('UUID().uuidString');
  for (const stage of ['write', 'read', 'corrupt', 'erase', 'empty']) expect(ui).toContain('probe("' + stage + '"');
  const pairTest = ui.slice(ui.indexOf('func testRealKeychainPairSurvivesTerminationAndIsErased()'), ui.indexOf('private func launchNativeKeychainProbe'));
  const cleanup = pairTest.indexOf('cleanKeychainAfterTest(app)');
  expect(cleanup).toBeGreaterThan(pairTest.indexOf('let app = XCUIApplication()'));
  expect(cleanup).toBeLessThan(pairTest.indexOf('probe("write"'));
  expect(pairTest).not.toMatch(/defer\s*\{\s*XCTAssertTrue\(probe\("erase"/);
  expect(ui).toContain('XCTAssertFalse(app.webViews.firstMatch.exists');
});

it('[R16] les essais système couvrent interruption, relance sans argument et refus bloquants avec nettoyage XCTest', () => {
  const ui = read(app + 'AppUITests/AimmoShellUITests.swift');
  const launcher = ui.slice(ui.indexOf('private func launchNativeKeychainProbe'), ui.indexOf('private func cleanKeychainAfterTest'));
  expect(launcher).toContain('app.launchArguments = stage.map');
  expect(launcher).toContain('?? []');
  expect(launcher).toContain('app.launchEnvironment = environment');
  expect(launcher).toContain('app.wait(for: .notRunning');
  expect(launcher).toContain('XCTAssertFalse(app.webViews.firstMatch.exists');
  expect(launcher).toContain('XCTAssertEqual(state.label, expected');
  const cleanup = ui.slice(ui.indexOf('private func cleanKeychainAfterTest'), ui.indexOf('func testInterruptedKeychainWriteRecoversWithoutArguments'));
  expect(cleanup).toContain('addTeardownBlock');
  expect(cleanup).toContain('stage: "erase"');
  const interrupted = ui.slice(ui.indexOf('func testInterruptedKeychainWriteRecoversWithoutArguments'), ui.indexOf('func testUnreadableKeychainMarkerBlocksEveryUnflaggedLaunch'));
  expect(interrupted.indexOf('cleanKeychainAfterTest(app)')).toBeLessThan(interrupted.indexOf('stage: "write"'));
  expect(interrupted).toContain('app.terminate()');
  expect(interrupted).toContain('stage: nil, expected: "recover:ok", environment: [:]');
  expect(interrupted).toContain('stage: "empty"');
  const marker = ui.slice(ui.indexOf('func testUnreadableKeychainMarkerBlocksEveryUnflaggedLaunch'), ui.indexOf('func testRejectedKeychainRecoveryStaysNativeUntilPurgeSucceeds'));
  expect(marker).toContain('stage: "corrupt-marker"');
  expect(marker.match(/stage: nil, expected: "échec", environment: \[:\]/g)).toHaveLength(2);
  const keychain = ui.slice(ui.indexOf('func testRejectedKeychainRecoveryStaysNativeUntilPurgeSucceeds'));
  expect(keychain.match(/stage: nil, expected: "échec", environment: refusal/g)).toHaveLength(2);
  expect(keychain).toContain('stage: "read"');
  expect(keychain).toContain('stage: nil, expected: "recover:ok", environment: [:]');
  expect(keychain).toContain('stage: "empty"');
});

it('[R16] un marqueur illisible reste bloquant et le refus Security est fermé dans l’extension DEBUGsimulateur', () => {
  const probe = read(app + 'App/KeychainProbe.swift');
  expect(probe).toContain('if Self.marker() == .unreadable');
  expect(probe).toContain('guard stage == "erase" else { throw failure() }');
  expect(probe).toContain('case "corrupt-marker":');
  expect(probe).toContain('Data([0]).write');
  expect(probe).toContain('ProcessInfo.processInfo.environment["AIMMO_PROBE_REFUSE_KEYCHAIN"] == "1"');
  expect(probe).toContain('try store.refuseProbeUpdate()');
  const scene = read(app + 'App/SceneDelegate.swift');
  const extension = scene.slice(scene.indexOf('extension AimmoSessionStore'));
  expect(extension).toContain('func refuseProbeUpdate() throws');
  expect(extension).toContain('SecItemUpdate(query as CFDictionary');
  expect(extension).toContain('"aimmo-probe-invalid-accessibility"');
  expect(extension).toContain('guard status == errSecSuccess else { throw failure() }');
});


it('[R16] seul Debug sur simulateur retire les deux chargements automatiques du storyboard', () => {
  const ordinary = read(app + 'App/Info.plist');
  const isolated = read(app + 'App/Info.DebugSimulator.plist');
  const withoutAutomaticViews = ordinary
    .replace(/\s*<key>UISceneStoryboardFile<\/key>\s*<string>Main<\/string>/, '')
    .replace(/\s*<key>UIMainStoryboardFile<\/key>\s*<string>Main<\/string>/, '');
  expect(isolated).toBe(withoutAutomaticViews);
  const project = read(app + 'App.xcodeproj/project.pbxproj');
  const configurations = [...project.matchAll(/([A-F0-9]{24}) \/\* (Debug|Release) \*\/ = \{\n[\s\S]*?name = (?:Debug|Release);\n\s*\};/g)]
    .filter((match) => match[0].includes('INFOPLIST_FILE = App/Info.plist;'));
  expect(configurations).toHaveLength(2);
  for (const match of configurations) {
    const override = '"INFOPLIST_FILE[sdk=iphonesimulator*]" = App/Info.DebugSimulator.plist;';
    if (match[2] === 'Debug') expect(match[0]).toContain(override);
    else expect(match[0]).not.toContain(override);
  }
});
