import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { LOGO_SVG, PALETTE } from '../../core/src/design/systeme.ts';

const monogram = /data-monogram="passage"[^>]*d="([^"]+)"/.exec(LOGO_SVG)?.[1];
if (!monogram) throw new Error('Le monogramme DS016 doit être revérifié.');
const svg = (body: string, size: number): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>`;
const mark = (fill: string, transform = 'translate(8 8) scale(1.5)'): string => `<path transform="${transform}" d="${monogram}" fill="${fill}"/>`;
const icon = (background: string, foreground: string): string => svg(`<rect width="64" height="64" fill="${background}"/>${mark(foreground)}`, 64);
const wordmark = /^<svg\b[^>]*>([\s\S]*)<\/svg>$/.exec(LOGO_SVG)?.[1];
if (!wordmark) throw new Error('Le logotype partagé doit être revérifié.');
const safeZone = Object.freeze({ canvas: 108, x: 21, y: 21, width: 66, height: 66 });

export const assetSources = Object.freeze({
  icon: icon(PALETTE.clair.accent, PALETTE.clair.surface),
  darkIcon: icon(PALETTE.sombre.papier, PALETTE.sombre.encre),
  foreground: svg(mark(PALETTE.clair.surface, 'translate(24 24) scale(1.875)'), 108),
  lightLaunch: svg(mark(PALETTE.clair.encre, 'translate(16 16) scale(3)'), 128),
  darkLaunch: svg(mark(PALETTE.sombre.encre, 'translate(16 16) scale(3)'), 128),
  storeFeature: `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500"><rect width="1024" height="500" fill="${PALETTE.clair.papier}"/><g transform="translate(160 186) scale(4)" color="${PALETTE.clair.encre}" fill="${PALETTE.clair.encre}">${wordmark}</g></svg>`,
  safeZone,
});

interface AssetFile { path: string; sha256: string }
export interface AssetsManifest { sourceSha256: string; files: AssetFile[] }
const sha = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const json = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';
const info = { author: 'AIMMO', version: 1 };
const adaptive = '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@drawable/ic_launcher_background"/><foreground android:drawable="@drawable/ic_launcher_foreground"/><monochrome android:drawable="@drawable/ic_launcher_foreground"/></adaptive-icon>\n';
const vector = (fill: string): string => `<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108"><group android:translateX="24" android:translateY="24" android:scaleX="1.875" android:scaleY="1.875"><path android:pathData="${monogram}" android:fillColor="${fill}"/></group></vector>\n`;

/** Les ressources sont issues du dessin partagé et non d'une image redimensionnée à la main. */
export async function generateNativeAssets(root: string): Promise<AssetsManifest> {
  const files: AssetFile[] = [];
  const write = async (path: string, data: string | Buffer): Promise<void> => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), data);
    files.push({ path, sha256: sha(data) });
  };
  const png = async (path: string, source: string, size: number, alpha = false, grey = false): Promise<void> => {
    let image = sharp(Buffer.from(source)).resize(size, size);
    image = alpha ? image.ensureAlpha() : image.flatten({ background: PALETTE.clair.accent }).removeAlpha();
    if (grey) image = image.greyscale();
    await write(path, await image.png({ compressionLevel: 9, adaptiveFiltering: false }).toBuffer());
  };
  const ios = 'ios/App/App/Assets.xcassets';
  const android = 'android/app/src/main/res';
  // Liste fermée des seuls fichiers de gabarit remplacés ; aucun fichier étranger n'est supprimé.
  const obsolete = [
    `${ios}/AppIcon.appiconset/AppIcon-512@2x.png`,
    ...['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png'].map((f) => `${ios}/Splash.imageset/${f}`),
    `${android}/drawable/splash.png`, `${android}/drawable-v24/ic_launcher_foreground.xml`,
    `${android}/values/ic_launcher_background.xml`,
    ...['land', 'port'].flatMap((view) => ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].map((density) => `${android}/drawable-${view}-${density}/splash.png`)),
    ...['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].map((density) => `${android}/mipmap-${density}/ic_launcher_foreground.png`),
  ];
  await Promise.all(obsolete.map((path) => rm(join(root, path), { force: true })));

  const images: object[] = [];
  for (const [points, scales] of [[20, [2, 3]], [29, [2, 3]], [40, [2, 3]], [60, [2, 3]]] as const) {
    for (const scale of scales) {
      const filename = `icon-${points}@${scale}x.png`;
      await png(`${ios}/AppIcon.appiconset/${filename}`, assetSources.icon, points * scale);
      images.push({ filename, idiom: 'iphone', size: `${points}x${points}`, scale: `${scale}x` });
    }
  }
  for (const mode of ['default', 'dark', 'tinted'] as const) {
    const filename = `icon-${mode}-1024.png`;
    await png(`${ios}/AppIcon.appiconset/${filename}`, mode === 'default' ? assetSources.icon : assetSources.darkIcon, 1024, false, mode === 'tinted');
    images.push({ filename, idiom: 'universal', platform: 'ios', size: '1024x1024', ...(mode === 'default' ? {} : { appearances: [{ appearance: 'luminosity', value: mode }] }) });
  }
  await write(`${ios}/AppIcon.appiconset/Contents.json`, json({ images, info }));
  const launches: object[] = [];
  for (const mode of ['light', 'dark'] as const) for (const scale of [1, 2, 3]) {
    const filename = `launch-${mode}@${scale}x.png`;
    await png(`${ios}/Splash.imageset/${filename}`, mode === 'light' ? assetSources.lightLaunch : assetSources.darkLaunch, 128 * scale, true);
    launches.push({ filename, idiom: 'universal', scale: `${scale}x`, ...(mode === 'light' ? {} : { appearances: [{ appearance: 'luminosity', value: 'dark' }] }) });
  }
  await write(`${ios}/Splash.imageset/Contents.json`, json({ images: launches, info }));
  const color = (hex: string): object => ({ 'color-space': 'srgb', components: { red: String(parseInt(hex.slice(1, 3), 16) / 255), green: String(parseInt(hex.slice(3, 5), 16) / 255), blue: String(parseInt(hex.slice(5, 7), 16) / 255), alpha: '1.000' } });
  await write(`${ios}/LaunchBackground.colorset/Contents.json`, json({ colors: [{ idiom: 'universal', color: color(PALETTE.clair.papier) }, { idiom: 'universal', color: color(PALETTE.sombre.papier), appearances: [{ appearance: 'luminosity', value: 'dark' }] }], info }));

  for (const [density, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]] as const) {
    await png(`${android}/mipmap-${density}/ic_launcher.png`, assetSources.icon, size);
    await png(`${android}/mipmap-${density}/ic_launcher_round.png`, assetSources.icon, size);
  }
  await write(`${android}/mipmap-anydpi-v26/ic_launcher.xml`, adaptive);
  await write(`${android}/mipmap-anydpi-v26/ic_launcher_round.xml`, adaptive);
  await write(`${android}/drawable/ic_launcher_foreground.xml`, vector(PALETTE.clair.surface));
  await write(`${android}/drawable/aimmo_launch_icon.xml`, vector('@color/aimmo_launch_foreground'));
  await write(`${android}/drawable/ic_aimmo_notification.xml`, `<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="32" android:viewportHeight="32"><path android:pathData="${monogram}" android:fillColor="${PALETTE.clair.surface}"/></vector>\n`);
  await write(`${android}/drawable/ic_launcher_background.xml`, '<?xml version="1.0" encoding="utf-8"?>\n<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle"><solid android:color="@color/aimmo_icon_background"/></shape>\n');
  await write(`${android}/drawable/aimmo_launch_background.xml`, '<?xml version="1.0" encoding="utf-8"?>\n<layer-list xmlns:android="http://schemas.android.com/apk/res/android"><item><shape><solid android:color="@color/aimmo_launch_background"/></shape></item><item android:width="128dp" android:height="128dp" android:gravity="center" android:drawable="@drawable/aimmo_launch_icon"/></layer-list>\n');
  for (const mode of ['light', 'dark'] as const) {
    const palette = PALETTE[mode === 'light' ? 'clair' : 'sombre'];
    await write(`${android}/${mode === 'light' ? 'values' : 'values-night'}/aimmo-assets.xml`, `<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="aimmo_icon_background">${PALETTE.clair.accent}</color><color name="aimmo_launch_background">${palette.papier}</color><color name="aimmo_launch_foreground">${palette.encre}</color></resources>\n`);
  }
  await write(`${android}/values/styles.xml`, '<?xml version="1.0" encoding="utf-8"?>\n<resources><style name="AppTheme" parent="Theme.AppCompat.DayNight.NoActionBar"><item name="colorPrimary">@color/aimmo_icon_background</item><item name="colorPrimaryDark">@color/aimmo_icon_background</item><item name="colorAccent">@color/aimmo_launch_foreground</item></style><style name="AppTheme.NoActionBar"><item name="windowActionBar">false</item><item name="windowNoTitle">true</item><item name="android:windowBackground">@color/aimmo_launch_background</item></style><style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen"><item name="windowSplashScreenBackground">@color/aimmo_launch_background</item><item name="windowSplashScreenAnimatedIcon">@drawable/aimmo_launch_icon</item><item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item><item name="android:windowBackground">@drawable/aimmo_launch_background</item></style></resources>\n');
  const fallbackColor = ['red', 'green', 'blue'].map((name, i) => `${name}="${parseInt(PALETTE.clair.papier.slice(1 + i * 2, 3 + i * 2), 16) / 255}"`).join(' ');
  await write('ios/App/App/Base.lproj/LaunchScreen.storyboard', '<?xml version="1.0" encoding="UTF-8"?>\n<document type="com.apple.InterfaceBuilder3.CocoaTouch.Storyboard.XIB" version="3.0" toolsVersion="17132" targetRuntime="iOS.CocoaTouch" propertyAccessControl="none" useAutolayout="YES" launchScreen="YES" useTraitCollections="YES" useSafeAreas="YES" colorMatched="YES" initialViewController="launch-controller"><device id="retina4_7" orientation="portrait" appearance="light"/><dependencies><deployment identifier="iOS"/><plugIn identifier="com.apple.InterfaceBuilder.IBCocoaTouchPlugin" version="17105"/><capability name="Named colors" minToolsVersion="9.0"/></dependencies><scenes><scene sceneID="launch-scene"><objects><viewController id="launch-controller" sceneMemberID="viewController"><view key="view" contentMode="scaleToFill" id="launch-root"><rect key="frame" x="0" y="0" width="375" height="667"/><subviews><imageView userInteractionEnabled="NO" contentMode="scaleAspectFit" translatesAutoresizingMaskIntoConstraints="NO" image="Splash" id="launch-mark"><rect key="frame" x="123.5" y="269.5" width="128" height="128"/><constraints><constraint firstAttribute="width" constant="128" id="mark-width"/><constraint firstAttribute="height" constant="128" id="mark-height"/></constraints></imageView></subviews><color key="backgroundColor" name="LaunchBackground"/><constraints><constraint firstItem="launch-mark" firstAttribute="centerX" secondItem="launch-root" secondAttribute="centerX" id="mark-center-x"/><constraint firstItem="launch-mark" firstAttribute="centerY" secondItem="launch-root" secondAttribute="centerY" id="mark-center-y"/></constraints></view></viewController><placeholder placeholderIdentifier="IBFirstResponder" id="launch-responder" sceneMemberID="firstResponder"/></objects></scene></scenes><resources><image name="Splash" width="128" height="128"/><namedColor name="LaunchBackground"><color ' + fallbackColor + ' alpha="1" colorSpace="custom" customColorSpace="sRGB"/></namedColor></resources></document>\n');
  await png('assets/generated/stores/app-store-1024.png', assetSources.icon, 1024);
  await png('assets/generated/stores/google-play-512.png', assetSources.icon, 512, true);
  await write('assets/generated/stores/google-play-feature-1024x500.png', await sharp(Buffer.from(assetSources.storeFeature)).flatten({ background: PALETTE.clair.papier }).removeAlpha().png({ compressionLevel: 9, adaptiveFiltering: false }).toBuffer());
  await write('assets/generated/icon.svg', assetSources.icon);
  await write('assets/generated/icon-foreground.svg', assetSources.foreground);
  await write('assets/generated/launch-light.svg', assetSources.lightLaunch);
  await write('assets/generated/launch-dark.svg', assetSources.darkLaunch);
  const manifest = { sourceSha256: sha(JSON.stringify(assetSources)), files: files.sort((a, b) => a.path.localeCompare(b.path, 'en')) };
  await writeFile(join(root, 'assets/generated/manifest.json'), json(manifest));
  return manifest;
}
