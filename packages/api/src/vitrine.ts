/**
 * La vitrine publique de M07 (P10) et le passage de publication toutes les 15 minutes.
 *
 *   GET /biens/:bien          la page du bien, depuis sa dernière version publiée [R46]
 *   GET /biens/:bien/fiche    sa fiche imprimable, deux pages A4
 *   GET /medias/biens/:bien/:fichier   une photo de la version publiée, et seulement elle
 *
 * Rien n'est lu d'un brouillon : la page et la fiche ne viennent que de `listing_versions`, que seul le passage de
 * publication écrit, après la porte de diffusion, la liste de contrôle et la validation de l'agent [R42, R43, R47].
 * Aucune adresse, aucun nom du vendeur : la version publiée n'en porte pas [R46]. Les pages ne sont pas indexées tant
 * que le chantier est en mode essai.
 *
 * Servie sur un site du réseau (M01, AT11), la page du bien porte sa page de référence unique : en-tête `Link`, lien
 * canonique et données structurées sans adresse. Le site d'un agent ne sert ni la page ni la fiche du bien d'un autre
 * agent, ni ses photos [R153].
 *
 * Une annonce en vente ou sous offre repasse la porte de diffusion à chaque lecture (RS01) : un mandat échu ou rétracté
 * ou un bien vendu la retire aussitôt, sans attendre le passage de publication [R220].
 */
import { Acces, Diffusion, FicheClient, FicheUnique, SqlJournalStore, annonces as m07, type SqlDatabase } from '@aimmo/core';
import { LISTABLE_STATUSES } from '../../core/src/attirer/liste-biens.ts';
import { publicLanguageLinks, publicLanguagePath, type BilingualPath, type PublicLanguage } from '../../core/src/attirer/langues.ts';
import { listingStructuredData } from '../../core/src/attirer/referencement.ts';
import { withLegalLinks } from '../../core/src/attirer/mentions-site.ts';
import { journalError } from './app.ts';
import { syncAnnonces, type AnnonceOptions } from './annonces.ts';
import { listingPresence, type ListingReference } from './attirer.ts';
import { countPublicView } from './statistiques-site.ts';
import { thumbnailBytes, thumbnailKey } from './vignettes.ts';
import { publicImageBytes } from './images-publiques.ts';
import { currencyChoice } from '../../core/src/attirer/devises-affichage.ts';
import type { EuroReferenceRates } from '../../core/src/attirer/devises.ts';
import { publicCurrencyView } from './devises.ts';

export const PAGE_PATH = /^\/(?:en\/)?biens\/([A-Za-z0-9_-]{1,64})(\/fiche)?$/;
/** Les médias rangés par la fiche du bien : `biens/<bien>/<uuid>.<ext>`. */
export const MEDIA_PATH = /^\/medias\/(biens\/([A-Za-z0-9_-]{1,64})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp))$/;
const MEDIA_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Le seul usage fait du stockage des médias (R2) : lire un objet par sa clé. */
export interface MediaStore {
  get(key: string): Promise<{ body: ReadableStream | ArrayBuffer | string } | null>;
}

// La page n'a ni script ni ressource extérieure ; ses images viennent de ce Worker.
const PAGE_CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const INTERACTIVE_CSP = PAGE_CSP.replace("form-action 'none'", "form-action 'self'");

const headers = (type: string): Record<string, string> => ({
  'content-type': type,
  'content-security-policy': PAGE_CSP,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
  // Une nouvelle version publiée remplace la page en 5 minutes au plus.
  'cache-control': 'public, max-age=300',
});
const notFound = (): Response => new Response('Page inconnue.', { status: 404, headers: { ...headers('text/plain; charset=utf-8'), 'cache-control': 'no-store' } });

/** Le réseau d'une annonce publiée, lu dans sa dernière version : rien pour un bien jamais publié. */
async function publishedNetwork(db: SqlDatabase, propertyId: string): Promise<string | null> {
  const v = await db.first<{ network_id: string }>('SELECT network_id FROM listing_versions WHERE property_id = ? ORDER BY seq DESC LIMIT 1', [propertyId]);
  return v?.network_id ?? null;
}

/**
 * L'annonce d'un bien vue maintenant : `disponible` tant qu'elle se dit en vente ou sous offre, et `fantome` si le bien n'a
 * plus le droit de l'être, mandat refusé par la porte ou bien vendu ou retiré dans le socle [R220].
 */
async function liveState(db: SqlDatabase, networkId: string, propertyId: string, now: () => Date): Promise<'disponible' | 'fantome' | 'autre'> {
  const last = await db.first<{ state: string }>('SELECT state FROM listing_versions WHERE property_id = ? ORDER BY seq DESC LIMIT 1', [propertyId]);
  if (last?.state !== 'en_vente' && last?.state !== 'sous_offre') return 'autre';
  const property = await db.first<{ status: string }>('SELECT status FROM properties WHERE id = ? AND network_id = ?', [propertyId, networkId]);
  if (!property || !LISTABLE_STATUSES.includes(property.status)) return 'fantome';
  const store = new FicheClient(db, { now });
  const journal = new SqlJournalStore(db);
  const gate = new Diffusion(db, new Acces(db, store, new FicheUnique(db, store, { now }), journal, { now }), journal, { now });
  return (await gate.canDiffuse(networkId, propertyId, now())).allowed ? 'disponible' : 'fantome';
}

function pageBien(db: SqlDatabase, now: () => Date): InstanceType<typeof m07.PageBien> {
  const store = new FicheClient(db, { now });
  const journal = new SqlJournalStore(db);
  return new m07.PageBien(db, new Acces(db, store, new FicheUnique(db, store, { now }), journal, { now }), journal, { now });
}

/** La page publique ou la fiche imprimable d'un bien ; null si l'adresse n'est pas à la vitrine. */
export async function handleVitrine(request: Request, db: SqlDatabase, media: MediaStore | undefined, now: () => Date, currencyRates?: EuroReferenceRates): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  const language: PublicLanguage = path.startsWith('/en/') ? 'en' : 'fr';
  const page = PAGE_PATH.exec(path);
  if (language === 'en' && page?.[2]) return notFound();
  const file = page ? null : MEDIA_PATH.exec(path);
  if (!page && !file) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Méthode non admise.', { status: 405, headers: { ...headers('text/plain; charset=utf-8'), allow: 'GET, HEAD' } });
  const currency = page && !page[2] ? currencyChoice(new URL(request.url).searchParams) : 'EUR';
  if (currency === null) return new Response('Devise inconnue ou répétée.', { status: 400, headers: headers('text/plain; charset=utf-8') });
  const propertyId = page ? page[1]! : file![2]!;
  const network = await publishedNetwork(db, propertyId);
  if (!network) return notFound();
  const pages = pageBien(db, now);
  // Ni la page, ni la fiche, ni les photos d'un bien sur un site qui ne doit pas le montrer [R153, R16].
  const presence = await listingPresence({ db, journal: new SqlJournalStore(db), now }, request.url, propertyId, network);
  if (presence.kind === 'masque') return notFound();
  const live = await liveState(db, network, propertyId, now);
  if (live === 'fantome') return notFound();
  // Une annonce disponible peut sortir à tout moment : une réponse en cache ne lui survit qu'une minute.
  const cache: Record<string, string> = live === 'disponible' ? { 'cache-control': 'public, max-age=60' } : {};
  if (page) {
    const source = page[2] ? null : await pages.inputFor(network, propertyId, language);
    const input = source ? { ...source, currency: await publicCurrencyView(currency, currencyRates, now()) } : null;
    const html = page[2] ? await pages.print(network, propertyId) : input ? m07.renderListingPage(input) : null;
    if (html === null) return notFound();
    // La fiche imprimable ne porte pas la référence : seule la page du bien en est une.
    const originalRef = presence.kind === 'reference' && !page[2] ? presence : null;
    const ref = originalRef && input ? localizedReference(originalRef, input, language) : originalRef;
    const framed = ref ? withReference(html, ref, language) : html;
    // Sur un site du réseau, la page du bien mène aux pages légales ; pas sa fiche imprimable, ni l'adresse de l'API.
    const body = !page[2] && presence.kind !== 'hors_site' ? withLegalLinks(framed, language) : framed;
    // La page du bien servie sur un site du réseau compte une vue (BR41) ; ni sa fiche imprimable, ni la page à l'adresse de l'API [R285].
    if (!page[2] && presence.kind !== 'hors_site') await countPublicView({ db, journal: new SqlJournalStore(db), now }, request, network, 'bien', propertyId);
    return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers: { ...headers('text/html; charset=utf-8'), ...(!page[2] ? { 'content-security-policy': INTERACTIVE_CSP } : {}), 'content-language': language, ...cache, ...(currency !== 'EUR' ? { 'cache-control': 'no-store' } : {}), ...(ref ? { link: ref.link } : {}) } });
  }
  // Une photo n'est servie que si la dernière version publiée la porte, et tant que l'annonce n'est pas retirée.
  const input = await pages.inputFor(network, propertyId);
  const ref = file![1]!;
  if (!input || input.payload.state === 'retiree' || !input.photos.some((p) => p.ref === ref)) return notFound();
  if (!media) return notFound();
  const query = new URL(request.url).searchParams;
  if (query.has('vignette')) {
    // Une seule option fermée, pour une photo réelle de cette annonce. Ni transformation libre ni URL source.
    if (query.size !== 1 || query.get('vignette') !== '1' || (input.payload.state !== 'en_vente' && input.payload.state !== 'sous_offre') || !input.photos.some((p) => p.ref === ref && p.overlay === null)) return notFound();
    const small = await media.get(thumbnailKey(ref));
    if (!small) return notFound();
    const bytes = await thumbnailBytes(small.body);
    if (!bytes) return notFound();
    return new Response(request.method === 'HEAD' ? null : bytes, { status: 200, headers: { ...headers('image/jpeg'), 'access-control-allow-origin': '*', 'content-length': String(bytes.length), 'cache-control': 'no-store' } });
  }
  const object = await media.get(ref);
  if (!object) return notFound();
  const type = MEDIA_TYPES[file![3]!]!, bytes = await publicImageBytes(object.body, type);
  if (!bytes) return notFound();
  const certificate = await db.first<{ result_sha256: string }>('SELECT result_sha256 FROM photo_certificates WHERE property_id = ? AND result_ref = ?', [propertyId, ref]);
  if (certificate) {
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (digest !== certificate.result_sha256) return notFound();
  }
  return new Response(request.method === 'HEAD' ? null : bytes, { status: 200, headers: { ...headers(type), ...cache, 'access-control-allow-origin': '*', 'content-length': String(bytes.length) } });
}

/** Métadonnées tirées de la même version que la page, notamment son prix, jamais d'une autre lecture publiée. */
function localizedReference(ref: ListingReference, input: m07.PageInput, language: PublicLanguage): ListingReference {
  const url = new URL(ref.canonical);
  const canonical = `${url.origin}${publicLanguagePath(language, url.pathname)}`;
  const p = input.payload;
  if (p.priceEur === null || !p.title || (p.state !== 'en_vente' && p.state !== 'sous_offre')) return { ...ref, canonical, link: `<${canonical}>; rel="canonical"` };
  const original = JSON.parse(ref.structuredData) as { contentLocation?: { address?: { addressLocality?: unknown } } };
  const city = original.contentLocation?.address?.addressLocality;
  const agentName = input.agent ? `${input.agent.firstName} ${input.agent.lastName}` : null;
  return { canonical, link: `<${canonical}>; rel="canonical"`, structuredData: listingStructuredData({ canonical, title: language === 'en' ? input.english?.title ?? p.title : p.title, priceEur: p.priceEur, state: p.state, city: typeof city === 'string' ? city : null, agentName }) };
}

/** Le lien canonique et les données structurées, posés en fin d'en-tête ; une page sans en-tête reste telle quelle. */
function withReference(html: string, ref: ListingReference, language: PublicLanguage): string {
  const at = html.indexOf('</head>');
  if (at < 0) return html;
  const canonical = new URL(ref.canonical);
  const path = language === 'en' ? canonical.pathname.slice(3) : canonical.pathname;
  const tags = publicLanguageLinks({ origin: canonical.origin, path: path as BilingualPath, language });
  return `${html.slice(0, at)}${tags}<script type="application/ld+json">${ref.structuredData}</script>${html.slice(at)}`;
}

/**
 * Le créneau d'un quart d'heure, en UTC : `AAAA-MM-JJTHH:MMZ`. En UTC, l'heure qui revient au changement d'heure
 * d'automne garde ses quatre créneaux, chacun distinct.
 */
export function quarterSlot(at: Date): string {
  const quarter = new Date(Math.floor(at.getTime() / 900_000) * 900_000);
  return `${quarter.toISOString().slice(0, 16)}Z`;
}

export const LISTING_SYNC_JOB = 'annonces.publication';

/**
 * Le passage de publication de chaque réseau, une seule fois par quart d'heure : le créneau est réservé avant de
 * lancer, deux déclencheurs en même temps n'en font qu'un. Une erreur va au journal, sans donnée [R13].
 */
export async function runListingSync(db: SqlDatabase, now: () => Date = () => new Date(), options: AnnonceOptions = {}): Promise<{ slot: string; ran: boolean; properties: number; failed: number }> {
  const at = now();
  const slot = quarterSlot(at);
  const claimed = await db.run('INSERT INTO scheduled_runs (job, slot, started_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [LISTING_SYNC_JOB, slot, at.toISOString()]);
  if (claimed.changes !== 1) return { slot, ran: false, properties: 0, failed: 0 };
  const journal = new SqlJournalStore(db);
  const store = new FicheClient(db, { now });
  const s = { db, journal, acces: new Acces(db, store, new FicheUnique(db, store, { now }), journal, { now }), now };
  let properties = 0;
  let failed = 0;
  let outcome: 'ok' | 'error' = 'ok';
  try {
    const networks = await db.all<{ id: string }>('SELECT id FROM networks ORDER BY id');
    for (const n of networks) {
      // Un réseau en panne n'empêche pas les autres de publier ; la panne va au journal, sans donnée [R13].
      try {
        // AU067 : les mêmes canaux et connecteurs que le retrait immédiat, pour que ce passage réessaie ses échecs.
        const r = await syncAnnonces(s, n.id, options);
        properties += r.properties;
        failed += r.failed;
      } catch (error) {
        outcome = 'error';
        await journalError(journal, 'system:planificateur', LISTING_SYNC_JOB, error, now);
      }
    }
  } catch (error) {
    outcome = 'error';
    await journalError(journal, 'system:planificateur', LISTING_SYNC_JOB, error, now);
  }
  await db.run('UPDATE scheduled_runs SET outcome = ?, finished_at = ? WHERE job = ? AND slot = ?', [outcome, now().toISOString(), LISTING_SYNC_JOB, slot]);
  return { slot, ran: true, properties, failed };
}
