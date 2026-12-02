/** DS073c1 · taux publics indicatifs, jamais un prix de vente ou un taux de transaction. */
export const ECB_RATE_FEED = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
export const ECB_RATE_SOURCE = Object.freeze({ name: 'Banque centrale européenne', url: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html' });
const MAX_BYTES = 16_384;
const HOUR = 3_600_000;
const FAILURE_CACHE = 300_000;
const DAY = 86_400_000;
export type ForeignCurrency = 'GBP' | 'USD';
export interface EuroRateSnapshot { date: string; rates: Record<ForeignCurrency, string> }
export interface EuroRateState {
  status: 'fresh' | 'stale' | 'unavailable';
  source: typeof ECB_RATE_SOURCE;
  date: string | null;
  checkedAt: string | null;
  refresh: 'ok' | 'failed' | 'not_configured';
  /** Aucune valeur utilisable dès que la source est absente ou trop ancienne. Décimaux exacts par un euro. */
  rates: Record<ForeignCurrency, string> | null;
}
export interface EuroReferenceRates { read(at: Date): Promise<EuroRateState> }
export type EuroRateFetch = (url: string, init: RequestInit) => Promise<Response>;
const iso = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** Même méthode grégorienne de Meeus que le calendrier du socle ; ici les seules fermetures TARGET. */
function easter(year: number): number {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(year, month - 1, day);
}
function targetWorkingDay(date: string): boolean {
  const time = Date.parse(`${date}T00:00:00Z`), year = Number(date.slice(0, 4));
  if (!Number.isFinite(time) || iso(time) !== date || year < 1999 || year > 9999) return false;
  const weekday = new Date(time).getUTCDay(), mmdd = date.slice(5);
  if (weekday === 0 || weekday === 6 || ['01-01', '05-01', '12-25', '12-26'].includes(mmdd)) return false;
  const sunday = easter(year);
  return time !== sunday - 2 * DAY && time !== sunday + DAY;
}
function paris(at: Date): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const get = (kind: string): string => parts.find((p) => p.type === kind)!.value;
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}
/** Marge de l'application : le jour courant n'est attendu qu'à partir de 18 h à Paris. */
export function expectedReferenceDay(at: Date): string {
  if (!Number.isFinite(at.getTime()) || at.getUTCFullYear() < 2000 || at.getUTCFullYear() > 9998) throw new RangeError('date_outside_reference_calendar');
  const local = paris(at);
  let time = Date.parse(`${local.day}T00:00:00Z`) - (local.hour < 18 ? DAY : 0);
  while (!targetWorkingDay(iso(time))) time -= DAY;
  return iso(time);
}

/** Attributs du petit format BCE seulement, sans entité, déclaration de document ou attribut répété. */
function attributes(text: string): Record<string, string> | null {
  const result: Record<string, string> = {};
  const attribute = /\s+([A-Za-z:]+)\s*=\s*(['"])([^'"<>&\s]*)\2/g;
  let end = 0;
  for (const match of text.matchAll(attribute)) {
    if (match.index !== end || Object.hasOwn(result, match[1]!)) return null;
    result[match[1]!] = match[3]!; end = match.index + match[0].length;
  }
  return text.slice(end).trim() ? null : result;
}
const keysAre = (value: Record<string, string>, keys: string[]): boolean => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

/** Grammaire volontairement bornée au XML quotidien ; un changement de format devient indisponible. */
export function parseEuroReferenceRates(xml: string, at: Date): EuroRateSnapshot | null {
  if (new TextEncoder().encode(xml).byteLength > MAX_BYTES) return null;
  const document = /^\s*(?:<\?xml\s+version=['"]1\.0['"]\s+encoding=['"]UTF-8['"]\s*\?>\s*)?<gesmes:Envelope([^>]*)>\s*<gesmes:subject>Reference rates<\/gesmes:subject>\s*<gesmes:Sender>\s*<gesmes:name>European Central Bank<\/gesmes:name>\s*<\/gesmes:Sender>\s*<Cube>\s*<Cube([^>]*)>([\s\S]*?)<\/Cube>\s*<\/Cube>\s*<\/gesmes:Envelope>\s*$/.exec(xml);
  if (!document) return null;
  const root = attributes(document[1]!), date = attributes(document[2]!);
  if (!root || !keysAre(root, ['xmlns:gesmes', 'xmlns']) || root['xmlns:gesmes'] !== 'http://www.gesmes.org/xml/2002-08-01' || root.xmlns !== 'http://www.ecb.int/vocabulary/2002-08-01/eurofxref') return null;
  if (!date || !keysAre(date, ['time']) || !/^\d{4}-\d{2}-\d{2}$/.test(date.time!) || !targetWorkingDay(date.time!) || date.time! > paris(at).day) return null;
  const values = new Map<string, string>(); let end = 0;
  for (const cell of document[3]!.matchAll(/\s*<Cube([^>]*)\/>/g)) {
    if (cell.index !== end || values.size >= 64) return null;
    const fields = attributes(cell[1]!);
    if (!fields || !keysAre(fields, ['currency', 'rate']) || !/^[A-Z]{3}$/.test(fields.currency!) || values.has(fields.currency!)) return null;
    if (!/^(?:0|[1-9]\d{0,5})(?:\.\d{1,8})?$/.test(fields.rate!) || !/[1-9]/.test(fields.rate!)) return null;
    values.set(fields.currency!, fields.rate!); end = cell.index + cell[0].length;
  }
  if (document[3]!.slice(end).trim() || !values.has('GBP') || !values.has('USD')) return null;
  return { date: date.time!, rates: { GBP: values.get('GBP')!, USD: values.get('USD')! } };
}

async function boundedXml(response: Response, signal: AbortSignal): Promise<string> {
  if (response.status !== 200 || response.redirected || (response.url && response.url !== ECB_RATE_FEED)) throw new Error('source_http');
  if (!/^(application|text)\/xml(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) throw new Error('source_format');
  const size = response.headers.get('content-length');
  if (size !== null && (!/^\d+$/.test(size) || Number(size) > MAX_BYTES)) throw new Error('source_size');
  if (!response.body) throw new Error('source_empty');
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let total = 0;
  const cancel = (): void => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    if (signal.aborted) throw new Error('source_timeout');
    while (true) {
      const next = await reader.read(); if (next.done) break;
      total += next.value.byteLength; if (total > MAX_BYTES) throw new Error('source_size');
      chunks.push(next.value);
    }
    const bytes = new Uint8Array(total); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } finally { signal.removeEventListener('abort', cancel); await reader.cancel().catch(() => undefined); reader.releaseLock(); }
}

export function missingEuroRates(): EuroRateState {
  return { status: 'unavailable', source: ECB_RATE_SOURCE, date: null, checkedAt: null, refresh: 'not_configured', rates: null };
}

/** Un cache par instance du Worker, aucune persistance ni requête liée à un client ou à un bien. */
export class HttpEuroReferenceRates implements EuroReferenceRates {
  private snapshot: EuroRateSnapshot | null = null;
  private nextCheck = 0;
  private checkedAt: string | null = null;
  private refresh: 'ok' | 'failed' = 'failed';
  private pending: Promise<void> | null = null;
  constructor(private readonly get: EuroRateFetch) {}

  private async load(at: Date): Promise<void> {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('source_timeout')); }, 5_000); });
      const request = this.get(ECB_RATE_FEED, { method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', headers: { accept: 'application/xml,text/xml' }, signal: controller.signal }).then((response) => boundedXml(response, controller.signal));
      const parsed = parseEuroReferenceRates(await Promise.race([request, timeout]), at);
      if (!parsed || (this.snapshot && parsed.date < this.snapshot.date)) throw new Error('source_invalid');
      this.snapshot = parsed; this.refresh = 'ok'; this.nextCheck = at.getTime() + HOUR;
    } catch {
      // Seul le code d'état est exposé ; jamais le corps ou l'erreur de la source. La dernière date reste vérifiable.
      this.refresh = 'failed'; this.nextCheck = at.getTime() + FAILURE_CACHE;
    } finally { if (timer !== undefined) clearTimeout(timer); this.checkedAt = at.toISOString(); }
  }

  async read(at: Date): Promise<EuroRateState> {
    if (this.pending) await this.pending;
    else if (at.getTime() >= this.nextCheck) {
      this.pending = this.load(at);
      try { await this.pending; } finally { this.pending = null; }
    }
    const fresh = this.snapshot && this.snapshot.date >= expectedReferenceDay(at) && this.snapshot.date <= paris(at).day;
    return { status: this.snapshot ? (fresh ? 'fresh' : 'stale') : 'unavailable', source: ECB_RATE_SOURCE, date: this.snapshot?.date ?? null, checkedAt: this.checkedAt, refresh: this.refresh, rates: fresh ? { ...this.snapshot!.rates } : null };
  }
}
