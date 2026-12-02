import { describe, expect, it, vi } from 'vitest';
import { handleRequest, type ApiConfig } from '../src/app.ts';
import { ECB_RATE_SOURCE, type EuroRateState } from '../../core/src/attirer/devises.ts';
import type { SqlDatabase } from '../../core/src/db/sql.ts';

const NOW = new Date('2027-07-06T17:00:00Z');
const state: EuroRateState = { status: 'fresh', source: ECB_RATE_SOURCE, date: '2027-07-06', checkedAt: NOW.toISOString(), refresh: 'ok', rates: { GBP: '0.75000', USD: '1.25000' } };
function setup() {
  const blocked = vi.fn(async (): Promise<never> => { throw new Error('aucune donnée métier attendue'); });
  const db: SqlDatabase = { exec: blocked, run: blocked, all: blocked, first: blocked };
  const read = vi.fn(async () => structuredClone(state));
  const config: ApiConfig = { db, apiKeys: '[]', mode: 'essai', now: () => NOW, currencyRates: { read } };
  return { config, read, blocked, get: (path = '/devises.json', init?: RequestInit) => handleRequest(new Request(`https://site.example.test${path}`, init), config) };
}

describe('DS073c1 · état public des devises', () => {
  it('[R10, R09, R26] ne rend que les taux datés et leur source, sans lire un dossier ou transmettre le demandeur', async () => {
    const w = setup();
    const response = await w.get('/devises.json', { headers: { authorization: 'Bearer valeur-inventee', cookie: 'seance=inventee', referer: 'https://ailleurs.example.test/chemin-invente' } });
    expect(response.status).toBe(200); expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store'); expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const body = await response.json(); expect(body).toMatchObject({ ...state, message: 'Taux indicatifs de la Banque centrale européenne. Le prix en euros reste la référence.' });
    expect(JSON.stringify(body)).not.toMatch(/valeur-inventee|seance|chemin-invente/);
    expect(w.read.mock.calls).toEqual([[NOW]]); expect(w.blocked).not.toHaveBeenCalled();
  });

  it('[R10] HEAD garde les mêmes en-têtes et ne renvoie aucun corps', async () => {
    const w = setup(); const response = await w.get('/devises.json', { method: 'HEAD' });
    expect(response.status).toBe(200); expect(await response.text()).toBe(''); expect(w.read).toHaveBeenCalledOnce(); expect(w.blocked).not.toHaveBeenCalled();
  });

  it('[R10] source absente, trop ancienne ou en panne : état franc, jamais zéro ni ancien taux utilisable', async () => {
    const w = setup(); delete w.config.currencyRates;
    expect(await (await w.get()).json()).toMatchObject({ status: 'unavailable', rates: null, date: null, refresh: 'not_configured', message: 'Conversion indicative indisponible. Le prix en euros reste la référence.' });
    w.config.currencyRates = { read: async () => ({ ...state, status: 'stale', rates: null, date: '2027-07-02' }) };
    expect(await (await w.get()).json()).toMatchObject({ status: 'stale', rates: null, date: '2027-07-02', message: 'Source de conversion trop ancienne. Le prix en euros reste la référence.' });
    w.config.currencyRates = { read: async () => { throw new Error('corps confidentiel inventé de la source'); } };
    const failed = await w.get(); expect(failed.status).toBe(200);
    const text = await failed.text(); expect(text).toContain('Conversion indicative indisponible'); expect(text).not.toContain('confidentiel'); expect(JSON.parse(text)).toMatchObject({ status: 'unavailable', refresh: 'failed', rates: null });
    expect(w.blocked).not.toHaveBeenCalled();
  });

  it('[R26] refuse tout paramètre et méthode de modification avant de lire la source, et garde le mode fermé', async () => {
    const w = setup();
    for (const path of ['/devises.json?currency=GBP', '/devises.json?source=https://ailleurs.example.test', '/devises.json?bien=invente', '/devises.json?x=']) expect((await w.get(path)).status).toBe(400);
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) { const result = await w.get('/devises.json', { method }); expect(result.status).toBe(405); expect(result.headers.get('allow')).toBe('GET, HEAD'); }
    w.config.mode = 'reel'; expect((await w.get()).status).toBe(503);
    expect(w.read).not.toHaveBeenCalled(); expect(w.blocked).not.toHaveBeenCalled();
  });
});
