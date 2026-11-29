import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { afterAll, expect, it } from 'vitest';
import { annonces } from '@aimmo/core';
import { CertificatsPhotos } from '../../core/src/studio/index.ts';
import { setupAnnonce, DELAY_END, MIN } from '../../core/test/annonces-jeu.ts';
import { describeWithSqlite } from '../../core/test/sqlite.ts';
import { inspectPublicImage } from '../../core/src/studio/images-publiques.ts';
import { handleRequest, type ApiConfig } from '../src/app.ts';
import { sha256Hex } from '../src/index.ts';
import { runListingSync } from '../src/vitrine.ts';

// Tout est inventé, y compris les métadonnées ajoutées au dessin lumineux fait au canvas dans Chromium.
const ORIGIN = 'https://studio.example.test', KEY = 'essai-studio-preparation-aaaaaaaaaaaaaaaaaaaa';
let browser: { newPage(options?: unknown): Promise<any>; close(): Promise<void> } | null = null;
try { browser = await createRequire(import.meta.url)('playwright').chromium.launch(); } catch { /* Même convention Chromium que les autres essais. */ }
afterAll(async () => { await browser?.close(); });
const hash = async (b: Uint8Array) => Buffer.from(await crypto.subtle.digest('SHA-256', b)).toString('hex');

describeWithSqlite('DS019b2 · le vrai Studio et les vraies routes', () => {
  it.skipIf(browser === null)('[R16, R42, R46, R130] même sans retouche, le navigateur prépare un JPEG sRGB orienté sans métadonnées ; original privé, empreintes et publication restent cohérents', async () => {
    const t = await setupAnnonce({ twin: false });
    const kept = new Map<string, { bytes: Uint8Array; type: string }>();
    const config: ApiConfig = { db: t.db, mode: 'essai', now: t.now, apiKeys: JSON.stringify([{ sha256: await sha256Hex(KEY), networkId: t.network.id, role: 'agent', userId: t.agent.userId }]), studio: { files: { has: async (r) => kept.has(r) }, uploads: { put: async (r, b, type) => { kept.set(r, { bytes: b.slice(), type }); } } }, media: { get: async (r) => { const item = kept.get(r); return item ? { body: item.bytes.buffer as ArrayBuffer } : null; } } };
    const page = await browser!.newPage({ viewport: { width: 390, height: 844 } });
    const calls: { method: string; path: string; status: number }[] = [], external: string[] = [];
    const pending: { release?: () => void } = {}; let pause = false;
    try {
      await page.route('**/*', async (route: any) => {
        const q = route.request(), u = new URL(q.url());
        if (u.origin !== ORIGIN) { external.push(u.origin); return route.abort(); }
        if (pause && u.pathname.endsWith('/fichiers/original')) await new Promise<void>((resolve) => { pending.release = resolve; });
        const response = await handleRequest(new Request(q.url(), { method: q.method(), headers: q.headers(), ...(q.method() === 'POST' ? { body: q.postDataBuffer() } : {}) }), config);
        calls.push({ method: q.method(), path: u.pathname + u.search, status: response.status });
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
      });
      await page.addInitScript((key:string)=>{(globalThis as any).localStorage.setItem('aimmo.cle',key);},KEY);
      await page.addInitScript(()=>Object.defineProperty((globalThis as any).navigator,'serviceWorker',{value:{register:()=>Promise.resolve({})}}));
      await page.goto(ORIGIN + '/app/');
      await page.click('#mes-biens-ouvrir');
      await page.locator('#mes-biens-liste button.rangee').first().click();
      await page.click('#un-bien-studio');
      await page.getByRole('button', { name: 'Photo', exact: true }).click();
      // Profil colorimétrique du canvas, orientation EXIF et contenus privés inventés ne sont jamais publiés.
      const made = await page.evaluate(async () => {
        const d = (globalThis as any).document, c = d.createElement('canvas'); c.width = 600; c.height = 400;
        const g = c.getContext('2d', { colorSpace: 'display-p3' });
        g.fillStyle = '#f4eee0'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#c4ddd8'; g.fillRect(40, 35, 220, 180); g.fillStyle = '#354b51'; g.fillRect(60, 50, 180, 150); g.fillStyle = '#ddbb85'; g.fillRect(0, 295, 600, 105); g.fillStyle = '#fdf8ef'; g.fillRect(320, 220, 220, 90);
        const raw = new Uint8Array(await (await new Promise<any>((r) => c.toBlob(r, 'image/jpeg', .96))).arrayBuffer());
        const exif = [69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0];
        function segment(marker: number, payload: number[]) { return [255, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255, ...payload]; }
        const privateText = Array.from(new TextEncoder().encode('XMP Client invente, GPS 0.123 0.456, adresse imaginaire'));
        const original = new Uint8Array([255,216,...segment(225,exif),...segment(225,privateText),...segment(237,privateText),...raw.slice(2)]);
        const image = await (globalThis as any).createImageBitmap(new Blob([original], { type: 'image/jpeg' }), { imageOrientation: 'from-image', colorSpaceConversion: 'default' });
        const expected = d.createElement('canvas'); expected.width = image.width; expected.height = image.height;
        const eg = expected.getContext('2d', { colorSpace: 'srgb' }); eg.drawImage(image, 0, 0);
        const points = [[100,100],[280,100],[100,400],[280,400]], pixels = points.map(([x,y]) => Array.from(eg.getImageData(x,y,1,1).data)); image.close();
        return { original: Array.from(original), width: expected.width, height: expected.height, points, pixels };
      });
      expect([made.width, made.height]).toEqual([400, 600]);
      expect(inspectPublicImage('image/jpeg', Uint8Array.from(made.original))).toBeNull();
      await page.getByLabel('Prendre ou choisir une photo').setInputFiles({ name: 'dessin-invente.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(made.original) });
      await expect.poll(() => page.locator('#studio-corps').textContent()).toContain('Photo prête');
      const capture = process.env.AIMMO_DS019B2_CAPTURE;
      if (capture) { mkdirSync(capture, { recursive: true }); await page.screenshot({ path: `${capture}/avant-preparation.png`, fullPage: true }); }
      await page.getByRole('button', { name: 'Préparer la photo pour la publication', exact: true }).click();
      await expect.poll(() => page.locator('#studio-corps').textContent()).toContain('Version pour la publication prête');
      expect(await page.locator('#studio-corps').textContent()).toContain('Le réencodage peut modifier les pixels.');
      const downloadEvent = page.waitForEvent('download');
      await page.getByRole('link', { name:'Enregistrer la photo publiable sur ce téléphone', exact:true }).click();
      const downloaded = await downloadEvent, preparedBytes = [...readFileSync((await downloaded.path())!)];
      const prepared = await page.evaluate(async ({bytes, points}: {bytes:number[]; points:number[][]}) => {
        const blob = new Blob([new Uint8Array(bytes)],{type:'image/jpeg'}), b = await (globalThis as any).createImageBitmap(blob), c = (globalThis as any).document.createElement('canvas'); c.width=b.width; c.height=b.height;
        const g = c.getContext('2d',{colorSpace:'srgb'}); g.drawImage(b,0,0);
        return {width:b.width,height:b.height,bytes,pixels:points.map(([x,y])=>Array.from(g.getImageData(x,y,1,1).data))};
      }, {bytes:preparedBytes,points:made.points});
      expect([prepared.width, prepared.height]).toEqual([400, 600]);
      expect(inspectPublicImage('image/jpeg', Uint8Array.from(prepared.bytes))).toMatchObject({ width: 400, height: 600 });
      for (const [i, pixel] of prepared.pixels.entries()) for (let ch = 0; ch < 3; ch++) expect(Math.abs(pixel[ch]! - made.pixels[i]![ch]!)).toBeLessThanOrEqual(12);
      expect(calls.filter((c) => c.method === 'POST' && c.path.startsWith('/v1/studio/'))).toEqual([]);
      for (const [width, scheme, scale] of [[390,'light',1],[390,'dark',1],[320,'light',2],[320,'dark',2]] as const) {
        await page.setViewportSize({width,height:844}); await page.emulateMedia({colorScheme:scheme});
        await page.evaluate((n:number)=>{(globalThis as any).document.documentElement.style.fontSize=(n*100)+'%';},scale);
        expect(await page.evaluate(()=>{const d=(globalThis as any).document;return d.documentElement.scrollWidth-d.documentElement.clientWidth;}),`${width}/${scheme}/${scale}`).toBeLessThanOrEqual(1);
        if(capture) await page.screenshot({path:`${capture}/apres-${width}-${scheme}-${scale}.png`,fullPage:true});
      }
      await page.setViewportSize({width:390,height:844}); await page.emulateMedia({colorScheme:'light'}); await page.evaluate(()=>{(globalThis as any).document.documentElement.style.fontSize='100%';});
      pause = true;
      const save = page.getByRole('button', { name: 'Ranger la photo, son original et son certificat' });
      await save.click(); await expect.poll(() => pending.release !== undefined).toBe(true);
      expect(await page.getByLabel('Prendre ou choisir une photo').isDisabled()).toBe(true);
      expect(await page.getByLabel('Contraste', { exact: false }).isDisabled()).toBe(true);
      await save.evaluate((b: any) => b.click());
      pending.release!();
      await expect.poll(() => page.locator('#studio-etat').textContent()).toBe('Photo rangée dans la fiche, avec son original, son certificat et sa vignette.');
      expect(calls.filter((c) => c.method === 'POST' && c.path.startsWith('/v1/studio/')).map((c) => [c.path.replace(t.propertyId, 'bien'), c.status])).toEqual([
        ['/v1/studio/biens/bien/fichiers/original',200],['/v1/studio/biens/bien/fichiers/photo?retouche=aucune',200],['/v1/studio/biens/bien/photos',200], expect.arrayContaining([expect.stringMatching(/^\/v1\/studio\/biens\/bien\/vignettes\?source=/),200]),
      ]);
      const original = [...kept].find(([r]) => r.includes('/originaux/'))!, result = [...kept].find(([r]) => /^biens\/[^/]+\/[^/]+\.jpg$/.test(r))!;
      expect(original[1].bytes).toEqual(Uint8Array.from(made.original)); expect(result[1].bytes).toEqual(Uint8Array.from(prepared.bytes));
      const certificate = await new CertificatsPhotos(t.db, t.acces, t.journal, { has: async (r) => kept.has(r) }, { now: t.now }).publishable(t.propertyId);
      expect(certificate).toHaveLength(1); expect(await new CertificatsPhotos(t.db, t.acces, t.journal, { has: async (r) => kept.has(r) }, { now: t.now }).certificate(certificate[0]!.certificateToken)).toMatchObject({ originalSha256: await hash(original[1].bytes), resultSha256: await hash(result[1].bytes), corrections: [], preparation: { kind: 'jpeg_srgb' } });
      const certificatePage=await handleRequest(new Request(ORIGIN+certificate[0]!.certificatePath),config), certificateHtml=await certificatePage.text();
      expect(certificatePage.status).toBe(200); expect(certificateHtml).toContain('Le réencodage peut modifier les pixels.');
      expect(certificateHtml).toContain('Aucune correction visuelle demandée.'); expect(certificateHtml).not.toContain('telle qu’elle a été prise.');
      expect(certificateHtml).not.toMatch(/originaux|Client invente|adresse imaginaire|GPS|REF-T-1/);
      const sheet = new annonces.FicheBien(t.db, t.acces, t.journal, { now: t.now }), old = await sheet.read(t.agent, t.propertyId); if (!old.ok) throw Error(old.code);
      expect((await sheet.save(t.agent,t.propertyId,{ ...old.value.sheet, media: [{ kind:'photo', ref:result[0], edit:'aucune' }] })).ok).toBe(true);
      const draft = await t.annonces.propose(t.agent,t.propertyId); if (!draft.ok) throw Error(draft.code); expect((await t.annonces.validate(t.agent,draft.value.id)).ok).toBe(true);
      t.setClock(new Date(DELAY_END.getTime()+5*MIN)); await runListingSync(t.db,t.now);
      const read = (ref: string) => handleRequest(new Request(ORIGIN+'/medias/'+ref), config);
      const published = await read(result[0]); expect(published.status).toBe(200); expect(new Uint8Array(await published.arrayBuffer())).toEqual(result[1].bytes);
      expect((await read(original[0])).status).toBe(404);
      const actual = result[1].bytes; result[1].bytes = new Uint8Array([...actual.slice(0,-2),255,0,...actual.slice(-2)]);
      expect(inspectPublicImage('image/jpeg',result[1].bytes)).not.toBeNull();
      const changed = await read(result[0]); expect(changed.status).toBe(404); expect(changed.headers.get('access-control-allow-origin')).toBeNull(); result[1].bytes=actual;
      await t.db.run("UPDATE properties SET status='withdrawn' WHERE id=?",[t.propertyId]); expect((await read(result[0])).status).toBe(404);
      expect(external).toEqual([]);
    } finally { pending.release?.(); await page.close(); }
  });
});
