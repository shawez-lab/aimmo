import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { LOGO_SVG } from '@aimmo/core';
import { assetSources, generateNativeAssets } from '../../mobile/src/assets.ts';

describe('NAT04 · les ressources natives issues du dessin DS016', () => {
  it('[R201] les ressources versionnées restent liées au dessin et à leur manifeste', async () => {
    const root = fileURLToPath(new URL('../../mobile/', import.meta.url));
    const manifest = JSON.parse(await readFile(join(root, 'assets/generated/manifest.json'), 'utf8'));
    expect(manifest.sourceSha256).toBe(createHash('sha256').update(JSON.stringify(assetSources)).digest('hex'));
    for (const file of manifest.files as Array<{ path: string; sha256: string }>) {
      const bytes = await readFile(join(root, file.path));
      expect(createHash('sha256').update(bytes).digest('hex'), file.path).toBe(file.sha256);
    }
    await expect(readFile(join(root, 'android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('[R201] reprend le même monogramme et laisse les masques aux systèmes', () => {
    const path = /data-monogram="passage"[^>]*d="([^"]+)"/.exec(LOGO_SVG)?.[1];
    expect(path).toBeTruthy();
    for (const svg of [assetSources.icon, assetSources.darkIcon, assetSources.foreground]) {
      expect(svg).toContain(`d="${path}"`);
      expect(svg).not.toMatch(/<text|<image|href=|<script|<mask|clipPath|rx=/);
    }
    expect(assetSources.foreground).toContain('viewBox="0 0 108 108"');
    expect(assetSources.safeZone).toEqual({ canvas: 108, x: 21, y: 21, width: 66, height: 66 });
  });

  it('[R201] garde réellement le dessin Android dans la zone sûre et assez grand', async () => {
    const image = await sharp(Buffer.from(assetSources.foreground)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const xs: number[] = [], ys: number[] = [];
    for (let y = 0; y < image.info.height; y++) for (let x = 0; x < image.info.width; x++) {
      if (image.data[(y * image.info.width + x) * 4 + 3]! > 0) { xs.push(x); ys.push(y); }
    }
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(21);
    expect(Math.max(...xs)).toBeLessThan(87);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(21);
    expect(Math.max(...ys)).toBeLessThan(87);
    expect(Math.max(...xs) - Math.min(...xs) + 1).toBeGreaterThanOrEqual(48);
  });

  it('[R201] produit les dimensions et canaux demandés, avec les variantes et un manifeste stable', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aimmo-assets-'));
    try {
      const legacy = join(dir, 'ios/App/App/Assets.xcassets/AppIcon.appiconset');
      await mkdir(legacy, { recursive: true });
      await writeFile(join(legacy, 'AppIcon-512@2x.png'), 'gabarit');
      await writeFile(join(legacy, 'a-conserver.txt'), 'note inventée');
      const manifest = await generateNativeAssets(dir);
      expect(manifest.files.length).toBeGreaterThan(25);
      const appStore = join(dir, 'assets/generated/stores/app-store-1024.png');
      expect(await sharp(appStore).metadata()).toMatchObject({ width: 1024, height: 1024, hasAlpha: false });
      expect(await sharp(join(dir, 'assets/generated/stores/google-play-512.png')).metadata()).toMatchObject({ width: 512, height: 512, channels: 4 });
      expect(await sharp(join(dir, 'assets/generated/stores/google-play-feature-1024x500.png')).metadata()).toMatchObject({ width: 1024, height: 500, hasAlpha: false });
      for (const [density, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]] as const) {
        const file = join(dir, `android/app/src/main/res/mipmap-${density}/ic_launcher.png`);
        expect(await sharp(file).metadata(), density).toMatchObject({ width: size, height: size, hasAlpha: false });
      }
      const icons = JSON.parse(await readFile(join(dir, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/Contents.json'), 'utf8'));
      expect(icons.images.filter((x: any) => x.appearances).map((x: any) => x.appearances[0].value)).toEqual(['dark', 'tinted']);
      // Le catalogue est le contrat Xcode : chaque PNG doit en réaliser la taille physique et rester opaque.
      expect(icons.images).toHaveLength(11);
      for (const icon of icons.images as Array<{ filename: string; size: string; scale?: string }>) {
        const points = /^(\d+)x\1$/.exec(icon.size);
        expect(points, icon.filename).not.toBeNull();
        expect(icon.scale ?? '1x', icon.filename).toMatch(/^[123]x$/);
        const size = Number(points![1]) * Number((icon.scale ?? '1x').slice(0, -1));
        expect(await sharp(join(legacy, icon.filename)).metadata(), icon.filename).toMatchObject({ format: 'png', width: size, height: size, hasAlpha: false });
      }

      const adaptive = await readFile(join(dir, 'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml'), 'utf8');
      expect(adaptive).toContain('<monochrome');
      expect(adaptive).toContain('@drawable/ic_launcher_foreground');
      const dark = await readFile(join(dir, 'android/app/src/main/res/values-night/aimmo-assets.xml'), 'utf8');
      expect(dark).toContain('aimmo_launch_background');
      const storyboard = await readFile(join(dir, 'ios/App/App/Base.lproj/LaunchScreen.storyboard'), 'utf8');
      expect(storyboard).toContain('name="LaunchBackground"');
      expect(storyboard).toContain('contentMode="scaleAspectFit"');
      await expect(readFile(join(legacy, 'AppIcon-512@2x.png'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await readFile(join(legacy, 'a-conserver.txt'), 'utf8')).toBe('note inventée');
      expect(await generateNativeAssets(dir)).toEqual(manifest);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
