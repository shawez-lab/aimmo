/**
 * Les routes et la page de l'espace client (EC06) [R160, R161, R163, R164, R165, R16, R26, R201, R13].
 *
 * - Route de l'agent, sous `/v1/espaces` : `POST /espaces/personnes/<id>/ouvrir` (agent du client ou direction), qui
 *   ouvre l'espace d'une personne partie à un dossier, avec la preuve de son accord [R03, R160].
 * - Pages du client, sous `/espace/`, sans clé d'API : la séance est un cookie `__Host-` (HttpOnly, Secure,
 *   SameSite=Strict) donné à l'ouverture du lien ; seule son empreinte est rangée [R160].
 *   - `GET /espace/` : l'espace du client, ou la demande de lien par adresse mail ;
 *   - `POST /espace/demande` : la demande de lien, avec la même réponse pour toute adresse [R160] ;
 *   - `GET /espace/<jeton>` : une page avec un bouton ; `POST /espace/<jeton>` ouvre le lien. Un lien n'est jamais
 *     consommé par un simple affichage : les robots qui ouvrent les liens des mails pour les vérifier ne le brûlent pas ;
 *   - `POST /espace/favori`, `POST /espace/sortie` : les gestes de la page, sans script ;
 *   - `GET /espace/releve` : le relevé prouvé, en texte (EC05) ; `GET|POST /espace/verifier` : sa vérification, pour
 *     tout le monde, qui ne dit que « intact, fait le … » ou « modifié » [R164] ;
 *   - `POST /espace/api/visite|offre|piece|alertes` : les gestes du client en JSON, chacun passé au module qui le tient
 *     [R165] ;
 *   - `GET /espace/cles?bien=<id>` : les clés d'un bien du vendeur (BR53), lues seulement quand il ouvre ce lien : qui
 *     les a prises, pour quoi, jusqu'à quand, et leur retour ; un partenaire dit par son métier et sa raison sociale,
 *     jamais un nom de personne [R272, R665, R161].
 * - Toute écriture du client vérifie que la requête vient de la page elle-même (`Origin` présent et égal) ; les
 *   gestes en JSON exigent en plus l'en-tête `x-aimmo-espace: 1`.
 * - La page suit le système de design, sans script, sans ressource extérieure, sous 14 Ko compressés [R201].
 *
 * Ce fichier ne touche à aucun fichier du socle ; EC07 (voie 1) le branchera au routeur et au Worker.
 */
import { appendEvent, renderPublicPage, type Acces, type JournalStore, type SqlDatabase, type Viewer } from '@aimmo/core';
import {
  EntreeEspace,
  EspaceAcquereur,
  EspaceProprietaire,
  EspaceVendeur,
  ReleveEspace,
  type ClientParties,
  type ClientViewer,
  type GestesAcquereur,
  type ReleveKey,
  type SourcesAcquereur,
  type SourcesProprietaire,
  type SourcesVendeur,
} from '../../core/src/espaces/index.ts';
import type { SellerKeyEntry } from '../../core/src/cles/cles.ts';
import type { MediaStore } from './vitrine.ts';
import { PHOTO_REF, thumbnailBytes, thumbnailKey } from './vignettes.ts';
import { SellerOfferResponses } from '../../core/src/offres/seller-responses.ts';

export const ESPACE_PATH = '/espace/';
export const SESSION_COOKIE = '__Host-aimmo_espace';
export const MAX_ESPACE_BODY_BYTES = 32 * 1024;
/** Un relevé à vérifier : quelques centaines de lignes. */
export const MAX_RELEVE_BYTES = 512 * 1024;
const ID = '([A-Za-z0-9_-]{1,64})';
const TOKEN = /^[a-z]{40}$/;

export interface EspacesServices {
  db: SqlDatabase;
  journal: JournalStore;
  now: () => Date;
  acces: Acces;
  /** Le réseau de la page publique : un Worker sert un réseau. */
  networkId: string;
  parties: ClientParties;
  vendeur: SourcesVendeur;
  proprietaire: SourcesProprietaire;
  acquereur: SourcesAcquereur;
  gestes: GestesAcquereur;
  /** DS082a · lecture de vignettes privées, après contrôle de la séance et de l'appartenance du bien. */
  media?: MediaStore;
  /** Les clés des biens du vendeur (BR53) ; absent : le suivi des clés n'est pas montré. */
  cles?: { forSeller(viewer: ClientViewer, propertyId: string): Promise<{ ok: true; value: SellerKeyEntry[] } | { ok: false; rule: 'R161'; code: string }> };
  /** Les clés du relevé ; vide : relevé indisponible [R164]. */
  releveKeys: readonly ReleveKey[];
  /** L'adresse de l'espace, en https, sans chiffre, terminée par `/espace/`. */
  baseUrl: string;
  newToken?: () => string;
  newId?: () => string;
}

type Role = Viewer['role'];

export interface EspacesRoute {
  method: 'GET' | 'POST';
  pattern: RegExp;
  name: string;
  roles: readonly Role[];
  handle: (s: EspacesServices, viewer: Viewer, params: string[], request: Request) => Promise<Response>;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });

async function readJson(request: Request, max = MAX_ESPACE_BODY_BYTES): Promise<Record<string, unknown> | null> {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return null;
  if (Number(request.headers.get('content-length') ?? '0') > max) return null;
  const text = await request.text();
  if (new TextEncoder().encode(text).length > max) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function readForm(request: Request, max = MAX_ESPACE_BODY_BYTES): Promise<URLSearchParams | null> {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/x-www-form-urlencoded')) return null;
  if (Number(request.headers.get('content-length') ?? '0') > max) return null;
  const text = await request.text();
  if (new TextEncoder().encode(text).length > max) return null;
  return new URLSearchParams(text);
}

/** Les objets métier, faits à chaque requête sur les mêmes services. */
export function espacesCore(s: EspacesServices) {
  const entree = new EntreeEspace(s.db, s.journal, s.parties, { now: s.now, baseUrl: s.baseUrl, ...(s.newToken ? { newToken: s.newToken } : {}), ...(s.newId ? { newId: s.newId } : {}) });
  return {
    entree,
    reponsesVendeur: new SellerOfferResponses(s.db, s.acces, s.journal, { now: s.now, ...(s.newId ? { newId: s.newId } : {}) }),
    vendeur: new EspaceVendeur(s.vendeur, s.journal, { now: s.now }),
    proprietaire: new EspaceProprietaire(s.proprietaire, s.journal, { now: s.now }),
    acquereur: new EspaceAcquereur(s.db, s.acquereur, s.gestes, s.journal, { now: s.now, ...(s.newId ? { newId: s.newId } : {}) }),
    releve: new ReleveEspace(s.releveKeys, s.journal, { now: s.now }),
  };
}

/* ---------- La route de l'agent ---------- */

/** Les routes de l'agent, prêtes pour le routeur du socle (EC07) : le rôle d'abord, son refus au journal [R16]. */
export function espacesRoutes(): EspacesRoute[] {
  const routes: EspacesRoute[] = [
    {
      method: 'POST',
      pattern: new RegExp(`^/espaces/personnes/${ID}/ouvrir$`),
      name: 'espaces.ouvrir',
      roles: ['agent', 'direction'],
      handle: async (s, v, [id], request) => {
        const body = await readJson(request);
        if (!body) return json(400, { ok: false, rule: null, code: 'invalid_body' });
        const r = await espacesCore(s).entree.invite(s.acces, v, id!, { consentProof: body.consentProof });
        if (r.ok) return json(200, { ok: true, mode: 'essai', data: r.value });
        return json(r.rule === 'R16' ? (r.code === 'unknown' ? 404 : 403) : r.rule ? 409 : 400, { ok: false, rule: r.rule, code: r.code });
      },
    },
    {
      // BR98 · au plafond, où en sont les liens de la personne (RC61) : des comptes et une heure, jamais un lien ni une adresse [R160, R13].
      method: 'GET',
      pattern: new RegExp(`^/espaces/personnes/${ID}/liens$`),
      name: 'espaces.liens',
      roles: ['agent', 'direction'],
      handle: async (s, v, [id]) => {
        const r = await espacesCore(s).entree.linkAllowance(s.acces, v, id!);
        if (r.ok) return json(200, { ok: true, mode: 'essai', data: r.value });
        return json(r.rule === 'R16' ? (r.code === 'unknown' ? 404 : 403) : r.rule ? 409 : 400, { ok: false, rule: r.rule, code: r.code });
      },
    },
  ];
  return routes.map((route) => ({
    ...route,
    handle: async (s, viewer, params, request) => {
      if (!route.roles.includes(viewer.role)) {
        await appendEvent(
          s.journal,
          { type: 'acces.refuse', actor: `${String(viewer.role)}:${viewer.userId}`, subject: `network:${viewer.networkId}`, data: { rule: 'R16', role: String(viewer.role), kind: route.name, code: 'role' } },
          s.now,
        );
        return json(403, { ok: false, rule: 'R16', code: 'role' });
      }
      return route.handle(s, viewer, params, request);
    },
  }));
}

/* ---------- Les pages du client ---------- */

const CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const PAGE_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'x-robots-tag': 'noindex, nofollow' };

const escape = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function page(status: number, title: string, body: string, headers: Record<string, string> = {}): Response {
  const css = '.vente-photo{margin:var(--e-4) 0}.vente-photo img{width:100%;max-width:calc(var(--e-4)*20);border-radius:var(--r-m)}.vente-photo figcaption{margin-top:var(--e-2)}.vente-fil{list-style:none;border-left:1px solid var(--trait);padding:0;margin:var(--e-4) 0}.vente-fil li{padding:var(--e-2) var(--e-4);position:relative}.vente-fil li:before{content:"";position:absolute;left:calc(var(--e-1)*-1);top:var(--e-4);width:var(--e-2);height:var(--e-2);border-radius:var(--r-rond);background:var(--accent)}.vente-fil time{display:block;font-size:var(--t-s);color:var(--doux)}';
  return new Response(renderPublicPage({ title, body, kicker: 'Votre espace' }).replace('</style>', `${css}</style>`), { status, headers: { ...PAGE_HEADERS, ...headers } });
}

const redirect = (location: string, headers: Record<string, string> = {}): Response => new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store', ...headers } });

const cookie = (token: string, maxAge: number): string => `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;

function sessionToken(request: Request): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === SESSION_COOKIE) {
      const t = v.join('=');
      return TOKEN.test(t) ? t : null;
    }
  }
  return null;
}

/**
 * Une écriture vient-elle de la page elle-même ? Les navigateurs envoient `Origin` avec chaque POST : il doit être
 * présent et égal à celui de l'espace ; absent, `null` ou d'un autre site, l'écriture est refusée.
 */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  return origin !== null && origin === new URL(request.url).origin;
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Une date de la base, lue à l'heure de Paris : « 8 juin 2027 », avec l'heure si elle compte. */
export function frenchDate(iso: string): string {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (day) return `${Number(day[3])} ${MONTHS[Number(day[2]) - 1]} ${day[1]}`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((p) => [p.type, p.value]));
  return `${Number(parts.day)} ${MONTHS[Number(parts.month) - 1]} ${parts.year} à ${parts.hour} h ${parts.minute}`;
}

const euros = (n: number): string => `${new Intl.NumberFormat('fr-FR').format(n)} €`;

type F = { value: unknown; source?: string; at?: string; label?: string };
const isF = (x: unknown): x is F => !!x && typeof x === 'object' && 'value' in x && ('source' in x || 'label' in x);

/**
 * DS079 · La preuve se donne à qui la demande : dans la page, une valeur se lit seule ; sa source et sa date sont juste
 * dessous, derrière « D’où viennent ces informations ? » [R163]. Rien n'est retiré de la page, et chaque valeur garde
 * sa propre preuve : le nom de son champ, sa source, sa date. Dans une liste, les preuves sont numérotées comme les
 * lignes : la preuve n° 2 est celle de la ligne n° 2, même quand deux lignes se ressemblent. Deux champs d'une même
 * ligne ne partagent une preuve que s'ils ont la même source et la même date.
 */
class Preuve {
  private readonly lines: Map<string, string[]>[] = [new Map()];
  /** La ligne suivante d'une liste : ses preuves sont données à part, sous son numéro. */
  next(): void {
    this.lines.push(new Map());
  }
  note(field: string, f: F): void {
    const by = this.lines[this.lines.length - 1]!;
    const key = `${f.source ?? ''}, ${frenchDate(f.at ?? '')}`;
    const fields = by.get(key) ?? [];
    if (!fields.includes(field)) fields.push(field);
    by.set(key, fields);
  }
  private static said(by: Map<string, string[]>): string[] {
    return [...by].map(([source, fields]) => `${escape(fields.join(', '))} : ${escape(source)}`);
  }
  /** Un bloc de faits : une preuve par champ. Une liste : une preuve par ligne, dans l'ordre et sous le numéro des lignes. */
  html(): string {
    const listed = this.lines.length > 1;
    const groups = listed ? this.lines.slice(1) : this.lines;
    if (groups.every((g) => g.size === 0)) return '';
    const capital = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
    const items = listed
      ? `<ol>${groups.map((g) => `<li>${g.size === 0 ? 'Aucune donnée communiquée.' : capital(Preuve.said(g).join(' ; '))}</li>`).join('')}</ol>`
      : `<ul>${Preuve.said(groups[0]!).map((line) => `<li>${line}</li>`).join('')}</ul>`;
    return `<details class="preuve"><summary>D’où viennent ces informations ?</summary>${items}</details>`;
  }
}

/** La valeur d'une donnée, en mots, déjà sûre pour la page ; `null` si elle n'est pas communiquée. */
function plain(f: unknown, money = false): string | null {
  if (!isF(f) || f.value === null) return null;
  const v = f.value;
  const text =
    typeof v === 'boolean'
      ? v
        ? 'oui'
        : 'non'
      : typeof v === 'number'
        ? money
          ? euros(v)
          : new Intl.NumberFormat('fr-FR').format(v)
        : Array.isArray(v)
          ? v.length === 0
            ? 'aucune'
            : v.map((x) => escape(String(x))).join(', ')
          : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)
            ? frenchDate(v)
            : typeof v === 'object' && v && 'lowEur' in v
              ? `de ${euros((v as unknown as { lowEur: number }).lowEur)} à ${euros((v as unknown as { highEur: number }).highEur)} le m²`
              : String(v);
  return Array.isArray(v) ? text : escape(text);
}

/** Une donnée, seule ; sa source et sa date vont à la preuve du bloc, sous le nom de son champ. Absente : « non communiquée » [R163]. */
function shown(f: unknown, proof: Preuve, label: string, money = false): string {
  const text = plain(f, money);
  if (text === null) return '<span class="doux">non communiquée</span>';
  proof.note(label, f as F);
  return text;
}

const row = (label: string, value: string): string => `<dt>${escape(label)}</dt><dd>${value}</dd>`;

/**
 * Les listes d'un bloc : une liste remplie a son titre, ses lignes et sa preuve ; les listes vides ne prennent plus un
 * titre chacune, leurs phrases se lisent ensemble à la fin.
 */
class Listes {
  private readonly full: string[] = [];
  private readonly empty: string[] = [];
  add(title: string, items: string[], none: string, proof: Preuve): void {
    if (items.length === 0) {
      if (none) this.empty.push(none);
    } else this.full.push(`<h3>${escape(title)}</h3><ol>${items.join('')}</ol>${proof.html()}`);
  }
  html(): string {
    return `${this.full.join('')}${this.empty.length > 0 ? `<p class="doux">${this.empty.map(escape).join(' ')}</p>` : ''}`;
  }
}

/** « Votre bien à Dijon », et sa référence dessous : le client lit son bien, pas un code (DS080). */
const bienTitle = (reference: string, city: string): string => `<h2>Votre bien${city && city !== 'non communiquée' ? ` à ${escape(city)}` : ''}</h2><p class="doux">Réf. ${escape(reference)}</p>`;

function sellerHtml(biens: Extract<Awaited<ReturnType<EspaceVendeur['vue']>>, { ok: true }>['value'], keys: boolean, photos: ReadonlySet<string>): string {
  return biens
    .map((b) => {
      const facts = new Preuve();
      const summary = new Preuve();
      const photo = photos.has(b.propertyId)
        ? `<figure class="vente-photo"><img src="${ESPACE_PATH}photo?bien=${encodeURIComponent(b.propertyId)}" alt="Photo de votre bien" width="320" height="240" loading="lazy" decoding="async"><figcaption class="doux">Photo de votre bien</figcaption></figure>`
        : `<p class="doux">${b.photo.value === null ? 'Photo non communiquée.' : 'Photo indisponible pour le moment.'}</p>`;
      if (photos.has(b.propertyId)) summary.note('Photo du bien', b.photo);
      const progress = b.milestones.length > 0 ? `<ol class="vente-fil">${b.milestones.map((f) => `<li>${shown(f, summary, 'Avancement')}${f.value !== null ? `<time datetime="${escape(f.at)}">${escape(frenchDate(f.at))}</time>` : ''}</li>`).join('')}</ol>` : '<p class="doux">Avancement non communiqué.</p>';
      const top = `<p>${shown(b.address, summary, 'Adresse du bien')}</p>${photo}<h3>Où en est votre vente</h3>${progress}<h3>Prochaine étape</h3><p>${shown(b.nextStep.label, summary, 'Prochaine étape')}${b.nextStep.at.value !== null ? ` · ${shown(b.nextStep.at, summary, 'Date prévue')}` : ''}</p><h3>Votre agent immobilier</h3><p>${shown(b.agent.name, summary, 'Agent immobilier')}<br>Téléphone : ${shown(b.agent.phone, summary, 'Téléphone professionnel')}<br>Mail : ${shown(b.agent.email, summary, 'Mail professionnel')}</p>${summary.html()}`;
      const dl = `<dl>${row('Statut', shown(b.status, facts, 'Statut'))}${row('Prix du mandat', shown(b.price, facts, 'Prix du mandat', true))}${row('Acte au plus tôt', shown(b.deed.date, facts, 'Acte au plus tôt'))}${row('Ce qui le retient', shown(b.deed.holds, facts, 'Ce qui le retient'))}</dl>${facts.html()}`;
      const lists = new Listes();
      const visits = new Preuve();
      lists.add('Visites', b.visits.map((v) => (visits.next(), `<li>${shown(v.at, visits, 'date')} · ${shown(v.state, visits, 'état')}<br>${shown(v.report, visits, 'compte rendu')}</li>`)), 'Aucune visite pour l’instant.', visits);
      const offers = new Preuve();
      lists.add('Offres', b.offers.map((o) => (offers.next(), `<li>${shown(o.amount, offers, 'montant', true)} · net vendeur ${shown(o.netSeller, offers, 'net vendeur', true)} · ${shown(o.state, offers, 'état')}<br>Reçue le ${shown(o.receivedAt, offers, 'réception')} · conditions : ${shown(o.conditions, offers, 'conditions')} · valable jusqu’au ${shown(o.validUntil, offers, 'validité')}${/^[A-Za-z0-9_-]{1,64}$/.test(o.id) ? `<br><a href="${ESPACE_PATH}offre?offre=${encodeURIComponent(o.id)}">Ma réponse à cette offre</a>` : ''}</li>`)), 'Aucune offre pour l’instant.', offers);
      const documents = new Preuve();
      lists.add('Documents', b.documents.map((d) => (documents.next(), `<li>${escape(d.title)} · ${shown(d.signature, documents, 'signature')}${d.number.value === null ? '' : ` · n° ${shown(d.number, documents, 'numéro')}`}</li>`)), 'Aucun document.', documents);
      const appointments = new Preuve();
      lists.add('Rendez-vous', b.appointments.map((a) => (appointments.next(), `<li>${escape(a.kind)} · ${shown(a.at, appointments, 'date')} · ${shown(a.state, appointments, 'état')}</li>`)), 'Aucun rendez-vous.', appointments);
      const points = new Preuve();
      lists.add('Points de la semaine', b.weeklyPoints.map((w) => (points.next(), `<li>${shown(w.weekOf, points, 'semaine')}<br>${shown(w.text, points, 'texte')}</li>`)), 'Aucun point pour l’instant.', points);
      return `<section>${bienTitle(b.reference, b.city)}${top}${keys ? `<p><a href="${ESPACE_PATH}cles?bien=${encodeURIComponent(b.propertyId)}">Qui a les clés de ce bien</a></p>` : ''}${dl}${lists.html()}</section>`;
    })
    .join('');
}

function ownerHtml(biens: Extract<Awaited<ReturnType<EspaceProprietaire['vue']>>, { ok: true }>['value']): string {
  return biens
    .map((b) => {
      const rentals = b.rentals
        .map((r) => {
          const facts = new Preuve();
          const dl = `<h3>Location ouverte le ${shown(r.openedAt, facts, 'Ouverture')}</h3><dl>${row('État', shown(r.state, facts, 'État'))}${row('Loyer du bail', shown(r.lease.rent, facts, 'Loyer du bail', true))}${row('Bail signé le', shown(r.lease.signedAt, facts, 'Bail signé le'))}${row('Dossiers encore incomplets', String(r.waiting))}</dl>${facts.html()}`;
          const lists = new Listes();
          const applications = new Preuve();
          lists.add('Candidatures complètes, dans l’ordre d’arrivée', r.applications.map((a) => (applications.next(), `<li>N° ${a.rank} · reçue le ${shown(a.receivedAt, applications, 'réception')} · ${a.guarantors} garant${a.guarantors > 1 ? 's' : ''}<br>${a.pieces.map((x) => escape(x.label)).join(' ; ') || 'aucune pièce'}</li>`)), 'Aucune candidature complète pour l’instant.', applications);
          return `${dl}${lists.html()}`;
        })
        .join('');
      const worth = new Preuve();
      const value = b.value ? `<dl>${row(`Valeur à ${b.value.city}`, shown(b.value.range, worth, 'Valeur'))}${row('Sources', b.value.sources.map(escape).join(' ; '))}</dl>${worth.html()}` : '';
      const lists = new Listes();
      const documents = new Preuve();
      lists.add('Vos documents', b.documents.map((d) => (documents.next(), `<li>${escape(d.title)} · ${shown(d.addedAt, documents, 'ajout')}</li>`)), 'Aucun document.', documents);
      return `<section>${bienTitle(b.reference, b.city)}${value}${rentals}${lists.html()}</section>`;
    })
    .join('');
}

function buyerHtml(v: Extract<Awaited<ReturnType<EspaceAcquereur['vue']>>, { ok: true }>['value']): string {
  const lists = new Listes();
  const proposed = new Preuve();
  const props = v.properties.map(
    (p) => (proposed.next(), `<li><strong>${escape(p.kind)} à ${escape(p.city)}</strong> · ${shown(p.price, proposed, 'prix', true)} · ${shown(p.surface, proposed, 'surface')} m²<br><span class="doux">Réf. ${escape(p.reference)}</span>${
      p.investor ? `<br>Rendement brut ${shown(p.investor.grossYield, proposed, 'rendement brut')} points de base · hypothèses : ${p.investor.hypotheses.map(escape).join(' ; ')}` : ''
    }<form method="post" action="${ESPACE_PATH}favori"><input type="hidden" name="bien" value="${escape(p.propertyId)}"><input type="hidden" name="favori" value="${p.favorite ? 'non' : 'oui'}"><button type="submit" class="secondaire">${p.favorite ? 'Retirer des favoris' : 'Mettre en favori'}</button></form></li>`),
  );
  lists.add('Biens proposés', props, 'Aucun bien proposé pour l’instant.', proposed);
  const visits = new Preuve();
  lists.add('Vos visites', v.visits.map((x) => (visits.next(), `<li>${shown(x.at, visits, 'date')} · ${shown(x.state, visits, 'état')}</li>`)), 'Aucune visite.', visits);
  const offers = new Preuve();
  lists.add('Vos offres', v.offers.map((x) => (offers.next(), `<li>${shown(x.amount, offers, 'montant', true)} · ${shown(x.state, offers, 'état')}</li>`)), 'Aucune offre.', offers);
  const files = new Preuve();
  lists.add('Vos dossiers', v.files.map((f) => (files.next(), `<li>Acte au plus tôt : ${shown(f.deedDate, files, 'acte au plus tôt')} · prêt : ${shown(f.loan, files, 'prêt')}<br>${f.pieces.map((x) => `${escape(x.kind)} : ${shown(x.state, files, x.kind)}`).join(' ; ')}</li>`)), 'Aucun dossier.', files);
  const rentals = new Preuve();
  if (v.rentals.length > 0) lists.add('Vos candidatures', v.rentals.map((r) => (rentals.next(), `<li>${escape(r.reference)} à ${escape(r.city)} · ${shown(r.state, rentals, 'état')}</li>`)), '', rentals);
  return `<section><h2>Votre recherche</h2><p>Alertes : ${v.alerts.requested ? 'demandées' : 'non demandées'}.</p>${lists.html()}</section>`;
}

/** Au plus tant de sorties dans la page, les plus récentes : la page tient son budget [R201]. */
export const MAX_KEY_ENTRIES = 50;

const APPOINTMENT_STATE: Record<NonNullable<SellerKeyEntry['appointment']>['state'], string> = { prevu: 'prévu', fait: 'fait', absent: 'personne n’est venu', annule: 'annulé' };

/** Les clés d'un bien, dites au vendeur : jamais le nom d'un visiteur ni d'une personne chez un partenaire [R272, R665]. */
function keysHtml(entries: readonly SellerKeyEntry[]): string {
  if (entries.length === 0) return '<p>Aucune clé de ce bien n’est sortie de l’agence depuis votre mandat.</p>';
  const items = entries.slice(0, MAX_KEY_ENTRIES).map((e) => {
    const who = e.partner
      ? `Remis à ${escape(e.partner.businessName)} (${escape(e.partner.trade.toLowerCase())}), sous la responsabilité de ${escape(e.agent)}`
      : `Pris par ${escape(e.agent)}`;
    const rdv = e.appointment ? `<br>Rendez-vous du ${escape(frenchDate(e.appointment.start))} au ${escape(frenchDate(e.appointment.end))} · ${APPOINTMENT_STATE[e.appointment.state]}` : '';
    const back = e.lost ? '<strong>Déclaré perdu</strong>' : e.returnedAt ? `Rendu le ${escape(frenchDate(e.returnedAt))}` : '<strong>Pas encore rendu</strong>';
    return `<li><strong>Trousseau n° ${e.number}</strong> · ${escape(e.label)}<br>${who}, le ${escape(frenchDate(e.takenAt))}, pour : ${escape(e.purpose)}${rdv}<br>${back}</li>`;
  });
  const older = entries.length - MAX_KEY_ENTRIES;
  return `<p>Chaque sortie d’une clé depuis votre mandat, de la plus récente à la plus ancienne. Le nom d’un visiteur n’est jamais montré.</p><ul>${items.join('')}</ul>${
    older > 0 ? `<p class="doux">Et ${older} sortie${older > 1 ? 's' : ''} plus ancienne${older > 1 ? 's' : ''}, que votre agent peut vous détailler.</p>` : ''
  }`;
}

const requestForm = (message = ''): string =>
  `${message}<p>Recevez par mail un lien personnel pour entrer dans votre espace. Il est valable 30 minutes et ne sert qu’une fois.</p><form method="post" action="${ESPACE_PATH}demande"><label for="adresse">Votre adresse mail</label><input id="adresse" name="adresse" type="email" autocomplete="email" required maxlength="254"><button type="submit">Recevoir mon lien</button></form><p><a href="${ESPACE_PATH}verifier">Vérifier un relevé</a></p>`;

/** Ce que voit un client dans sa séance : chacune de ses vues, selon ses côtés. */
async function spaceHtml(s: EspacesServices, viewer: ClientViewer): Promise<{ html: string; views: Record<string, unknown> }> {
  const c = espacesCore(s);
  const views: Record<string, unknown> = {};
  let html = '';
  if (viewer.sides.includes('vendeur')) {
    const r = await c.vendeur.vue(viewer);
    if (r.ok) {
      views.vente = r.value;
      const photos = new Set<string>();
      for (const property of r.value) {
        if (!s.media || property.photo.value === null || PHOTO_REF.exec(property.photo.value)?.[1] !== property.propertyId) continue;
        try {
          const object = await s.media.get(thumbnailKey(property.photo.value));
          if (object && await thumbnailBytes(object.body)) photos.add(property.propertyId);
        } catch {
          await appendEvent(s.journal, { type: 'espaces.source_indisponible', actor: `client:${viewer.sessionId}`, subject: `property:${property.propertyId}`, data: { source: 'photo', code: 'stockage_indisponible' } }, s.now);
        }
      }
      html += sellerHtml(r.value, !!s.cles, photos);
    }
  }
  if (viewer.sides.some((x) => x === 'proprietaire' || x === 'bailleur')) {
    const r = await c.proprietaire.vue(viewer);
    if (r.ok) {
      views.propriete = r.value;
      html += ownerHtml(r.value);
    }
  }
  if (viewer.sides.some((x) => x === 'acquereur' || x === 'investisseur' || x === 'candidat_locataire')) {
    const r = await c.acquereur.vue(viewer);
    if (r.ok) {
      views.recherche = r.value;
      html += buyerHtml(r.value);
    }
  }
  return { html, views };
}

/** Les refus du module, sans exposer un état interne ni le dossier d'une autre personne. */
function sellerResponseReason(code: string): string {
  const reasons: Record<string, string> = {
    invalid: 'Choisissez votre accord ou votre refus avec les boutons de la page.',
    expired: 'Cette offre est échue. Aucune nouvelle réponse ne peut être enregistrée ici.',
    withdrawn: 'Ce bien n’est plus en vente. Aucune nouvelle réponse ne peut être enregistrée ici.',
    not_transmitted: 'Votre agent immobilier doit encore vous présenter cette offre.',
    already_decided: 'Cette offre a déjà reçu une réponse. Votre agent immobilier vous confirme la suite.',
    already_answered: 'Votre réponse personnelle est déjà enregistrée. Elle reste telle que vous l’avez donnée.',
    negotiating: 'Une proposition est en cours. Relisez-la avec votre agent immobilier.',
    other_accepted: 'Une autre offre a été retenue pour ce bien. Votre agent immobilier vous confirme la suite.',
    offer_changed: 'La situation de cette offre a changé. Rouvrez la page avant de répondre.',
  };
  return reasons[code] ?? 'La réponse n’est pas enregistrée. Revenez à votre espace et réessayez.';
}

/** Une page de l'espace client, ou `null` si l'adresse n'est pas à lui. */
export async function handleEspacePublic(request: Request, s: EspacesServices): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== ESPACE_PATH.slice(0, -1) && !url.pathname.startsWith(ESPACE_PATH)) return null;
  const path = url.pathname === ESPACE_PATH.slice(0, -1) ? '' : url.pathname.slice(ESPACE_PATH.length);
  const method = request.method;
  const c = espacesCore(s);
  const writing = method === 'POST';
  if (writing && !sameOrigin(request)) return page(403, 'Requête refusée', '<p>Revenez à votre espace et utilisez ses boutons.</p>');
  const session = async (): Promise<ClientViewer | null> => {
    const t = sessionToken(request);
    const viewer = t ? await c.entree.session(t) : null;
    return viewer?.networkId === s.networkId ? viewer : null;
  };

  if (path === 'offre') {
    if (method !== 'GET' && method !== 'HEAD' && !writing) return page(405, 'Méthode non admise', '<p>Utilisez les boutons de votre espace.</p>');
    const viewer = await session();
    if (!viewer) return redirect(ESPACE_PATH);
    const asked = url.searchParams.get('offre') ?? '';
    const id = url.searchParams.size === 1 && /^[A-Za-z0-9_-]{1,64}$/.test(asked) ? asked : '?';
    const back = `<p><a href="${ESPACE_PATH}">Revenir à votre espace</a></p>`;
    if (writing) {
      const form = await readForm(request);
      const input = form?.size === 1 && form.has('choix') ? { outcome: form.get('choix') } : { invalid_form: true };
      const r = await c.reponsesVendeur.respond(viewer, id, input);
      if (r.ok) return redirect(`${ESPACE_PATH}offre?offre=${encodeURIComponent(id)}`);
      if (r.rule === 'R161') return page(403, 'Offre non visible', `<p>Cette offre n’est pas accessible dans votre espace.</p>${back}`);
      return page(r.code === 'invalid' ? 400 : 409, 'Réponse non enregistrée', `<p>${escape(sellerResponseReason(r.code))}</p><p><a href="${ESPACE_PATH}offre?offre=${encodeURIComponent(id)}">Revoir cette offre</a></p>${back}`);
    }
    const r = await c.reponsesVendeur.forSeller(viewer, id);
    if (!r.ok) return page(403, 'Offre non visible', `<p>Cette offre n’est pas accessible dans votre espace.</p>${back}`);
    const o = r.value;
    const conditions: Record<string, string> = { pret: 'prêt immobilier', vente_autre_bien: 'vente d’un autre bien', permis_construire: 'permis de construire', certificat_urbanisme: 'certificat d’urbanisme', autre: 'autre condition à relire avec votre agent immobilier' };
    const facts = `<p>Montant de l’offre reçue<br><strong>${escape(o.amountEur.toLocaleString('fr-FR'))} €</strong></p><p>Reçue le ${escape(frenchDate(o.receivedAt))}<br>Valable jusqu’au ${escape(frenchDate(o.validUntil))}</p><p>Conditions : ${escape(o.conditions.length ? o.conditions.map((kind) => conditions[kind] ?? 'non communiquée').join(', ') : 'sans condition suspensive')}</p><details><summary>Source et date de l’offre</summary><p>Source : registre des offres<br>Rangée le ${escape(frenchDate(o.recordedAt))}</p></details>`;
    const note = '<p>Vous répondez pour vous. Les autres vendeurs répondent de leur côté. Ce geste ne crée aucune signature.</p>';
    const response = o.response
      ? `<p role="status">${o.response.outcome === 'acceptee' ? 'Votre accord personnel est enregistré' : 'Votre refus personnel est enregistré'} le ${escape(frenchDate(o.response.respondedAt))}.</p><details><summary>Source et date de votre réponse</summary><p>Source : votre réponse dans l’espace<br>Rangée le ${escape(frenchDate(o.response.respondedAt))}</p></details>`
      : o.mayRespond
        ? `<p>Votre agent immobilier conserve l’offre reçue et ses conditions complètes. Vérifiez-les avec lui avant de répondre.</p><form method="post" action="${ESPACE_PATH}offre?offre=${encodeURIComponent(id)}"><button name="choix" value="acceptee" type="submit" class="secondaire">Indiquer mon accord</button><button name="choix" value="refusee" type="submit" class="secondaire">Indiquer mon refus</button></form>`
        : `<p>${escape(sellerResponseReason(o.reason ?? 'offer_changed'))}</p>`;
    return page(200, 'Ma réponse à cette offre', `<section>${facts}${note}${response}</section>${back}`);
  }

  if (path === 'photo' && (method === 'GET' || method === 'HEAD')) {
    const privateHeaders = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin', 'x-robots-tag': 'noindex, nofollow' };
    const missing = (status = 404) => new Response(method === 'HEAD' ? null : 'Photo indisponible.', { status, headers: privateHeaders });
    const viewer = await session();
    if (!viewer) return missing(401);
    const asked = url.searchParams.get('bien') ?? '';
    const id = url.searchParams.size === 1 && /^[A-Za-z0-9_-]{1,64}$/.test(asked) ? asked : '?';
    const property = await c.vendeur.photoRef(viewer, id);
    if (!property.ok || property.value === null || !s.media) return missing();
    const ref = property.value;
    if (PHOTO_REF.exec(ref)?.[1] !== id) return missing();
    const object = await s.media.get(thumbnailKey(ref));
    const bytes = object ? await thumbnailBytes(object.body) : null;
    if (!bytes) return missing();
    return new Response(method === 'HEAD' ? null : bytes, { headers: { ...privateHeaders, 'content-type': 'image/jpeg', 'content-length': String(bytes.length) } });
  }

  if (path === '' && (method === 'GET' || method === 'HEAD')) {
    const viewer = await session();
    if (!viewer) return page(200, 'Votre espace', requestForm());
    const { html } = await spaceHtml(s, viewer);
    const releve = c.releve.available ? `<p><a href="${ESPACE_PATH}releve">Télécharger le relevé prouvé de mon espace</a></p>` : '';
    return page(200, 'Votre espace', `${html || '<p>Rien à montrer pour l’instant.</p>'}${releve}<form method="post" action="${ESPACE_PATH}sortie"><button type="submit" class="discret">Me déconnecter</button></form>`);
  }

  if (path === 'demande' && writing) {
    const form = await readForm(request);
    await c.entree.requestLink(s.networkId, form?.get('adresse') ?? null);
    // La même réponse pour toute adresse, connue ou non [R160].
    return page(200, 'Votre demande est arrivée', '<p>Si cette adresse a un espace, un lien personnel vient d’y partir. Il est valable 30 minutes. Pensez à regarder vos courriers indésirables.</p>');
  }

  if (TOKEN.test(path)) {
    if (method === 'GET' || method === 'HEAD') {
      // Un simple affichage ne brûle pas le lien : seul le bouton l'ouvre.
      return page(200, 'Entrer dans votre espace', `<p>Ce lien vous est personnel.</p><form method="post" action="${ESPACE_PATH}${path}"><button type="submit">Entrer dans mon espace</button></form>`);
    }
    if (!writing) return page(405, 'Méthode non admise', '<p>Utilisez le bouton de la page.</p>');
    const opened = await c.entree.open(path);
    if (!opened.ok) return page(410, 'Ce lien n’est plus valable', requestForm('<p>Un lien ne sert qu’une fois, pendant 30 minutes. Demandez-en un nouveau.</p>'));
    const maxAge = Math.max(60, Math.floor((Date.parse(opened.value.expiresAt) - s.now().getTime()) / 1000));
    return redirect(ESPACE_PATH, { 'set-cookie': cookie(opened.value.sessionToken, maxAge) });
  }

  if (path === 'sortie' && writing) {
    const t = sessionToken(request);
    if (t) await c.entree.close(t);
    return redirect(ESPACE_PATH, { 'set-cookie': `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
  }

  if (path === 'favori' && writing) {
    const viewer = await session();
    if (!viewer) return redirect(ESPACE_PATH);
    const form = await readForm(request);
    const property = form?.get('bien') ?? '';
    if (form?.get('favori') === 'non') await c.acquereur.removeFavorite(viewer, property);
    else await c.acquereur.addFavorite(viewer, property);
    return redirect(ESPACE_PATH);
  }

  if (path === 'releve' && (method === 'GET' || method === 'HEAD')) {
    const viewer = await session();
    if (!viewer) return redirect(ESPACE_PATH);
    if (!c.releve.available) return page(503, 'Relevé indisponible', '<p>Le relevé n’est pas encore disponible. Votre espace reste lisible.</p>');
    const { views } = await spaceHtml(s, viewer);
    const made = await c.releve.make(viewer, 'votre espace', views);
    if (!made) return page(503, 'Relevé indisponible', '<p>Le relevé n’est pas encore disponible.</p>');
    return new Response(made.text, {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'attachment; filename="releve-espace.txt"', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  }

  if (path === 'verifier') {
    if (method === 'GET' || method === 'HEAD') {
      return page(200, 'Vérifier un relevé', `<p>Collez le relevé tel que vous l’avez reçu. La vérification dit seulement s’il est intact et quand il a été fait.</p><form method="post" action="${ESPACE_PATH}verifier"><label for="releve">Le relevé</label><textarea id="releve" name="releve" required rows="10"></textarea><button type="submit">Vérifier</button></form>`);
    }
    if (!writing) return page(405, 'Méthode non admise', '<p>Utilisez le bouton de la page.</p>');
    const form = await readForm(request, MAX_RELEVE_BYTES);
    const result = await c.releve.verify(form?.get('releve') ?? null);
    return result.status === 'intact'
      ? page(200, 'Relevé intact', `<p>Ce relevé est intact. Il a été fait le ${escape(frenchDate(result.madeAt))}.</p>`)
      : page(200, 'Relevé modifié', '<p>Ce relevé ne correspond pas à celui que le réseau a fait : il a été modifié, ou ce n’est pas un relevé d’AIMMO.</p>');
  }

  if (path === 'cles' && (method === 'GET' || method === 'HEAD')) {
    const viewer = await session();
    if (!viewer) return redirect(ESPACE_PATH);
    const back = `<p><a href="${ESPACE_PATH}">Revenir à votre espace</a></p>`;
    if (!s.cles) return page(503, 'Suivi des clés indisponible', `<p>Le suivi des clés n’est pas encore disponible dans votre espace. Votre agent peut vous dire qui a vos clés.</p>${back}`);
    const asked = url.searchParams.get('bien') ?? '';
    // Un identifiant mal formé n'entre jamais au journal tel quel : il est lu comme « ? », qu'aucun bien ne porte, et
    // son refus est écrit comme les autres [R16].
    const r = await s.cles.forSeller(viewer, /^[A-Za-z0-9_-]{1,64}$/.test(asked) ? asked : '?');
    // Un bien qui n'est pas le sien, ou plus depuis son mandat : la même réponse, rien sur le bien [R161].
    if (!r.ok) return page(403, 'Clés non visibles', `<p>Vous voyez seulement les clés d’un bien dont vous êtes aujourd’hui le vendeur, depuis votre mandat.</p>${back}`);
    return page(200, 'Les clés de mon bien', `${keysHtml(r.value)}${back}`);
  }

  const geste = /^api\/(visite|offre|piece|alertes)$/.exec(path);
  if (geste && writing) {
    if (request.headers.get('x-aimmo-espace') !== '1') return json(403, { ok: false, rule: null, code: 'origin' });
    const viewer = await session();
    if (!viewer) return json(401, { ok: false, rule: 'R160', code: 'session' });
    const body = await readJson(request);
    if (!body) return json(400, { ok: false, rule: null, code: 'invalid_body' });
    const kind = geste[1]!;
    // Une pièce vise un dossier, une visite ou une offre un bien : chacun son seul champ.
    const field = kind === 'piece' ? body.fileId : body.propertyId;
    const target = typeof field === 'string' ? field : '';
    const input = typeof body.input === 'object' && body.input !== null && !Array.isArray(body.input) ? (body.input as Record<string, unknown>) : {};
    const r =
      kind === 'visite'
        ? await c.acquereur.bookVisit(viewer, target, input)
        : kind === 'offre'
          ? await c.acquereur.writeOffer(viewer, target, input)
          : kind === 'piece'
            ? await c.acquereur.addFinancingPiece(viewer, target, input)
            : await c.acquereur.requestAlerts(viewer, input);
    if (r.ok) return json(200, { ok: true, mode: 'essai', data: r.value });
    return json(r.rule === 'R161' || r.rule === 'R165' ? 403 : r.code === 'agenda_indisponible' ? 503 : r.rule ? 409 : 400, { ok: false, rule: r.rule, code: r.code });
  }

  return page(404, 'Page inconnue', `<p>Cette page n’existe pas. <a href="${ESPACE_PATH}">Revenir à votre espace</a></p>`);
}
