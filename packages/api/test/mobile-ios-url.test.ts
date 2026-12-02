import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const swiftAvailable = spawnSync('swift', ['--version'], { encoding: 'utf8' }).status === 0;

// Foundation normalise la barre finale de URL.path. Exécuter le vrai prédicat Swift du collecteur,
// sans recopier sa logique en JavaScript. Le job iPhone impose ce cas avant les XCUITests.
it.skipIf(!swiftAvailable && process.platform !== 'darwin')('[R201] Foundation admet la racine locale normalisée et refuse les autres origines et préfixes', () => {
  expect(swiftAvailable, 'Swift et Foundation requis sur le job iPhone').toBe(true);
  const scene = readFileSync(new URL('../../mobile/ios/App/App/SceneDelegate.swift', import.meta.url), 'utf8');
  const predicates = [...scene.matchAll(/let local = webView\.url\.map \{ ([^\n]+) \} \?\? false/g)];
  expect(predicates).toHaveLength(1);
  const source = `import Foundation
func local(_ candidate: URL?) -> Bool { candidate.map { ${predicates[0]![1]} } ?? false }
let cases: [(String, Bool)] = [
  ("capacitor://localhost/app/", true),
  ("capacitor://localhost/app", true),
  ("capacitor://localhost/app/reseau.html", true),
  ("capacitor://localhost/application", false),
  ("capacitor://localhost/app-autre", false),
  ("capacitor://localhost/autre/app/", false),
  ("https://localhost/app/", false),
  ("capacitor://tiers.example.test/app/", false)
]
for (index, item) in cases.enumerated() {
  guard local(URL(string: item.0)) == item.1 else { fatalError("R201 URL case " + String(index)) }
}
guard !local(nil) else { fatalError("R201 URL absent") }
print("Foundation: 9 cases passed")
`;
  const result = spawnSync('swift', ['-e', source], { encoding: 'utf8', timeout: 45_000, maxBuffer: 1024 * 1024 });
  expect(result.status, result.stderr?.slice(0, 240) || result.error?.message).toBe(0);
  expect(result.stdout?.trim()).toBe('Foundation: 9 cases passed');
}, 60_000);
