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
  expect(ui).toMatch(/defer\s*\{[\s\S]*?probe\("erase"/);
  expect(ui).toContain('XCTAssertFalse(app.webViews.firstMatch.exists');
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
