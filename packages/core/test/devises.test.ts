import { describe, expect, it, vi } from 'vitest';
import { ECB_RATE_FEED, ECB_RATE_SOURCE, HttpEuroReferenceRates, expectedReferenceDay, parseEuroReferenceRates } from '../src/attirer/devises.ts';

// Dates et taux inventés, jamais un téléchargement réel de la BCE.
const DAY = '2027-07-06';
const NOW = new Date('2027-07-06T17:00:00.000Z');
function xml(day = DAY, cells = "<Cube currency='GBP' rate='0.75000'/><Cube currency='USD' rate='1.25000'/>") {
  return `<?xml version="1.0" encoding="UTF-8"?><gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref"><gesmes:subject>Reference rates</gesmes:subject><gesmes:Sender><gesmes:name>European Central Bank</gesmes:name></gesmes:Sender><Cube><Cube time='${day}'>${cells}</Cube></Cube></gesmes:Envelope>`;
}
const response = (value = xml()) => new Response(value, { headers: { 'content-type': 'text/xml; charset=UTF-8' } });

describe('DS073c1 · taux indicatifs de la source publique', () => {
  it('[R10] conserve les deux décimaux exacts et la date publiée, sans taux codé dans le produit', () => {
    expect(parseEuroReferenceRates(xml(), NOW)).toEqual({ date: DAY, rates: { GBP: '0.75000', USD: '1.25000' } });
    expect(ECB_RATE_SOURCE.url).toContain('www.ecb.europa.eu');
    const more = "<Cube currency='JPY' rate='123.456'/><Cube rate='0.75000' currency='GBP'/><Cube currency='USD' rate='1.25000'/>";
    expect(parseEuroReferenceRates(xml(DAY, more), NOW)?.rates).toEqual({ GBP: '0.75000', USD: '1.25000' });
  });

  it('[R10] refuse les dates impossibles, futures ou fermées et tout taux absent, nul, ambigu ou hors format', () => {
    for (const day of ['2027-02-30', '2027-07-07', '2027-07-04', '2027-05-01', '2027-03-26']) expect(parseEuroReferenceRates(xml(day), NOW), day).toBeNull();
    for (const cells of ["<Cube currency='GBP' rate='0.75'/>", "<Cube currency='GBP' rate='0'/><Cube currency='USD' rate='1'/>", "<Cube currency='GBP' rate='-1'/><Cube currency='USD' rate='1'/>", "<Cube currency='GBP' rate='1e3'/><Cube currency='USD' rate='1'/>", "<Cube currency='GBP' rate='0.75'/><Cube currency='GBP' rate='0.76'/><Cube currency='USD' rate='1'/>", "<Cube currency='GBP' rate='NaN'/><Cube currency='USD' rate='1'/>", "<Cube currency='GBP' rate='1.000000001'/><Cube currency='USD' rate='1'/>"]) expect(parseEuroReferenceRates(xml(DAY, cells), NOW), cells).toBeNull();
    for (const value of [xml() + '<script>invente</script>', xml().replace("time='2027-07-06'", "time='2027-07-06' time='2027-07-05'"), xml().replace('<Cube>', '<!DOCTYPE Cube><Cube>'), xml().replace('Reference rates', '&invente;'), xml().replace('European Central Bank', 'Autre source'), 'x'.repeat(16_385)]) expect(parseEuroReferenceRates(value, NOW)).toBeNull();
  });

  it('[R10] attend le dernier jour TARGET, avec marge avant18heures Paris, week-end, Pâques, Noël et premier mai', () => {
    const cases = [
      ['2027-07-05T15:59:59Z', '2027-07-02'], ['2027-07-05T16:00:00Z', '2027-07-05'],
      ['2027-07-04T18:00:00Z', '2027-07-02'], ['2027-03-29T17:00:00Z', '2027-03-25'],
      ['2027-03-30T15:59:59Z', '2027-03-25'], ['2027-03-30T16:00:00Z', '2027-03-30'],
      ['2026-12-28T16:59:59Z', '2026-12-24'], ['2026-12-28T17:00:00Z', '2026-12-28'],
      ['2027-05-03T15:00:00Z', '2027-04-30'], ['2027-01-01T20:00:00Z', '2026-12-31'],
    ];
    for (const [at, expected] of cases) expect(expectedReferenceDay(new Date(at!)), at).toBe(expected);
    for (const at of [new Date('invalide'), new Date('1999-01-01T00:00:00Z')]) expect(() => expectedReferenceDay(at)).toThrow(RangeError);
  });

  it('[R10, R09, R26] ne lit que le fichier fixe, sans donnée du demandeur, auth, cookie, référent ni redirection', async () => {
    const get = vi.fn(async () => response()); const source = new HttpEuroReferenceRates(get);
    const result = await source.read(NOW);
    expect(result).toMatchObject({ status: 'fresh', date: DAY, rates: { GBP: '0.75000', USD: '1.25000' }, source: ECB_RATE_SOURCE, refresh: 'ok', checkedAt: NOW.toISOString() });
    expect(get).toHaveBeenCalledTimes(1);
    const [url, init] = get.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe(ECB_RATE_FEED); expect(init).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', headers: { accept: 'application/xml,text/xml' } });
    expect(new Headers(init.headers).has('authorization')).toBe(false); expect(new Headers(init.headers).has('cookie')).toBe(false); expect(init.body).toBeUndefined();
  });

  it('[R10] partage la requête simultanée, expire le cache après une heure et ne rend pas un objet mutable', async () => {
    let release!: () => void; const wait = new Promise<void>((resolve) => { release = resolve; });
    const get = vi.fn(async () => { await wait; return response(); }); const source = new HttpEuroReferenceRates(get);
    const a = source.read(NOW); const b = source.read(NOW); release();
    const [first, second] = await Promise.all([a, b]); expect(first).toEqual(second); expect(get).toHaveBeenCalledTimes(1);
    first.rates!.GBP = '99';
    expect((await source.read(new Date(NOW.getTime() + 3_599_999))).rates!.GBP).toBe('0.75000'); expect(get).toHaveBeenCalledTimes(1);
    await source.read(new Date(NOW.getTime() + 3_600_000)); expect(get).toHaveBeenCalledTimes(2);
  });

  it('[R10] une panne est explicite et brièvement gardée ; la reprise ne remplace pas la source par une plus ancienne', async () => {
    let fail = true; let day = DAY; const get = vi.fn(async () => { if (fail) throw new Error('panne inventée'); return response(xml(day)); }); const source = new HttpEuroReferenceRates(get);
    expect(await source.read(NOW)).toMatchObject({ status: 'unavailable', date: null, rates: null, refresh: 'failed' });
    fail = false; await source.read(new Date(NOW.getTime() + 299_999)); expect(get).toHaveBeenCalledTimes(1);
    expect(await source.read(new Date(NOW.getTime() + 300_000))).toMatchObject({ status: 'fresh', date: DAY, refresh: 'ok' });
    day = '2027-07-05';
    expect(await source.read(new Date(NOW.getTime() + 3_900_000))).toMatchObject({ status: 'fresh', date: DAY, refresh: 'failed' });
  });

  it('[R10] la fraîcheur est recalculée à chaque lecture, même pendant le cache et après une panne', async () => {
    let fail = false; const source = new HttpEuroReferenceRates(async () => { if (fail) throw new Error('panne'); return response(xml('2027-07-05')); });
    const before = new Date('2027-07-06T15:59:59Z');
    expect(await source.read(before)).toMatchObject({ status: 'fresh', date: '2027-07-05' });
    expect(await source.read(new Date('2027-07-06T16:00:00Z'))).toMatchObject({ status: 'stale', date: '2027-07-05', rates: null, refresh: 'ok' });
    fail = true;
    expect(await source.read(new Date('2027-07-06T17:00:00Z'))).toMatchObject({ status: 'stale', date: '2027-07-05', rates: null, refresh: 'failed' });
  });

  it('[R10] refuse HTTP, HTML, redirection, flux trop lourd et UTF8 illisible, sans publier leurs contenus', async () => {
    const values = [new Response(xml(), { status: 503 }), new Response('<html>panne</html>', { headers: { 'content-type': 'text/html' } }), new Response(null, { status: 302, headers: { location: 'https://ailleurs.example.test/' } }), new Response(xml(), { headers: { 'content-type': 'text/xml', 'content-length': '16385' } }), response('x'.repeat(16_385)), new Response(new Uint8Array([255, 254]), { headers: { 'content-type': 'text/xml' } })];
    for (const value of values) expect(await new HttpEuroReferenceRates(async () => value).read(NOW)).toMatchObject({ status: 'unavailable', rates: null, refresh: 'failed' });
  });

  it('[R10] une source qui ne répond jamais est interrompue et rend indisponible, puis libère la requête en vol', async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | undefined; let fail = true; const get = vi.fn(async (_url: string, init: RequestInit) => { signal = init.signal ?? undefined; return fail ? new Promise<Response>(() => {}) : response(); });
      const source = new HttpEuroReferenceRates(get);
      const result = source.read(NOW); await vi.advanceTimersByTimeAsync(5_000);
      expect(await result).toMatchObject({ status: 'unavailable', refresh: 'failed' }); expect(signal?.aborted).toBe(true);
      fail = false; expect(await source.read(new Date(NOW.getTime() + 300_000))).toMatchObject({ status: 'fresh', date: DAY }); expect(get).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it('[R10] borne le flux sans Content-Length et annule une réponse excessive avant de continuer à la lire', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(10_000)); controller.enqueue(new Uint8Array(10_000)); }, cancel() { cancelled = true; } });
    const source = new HttpEuroReferenceRates(async () => new Response(stream, { headers: { 'content-type': 'application/xml' } }));
    expect(await source.read(NOW)).toMatchObject({ status: 'unavailable', rates: null }); expect(cancelled).toBe(true);
  });

  it('[R10] interrompt aussi un corps qui reste ouvert après ses en-têtes, sans bloquer la relève suivante', async () => {
    vi.useFakeTimers();
    try {
      let cancelled = false;
      const source = new HttpEuroReferenceRates(async () => new Response(new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } }), { headers: { 'content-type': 'text/xml' } }));
      const result = source.read(NOW); await vi.advanceTimersByTimeAsync(5_000);
      expect(await result).toMatchObject({ status: 'unavailable', rates: null, refresh: 'failed' }); expect(cancelled).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});
