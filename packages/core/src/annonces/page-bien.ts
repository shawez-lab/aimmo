/**
 * Page du bien et fiche imprimable à la marque de l'agent (M07, P05) [R43, R46].
 *
 * Les deux sont rendues depuis la dernière version publiée (P04), jamais depuis un brouillon : prix, état, texte et
 * mentions sont donc partout les mêmes, et se mettent à jour d'eux-mêmes à chaque nouvelle version. Une annonce
 * retirée ne montre plus rien du bien. Aucune adresse, aucun nom du vendeur : la version publiée n'en porte pas [R46].
 * Tout texte est échappé.
 *
 * Le dessin suit le système de design d'AIMMO (Z03). La page vend le bien (DS072) : la photo d'abord et en grand, une
 * galerie qui se feuillette, l'état, le titre, le prix en grands chiffres, les faits en une ligne, le texte, les mentions
 * lisibles et jamais cachées, puis l'agent et ses deux gestes. Téléphone d'abord, sans script ; la fiche imprimable
 * tient sur une feuille A4 quand le texte le permet, deux au plus, et la première porte toujours le prix et les mentions.
 */
import type { Acces } from '../acces/acces.ts';
import type { Viewer } from '../acces/droits.ts';
import type { SqlDatabase } from '../db/sql.ts';
import { LOGO_SVG, DESIGN_CSS, ETIQUETTES_CSS, LIEN_CSS, PRINT_DESIGN_CSS, THEME_COLOR } from '../design/systeme.ts';
import { escapeHtml } from '../documents/modeles.ts';
import { appendEvent } from '../journal/journal.ts';
import type { JournalStore } from '../journal/types.ts';
import { DEFAULT_PROFESSIONAL_TITLE, professionalTitle, type ProfessionalTitle } from '../attirer/qualite.ts';
import { TextesPortails } from '../diffusion/textes.ts';
import type { PublishedMedia } from './medias.ts';
import { energyLabels } from './etiquettes.ts';
import { SURFACE_DISPLAY, SURFACE_LABEL } from './fiche-bien.ts';
import { energyClassesOf, euros } from './mentions.ts';
import type { ListingPayload, ListingState } from './publication.ts';
import { AnnoncesTraduites } from './traductions.ts';
import { publicLanguageSwitch, publicText, type PublicLanguage } from '../attirer/langues.ts';
import { CURRENCY_CSS, currencyControl, currencyPrice, type CurrencyView } from '../attirer/devises-affichage.ts';

export interface AgentCard {
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  /** Le titre réglé par la direction (AU012) ; sans lui, « agent immobilier » [R07]. */
  title?: ProfessionalTitle;
}

export interface PageInput {
  propertyId?: string;
  language?: PublicLanguage;
  currency?: CurrencyView;
  /** Texte validé pour le brouillon exact de cette version publiée ; jamais un remplacement du prix ni des mentions. */
  english?: { title: string; body: string; validatedAt: string } | null;
  payload: ListingPayload;
  agent: AgentCard | null;
  /** Les photos de la version publiée, dans l'ordre, avec leur mention [R48] et leur légende [R478] quand elle est faite. */
  photos: (PublishedMedia & { caption?: string | null })[];
}

const STATE_LABEL: Record<ListingState, string> = { en_vente: 'En vente', sous_offre: 'Sous offre', vendu: 'Vendu', retiree: 'Retiré de la vente' };
const MAX_PRINT_PHOTOS = 4;

const PHONE = /^\+?[0-9 .]{6,20}$/;
const EMAIL = /^[^\s@<>"']{1,64}@[A-Za-z0-9.-]{1,60}\.[A-Za-z]{2,}$/;

const mediaUrl = (ref: string): string => `/medias/${ref.split('/').map(encodeURIComponent).join('/')}`;

/**
 * La page du bien : la base du système de design d'AIMMO (Z03), puis sa mise en page, en jetons [R201]. DS072 : la photo
 * d'abord et en grand, une galerie qui se feuillette du doigt, les faits en une ligne, le prix, le texte, les mentions
 * lisibles et jamais cachées, puis l'agent et ses deux gestes, qui restent au pied de l'écran sur téléphone.
 */
const CSS =
  DESIGN_CSS +
  ETIQUETTES_CSS +
  LIEN_CSS +
  CURRENCY_CSS +
  `.tete{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:var(--e-4);padding:var(--e-4)}
.ref{overflow-wrap:anywhere;margin:0;font-size:var(--t-xs);color:var(--doux)}
main{max-width:72rem;margin:0 auto;padding:0 var(--e-4) var(--e-6)}
.photos{display:flex;gap:var(--e-2);margin:0 calc(-1 * var(--e-4));padding:0 var(--e-4);list-style:none;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding:0 var(--e-4)}
.photos li{position:relative;flex:0 0 88%;margin:0;scroll-snap-align:start}.photos li:only-child{flex-basis:100%}
.photos img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;background:var(--trait)}
.virtuel{position:absolute;left:var(--e-2);top:var(--e-2);background:var(--encre);color:var(--papier);font-size:var(--t-xs);font-weight:700;padding:2px var(--e-2);border-radius:var(--r-s);letter-spacing:.04em}
.legende{display:block;font-size:var(--t-xs);color:var(--doux);padding-top:var(--e-1)}
.etat{display:inline-block;margin-top:var(--e-5);padding:2px var(--e-2);border:1px solid var(--encre);border-radius:var(--r-s);font-size:var(--t-xs);font-weight:500;letter-spacing:.04em}
h1{margin:var(--e-3) 0 var(--e-2);max-width:22ch}
.prix{font:400 clamp(2.2rem,10vw,3.2rem)/1 var(--police-titre);margin:var(--e-3) 0;letter-spacing:-.02em}
.faits{overflow-wrap:anywhere;display:flex;flex-wrap:wrap;gap:var(--e-3) var(--e-6);margin:var(--e-5) 0;padding:var(--e-4) 0;border-top:1px solid var(--trait);border-bottom:1px solid var(--trait)}
.faits div{min-width:0;max-width:100%}.faits dt{font-size:var(--t-xs);color:var(--doux)}.faits dd{margin:0;font:400 var(--t-xl)/1.2 var(--police-titre)}
h1,.prix,.mentions,.agent{overflow-wrap:anywhere}
.etiquettes{grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))}.etiquette{min-width:0}.etiquette figcaption{overflow-wrap:anywhere}.echelle li{flex-wrap:wrap}
.texte{white-space:pre-line;overflow-wrap:anywhere;font-size:var(--t-l);line-height:1.6;max-width:38rem}
.mentions{border-top:1px solid var(--trait);padding-top:var(--e-4);margin:var(--e-6) 0;font-size:var(--t-s);white-space:pre-line;max-width:38rem}
.agent{border-top:1px solid var(--trait);padding-top:var(--e-5);margin-top:var(--e-6)}.agent a{font-weight:600}
.agent .nom{margin:0;font:400 var(--t-xl)/1.2 var(--police-titre)}
.contact{display:contents}
.gestes{position:sticky;bottom:0;display:flex;flex-wrap:wrap;gap:var(--e-2);margin:var(--e-5) calc(-1 * var(--e-4)) 0;padding:var(--e-3) var(--e-4) max(var(--e-3),env(safe-area-inset-bottom));background:var(--papier);border-top:1px solid var(--trait)}
.gestes .appel{flex:1 1 0;margin:0}.gestes .second{flex:0 1 auto;background:transparent;color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.retire{margin:var(--e-7) 0;font-size:var(--t-l);color:var(--doux)}
@media (min-width:60rem){.photos{display:grid;grid-auto-flow:column;grid-template-rows:1fr 1fr;grid-auto-columns:calc(25% - var(--e-2) * .75);height:min(64vh,36rem);margin:var(--e-4) 0 0;padding:0 0 var(--e-2);scroll-snap-type:x proximity;scroll-padding:0}
.photos li{display:flex;flex-direction:column;min-height:0}.photos img{flex:1 1 0;min-height:0;aspect-ratio:auto}
.photos li:first-child{grid-row:span 2;grid-column:span 2}.photos li:only-child{grid-column:span 4}
.corps{display:grid;grid-template-columns:minmax(0,1fr) 20rem;gap:var(--e-8);align-items:start}
.contact{display:block;position:sticky;top:var(--e-5);margin-top:var(--e-5)}.contact .agent{margin-top:0}
.gestes{position:static;flex-direction:column;margin:var(--e-4) 0 0;padding:0;border:0}.gestes .appel{flex:none}}`;

/**
 * La fiche imprimable (DS083) : les jetons du papier, une feuille A4 quand tout y tient, deux au plus. Chaque feuille est
 * une colonne : les photos prennent la place qui reste, le reste garde sa hauteur. Si le texte demandait plus que prévu,
 * ce sont les photos qui rétrécissent, jamais un mot qui disparaît.
 */
const PRINT_CSS =
  PRINT_DESIGN_CSS +
  ETIQUETTES_CSS +
  `@page{size:A4;margin:0}
body{font:10pt/1.45 var(--police-titre)}
.page{width:210mm;height:297mm;padding:14mm 16mm;overflow:hidden;display:flex;flex-direction:column;break-after:page;page-break-after:always}
.page:last-child{break-after:auto;page-break-after:auto}
.marque{flex:none;display:flex;justify-content:space-between;align-items:baseline;gap:6mm;margin:0 0 5mm;font:400 12pt/1 var(--police-titre);letter-spacing:.2em;text-transform:uppercase}
.marque span{font:400 8.5pt/1 var(--police-texte);letter-spacing:0;text-transform:none;color:var(--doux)}
.photos{flex:1 1 0;min-height:0;display:grid;grid-template-columns:2fr 1fr;grid-auto-rows:minmax(0,1fr);gap:2mm;margin:0 0 6mm;padding:0;list-style:none}
.photos li{position:relative;min-height:0;display:flex;flex-direction:column}
.photos img{flex:1 1 0;min-height:0;width:100%;object-fit:cover}
.photos.p1{grid-template-columns:1fr}.photos.p3 li:first-child{grid-row:span 2}.photos.p4 li:first-child{grid-row:span 3}
.photos.suite{grid-template-columns:repeat(3,1fr);max-height:70mm}
.legende{flex:none;display:block;font:7.5pt/1.3 var(--police-texte);color:var(--doux);padding-top:1mm}
.virtuel{position:absolute;left:2mm;top:2mm;background:var(--encre);color:var(--papier);font:600 7pt var(--police-texte);padding:1mm 2mm}
h1{flex:none;font:400 20pt/1.12 var(--police-titre);margin:0 0 3mm}
.ligne{flex:none;display:flex;align-items:baseline;justify-content:space-between;gap:6mm;margin:0}
.prix{font:400 24pt/1.1 var(--police-titre);letter-spacing:-.01em;white-space:nowrap}
.etat{font:500 9.5pt/1 var(--police-texte);white-space:nowrap}
.faits{flex:none;display:flex;flex-wrap:wrap;gap:1mm 9mm;margin:4mm 0 0;padding:2.5mm 0;border-top:.5pt solid var(--trait);border-bottom:.5pt solid var(--trait)}
.faits div{display:flex;align-items:baseline;gap:2mm}.faits dt{font:400 8.5pt/1.3 var(--police-texte);color:var(--doux)}.faits dd{margin:0;font:400 11pt/1.3 var(--police-titre)}
.texte{flex:none;margin:4mm 0 6mm}
.bas{flex:none;display:grid;grid-template-columns:1fr 1fr;gap:8mm;align-items:start;margin:0 0 6mm}.bas.seul{grid-template-columns:1fr}.faits+.bas,.ligne+.bas{margin-top:5mm}
.mentions{font:8.5pt/1.4 var(--police-texte);white-space:pre-line}
.etiquettes{grid-template-columns:1fr 1fr;gap:4mm;margin:0;font:7pt/1.2 var(--police-texte)}.etiquette figcaption{margin-bottom:1.5mm}
.agent{flex:none;display:flex;flex-wrap:wrap;align-items:baseline;gap:1mm 7mm;margin-top:auto;border-top:.5pt solid var(--encre);padding-top:3mm;font:400 9.5pt/1.3 var(--police-texte)}
.agent p{margin:0}.agent a{color:inherit;text-decoration:none}`;

/** Une photo de la version publiée, avec sa mention [R48] et sa légende [R478]. */
function photoItem(p: PageInput['photos'][number], first: boolean, language: PublicLanguage = 'fr'): string {
  // Une photo d'aménagement virtuel porte la mention sur l'image elle-même [R48].
  const virtual = p.overlay ? `<span class="virtuel"${language === 'en' ? ' lang="fr"' : ''}>${escapeHtml(p.overlay)}</span>` : '';
  // La légende des portails [R478], quand la version publiée en a une : texte de remplacement et légende visible (AU114).
  const alt = p.caption ?? (p.overlay ? publicText(language, 'Photo du bien, aménagement virtuel', 'Property photo with virtual staging') : publicText(language, 'Photo du bien', 'Property photo'));
  const caption = p.caption ? `<span class="legende"${language === 'en' ? ' lang="fr"' : ''}>${escapeHtml(p.caption)}</span>` : '';
  // DS072 · sur la page, la première photo est le visage du bien : elle n'attend pas le défilement.
  const load = first ? 'fetchpriority="high"' : 'loading="lazy"';
  return `<li><img src="${escapeHtml(mediaUrl(p.ref))}" alt="${escapeHtml(alt)}"${language === 'en' && p.caption ? ' lang="fr"' : ''} ${load} decoding="async">${virtual}${caption}</li>`;
}

function photoList(photos: PageInput['photos'], limit: number, hero = false, language: PublicLanguage = 'fr'): string {
  const items = photos
    .filter((p) => p.kind === 'photo')
    .slice(0, limit)
    .map((p, i) => photoItem(p, hero && i === 0, language));
  return items.length > 0 ? `<ul class="photos">${items.join('')}</ul>` : '';
}

export function agentBlock(agent: AgentCard | null): string {
  if (!agent) return '';
  const name = escapeHtml(`${agent.firstName} ${agent.lastName}`);
  const parts = [`<p><strong>${name}</strong>, ${escapeHtml(agent.title ?? DEFAULT_PROFESSIONAL_TITLE)}</p>`];
  if (agent.phone && PHONE.test(agent.phone)) parts.push(`<p><a class="lien" href="tel:${escapeHtml(agent.phone.replace(/[ .]/g, ''))}">${escapeHtml(agent.phone)}</a></p>`);
  if (agent.email && EMAIL.test(agent.email)) parts.push(`<p><a class="lien" href="mailto:${escapeHtml(agent.email)}">${escapeHtml(agent.email)}</a></p>`);
  return `<section class="agent" aria-label="Votre agent">${parts.join('')}</section>`;
}

const M2 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

/**
 * DS072 · Les faits du bien en une ligne, lus dans la version publiée seule : les surfaces que le site affiche (AU063) et
 * les deux classes du diagnostic, telles que les mentions les disent [R43]. Rien n'est déduit ni arrondi ; sans eux, rien.
 *
 * Un local, des murs ou un fonds se disent d'abord par leur surface utile (AU063, R47) : la version publiée la range en
 * tête pour eux, et la page la garde en tête, suivie des autres. Pour un logement, le site dit l'habitable et la Carrez.
 */
export function keyFacts(p: ListingPayload, language: PublicLanguage = 'fr'): string {
  const published = p.surfaces ?? [];
  const number = language === 'en' ? new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 }) : M2;
  const labels = { habitable: 'Living area', carrez: 'Carrez area', utile: 'Usable area' };
  const commerce = published[0]?.kind === 'utile';
  const facts: [string, string][] = published
    .filter((x) => commerce || SURFACE_DISPLAY.site.includes(x.kind))
    .map((x) => [publicText(language, SURFACE_LABEL[x.kind].replace(/^s/, 'S'), labels[x.kind]), `${number.format(x.m2)}\u00a0m²`]);
  const classes = energyClassesOf(p.mentions);
  if (classes) facts.push([publicText(language, 'Classe énergie', 'Energy class'), classes.energy], [publicText(language, 'Classe climat', 'Climate class'), classes.climate]);
  return facts.length > 0 ? `<dl class="faits">${facts.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>` : '';
}

/**
 * DS072 · L'agent et ses deux gestes : écrire pour une visite, appeler. Les gestes sont de vrais boutons, au pied de
 * l'écran sur téléphone ; le numéro et l'adresse restent écrits en clair. Un bien qui n'est plus « en vente » ne propose
 * plus de visite. Sans coordonnées réglées, aucun geste.
 */
function contactBlock(agent: AgentCard | null, p: ListingPayload, language: PublicLanguage = 'fr'): string {
  if (!agent) return '';
  const phone = agent.phone && PHONE.test(agent.phone) ? agent.phone : null;
  const email = agent.email && EMAIL.test(agent.email) ? agent.email : null;
  const lines = [`<p class="nom">${escapeHtml(`${agent.firstName} ${agent.lastName}`)}</p>`, `<p class="doux">${escapeHtml(agent.title ?? DEFAULT_PROFESSIONAL_TITLE)}</p>`];
  if (phone) lines.push(`<p><a class="lien" href="tel:${escapeHtml(phone.replace(/[ .]/g, ''))}">${escapeHtml(phone)}</a></p>`);
  if (email) lines.push(`<p><a class="lien" href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></p>`);
  const visit = p.state === 'en_vente';
  const subject = encodeURIComponent(`${visit ? publicText(language, 'Demande de visite', 'Viewing request') : publicText(language, 'Votre annonce', 'Your listing')}, ${publicText(language, 'réf.', 'ref.')} ${p.reference}`);
  const gestures = [
    ...(email ? [`<a class="appel${visit || !phone ? '' : ' second'}" href="mailto:${escapeHtml(email)}?subject=${subject}">${visit ? publicText(language, 'Demander une visite', 'Request a viewing') : publicText(language, 'Écrire à l’agent', 'Email your agent immobilier')}</a>`] : []),
    ...(phone ? [`<a class="appel${email && visit ? ' second' : ''}" href="tel:${escapeHtml(phone.replace(/[ .]/g, ''))}">${publicText(language, 'Appeler', 'Call')}</a>`] : []),
  ];
  const bar = gestures.length > 0 ? `<p class="gestes">${gestures.join('')}</p>` : '';
  return `<div class="contact"><section class="agent" aria-label="${publicText(language, 'Votre agent', 'Your agent immobilier')}">${lines.join('')}</section>${bar}</div>`;
}

/** La page publique du bien, depuis la version publiée. Une annonce retirée ne montre plus rien du bien. */
export function renderListingPage(input: PageInput): string {
  const p = input.payload, language = input.language ?? 'fr', en = language === 'en';
  const translated = en ? input.english : null;
  const removed = p.state === 'retiree' || !p.title;
  const title = removed ? publicText(language, 'Bien retiré de la vente', 'Property no longer for sale') : translated?.title ?? p.title!;
  const head = `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="${p.state === 'retiree' ? 'noindex' : 'index'}"><meta name="theme-color" content="${THEME_COLOR}"><title>${escapeHtml(title)}</title><style>${CSS}</style></head>`;
  const switcher = input.propertyId && /^[A-Za-z0-9_-]{1,64}$/.test(input.propertyId) ? publicLanguageSwitch(language, `/biens/${input.propertyId}`, '', input.currency?.code) : '';
  const brand = `<header class="tete"><p class="marque">${LOGO_SVG}</p><p class="ref">${publicText(language, 'Réf.', 'Ref.')} ${escapeHtml(p.reference)}</p>${switcher}</header><div class="frise" aria-hidden="true"></div>`;
  if (p.state === 'retiree' || p.priceEur === null || !p.body || !p.mentions) {
    return `${head}<body>${brand}<main><h1>${escapeHtml(title)}</h1><p class="retire">${publicText(language, "Ce bien n'est plus proposé à la vente.", 'This property is no longer offered for sale.')}</p>${agentBlock(input.agent)}</main></body></html>`;
  }
  const notice = en ? translated ? '<p class="doux">English description reviewed by an agent immobilier. Mandatory information is shown in the original French.</p>' : '<p class="doux">No reviewed English description is available. The published French description is shown below. Prices are in euros.</p>' : '';
  const state = en ? { en_vente: 'For sale', sous_offre: 'Under offer', vendu: 'Sold', retiree: 'No longer for sale' }[p.state] : STATE_LABEL[p.state];
  const original = en && !translated ? ' lang="fr"' : '';
  return `${head}<body>${brand}<main>` + photoList(input.photos, 40, true, language) +
    `<div class="corps"><div><p><span class="etat">${state}</span></p>${notice}<h1${original}>${escapeHtml(title)}</h1>` +
    `<p class="prix">${escapeHtml(en ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(p.priceEur) : euros(p.priceEur))}</p>${currencyPrice(p.priceEur, input.currency, language)}` + keyFacts(p, language) +
    (input.propertyId && /^[A-Za-z0-9_-]{1,64}$/.test(input.propertyId) ? currencyControl(input.currency, language, `${en ? '/en' : ''}/biens/${input.propertyId}`) : '') +
    `<p class="texte"${original}>${escapeHtml(translated?.body ?? p.body)}</p>` +
    `<section class="mentions" aria-label="${publicText(language, 'Informations obligatoires', 'Mandatory information in French')}"${en ? ' lang="fr"' : ''}>${escapeHtml(p.mentions)}</section>` +
    (en ? `<div lang="fr">${energyLabels(p.mentions)}</div>` : energyLabels(p.mentions)) + `</div>${contactBlock(input.agent, p, language)}</div></main></body></html>`;
}

/** Les lignes qu'un texte prend sur une largeur donnée en signes, comptées large : une ligne par retour, une de plus par tranche entamée. */
const printLines = (text: string, perLine: number): number => text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / perLine)), 0);

/**
 * La hauteur que la fiche demande sur une seule feuille, en millimètres, comptée large (DS083) : des lignes plus courtes
 * que celles du papier, et 70 mm gardés aux photos. Au-dessus de la feuille, la fiche passe sur deux pages.
 */
export function printHeightMm(input: PageInput): number {
  const p = input.payload;
  const body = (p.body ?? '').replace(/\s*\n\s*/g, ' ');
  const mentions = p.mentions ?? '';
  const labels = energyClassesOf(mentions) !== null;
  const hasPhotos = input.photos.some((x) => x.kind === 'photo');
  const head = 28 + 10 + printLines(p.title ?? '', 38) * 8.5 + 3 + 11;
  const facts = keyFacts(p) !== '' ? 13 : 0;
  const text = 4 + printLines(body, 85) * 4.9;
  const low = 5 + Math.max(printLines(mentions, labels ? 45 : 95) * 4.2, labels ? 44 : 0);
  const agent = input.agent ? 16 : 0;
  return head + facts + text + low + agent + (hasPhotos ? 76 : 0);
}

/**
 * La fiche imprimable (DS083) : une feuille A4 quand tout y tient, deux au plus [P05]. La photo d'abord, puis le titre,
 * le prix et l'état, les faits clés, la description, les mentions avec les étiquettes du DPE, et l'agent au pied. Quand
 * le texte est long, il passe sur la deuxième feuille avec les photos suivantes : le prix, les mentions et les
 * étiquettes restent sur la première [R43].
 */
export function renderListingPrint(input: PageInput): string | null {
  const p = input.payload;
  if (p.state === 'retiree' || p.priceEur === null || !p.body || !p.mentions || !p.title) return null;
  const brand = `<p class="marque">${LOGO_SVG} <span>Réf. ${escapeHtml(p.reference)}</span></p>`;
  const photos = input.photos.filter((x) => x.kind === 'photo');
  // Sur papier, rien n'attend le défilement : aucune photo n'est chargée « plus tard ».
  const mosaic = (list: typeof photos, extra: string): string =>
    list.length > 0 ? `<ul class="photos ${extra}">${list.map((x) => photoItem(x, false).replace(' loading="lazy"', '')).join('')}</ul>` : '';
  const first = photos.slice(0, MAX_PRINT_PHOTOS);
  const labels = energyLabels(p.mentions);
  const head =
    `<h1>${escapeHtml(p.title)}</h1><p class="ligne"><span class="prix">${escapeHtml(euros(p.priceEur))}</span><span class="etat">${STATE_LABEL[p.state]}</span></p>` +
    keyFacts(p);
  // Sur papier, les retours à la ligne deviennent des espaces.
  const text = `<p class="texte">${escapeHtml(p.body.replace(/\s*\n\s*/g, ' '))}</p>`;
  const low = `<div class="bas${labels ? '' : ' seul'}"><div class="mentions">${escapeHtml(p.mentions)}</div>${labels}</div>`;
  const agent = agentBlock(input.agent);
  const open = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(p.title)}</title><style>${PRINT_CSS}</style></head><body><main>`;
  if (printHeightMm(input) <= 297) return `${open}<section class="page">${brand}${mosaic(first, `p${first.length}`)}${head}${text}${low}${agent}</section></main></body></html>`;
  const next = photos.slice(MAX_PRINT_PHOTOS, MAX_PRINT_PHOTOS + 3);
  return (
    `${open}<section class="page">${brand}${mosaic(first, `p${first.length}`)}${head}${low}</section>` +
    `<section class="page">${brand}${text}${mosaic(next, 'suite')}${agent}</section></main></body></html>`
  );
}

type Refusal = { ok: false; rule: 'R16'; code: string };

export class PageBien {
  private readonly now: () => Date;
  private readonly newId: () => string;

  constructor(
    private readonly db: SqlDatabase,
    private readonly acces: Acces,
    private readonly journal: JournalStore,
    options: { now?: () => Date; newId?: () => string } = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => crypto.randomUUID());
  }

  /** Les coordonnées professionnelles de l'agent sur ses annonces : l'agent lui-même ou la direction. */
  async setAgentCard(viewer: Viewer, agentId: string, card: { phone: unknown; email: unknown }): Promise<{ ok: true } | Refusal | { ok: false; rule: null; code: 'bad_phone' | 'bad_email' | 'unknown_agent' }> {
    const allowed = (viewer.role === 'agent' && viewer.userId === agentId) || viewer.role === 'direction';
    if (!allowed) {
      await appendEvent(this.journal, { type: 'acces.refuse', actor: `${String(viewer.role)}:${viewer.userId}`, subject: `agent:${agentId}`, data: { rule: 'R16', role: String(viewer.role), kind: 'agent_card', code: 'role' } }, this.now);
      return { ok: false, rule: 'R16', code: 'role' };
    }
    if (typeof card.phone !== 'string' || !PHONE.test(card.phone.trim())) return { ok: false, rule: null, code: 'bad_phone' };
    if (typeof card.email !== 'string' || !EMAIL.test(card.email.trim())) return { ok: false, rule: null, code: 'bad_email' };
    const agent = await this.db.first<{ network_id: string; status: string }>('SELECT network_id, status FROM agents WHERE id = ?', [agentId]);
    if (!agent || agent.network_id !== viewer.networkId) return { ok: false, rule: null, code: 'unknown_agent' };
    // Un agent parti ne règle plus rien, et ses coordonnées ne changent plus [R16].
    if (agent.status !== 'active') {
      await appendEvent(this.journal, { type: 'acces.refuse', actor: `${String(viewer.role)}:${viewer.userId}`, subject: `agent:${agentId}`, data: { rule: 'R16', role: String(viewer.role), kind: 'agent_card', code: 'agent_inactive' } }, this.now);
      return { ok: false, rule: 'R16', code: 'agent_inactive' };
    }
    await this.db.run('INSERT INTO agent_public_cards (id, agent_id, network_id, phone, email, set_by, set_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      this.newId(), agentId, viewer.networkId, card.phone.trim(), card.email.trim(), `${String(viewer.role)}:${viewer.userId}`, this.now().toISOString(),
    ]);
    await appendEvent(this.journal, { type: 'agent.carte_reglee', actor: `${String(viewer.role)}:${viewer.userId}`, subject: `agent:${agentId}`, data: {} }, this.now);
    return { ok: true };
  }

  /** Ce que la page et la fiche montrent : la dernière version publiée, l'agent du bien, les photos de la fiche publiée. */
  async inputFor(networkId: string, propertyId: string, language: PublicLanguage = 'fr'): Promise<PageInput | null> {
    const v = await this.db.first<{ network_id: string; seq: number; payload: string; draft_id: string | null }>(
      'SELECT network_id, seq, payload, draft_id FROM listing_versions WHERE property_id = ? ORDER BY seq DESC LIMIT 1',
      [propertyId],
    );
    if (!v || v.network_id !== networkId) return null;
    const payload = { ...(JSON.parse(v.payload) as Omit<ListingPayload, 'version'>), version: Number(v.seq) };
    const captions = await new TextesPortails(this.db, this.acces, this.journal, { now: this.now }).publishedCaptions(networkId, propertyId);
    const photos = (payload.media ?? []).filter((m) => m.kind === 'photo').map((m) => (captions.has(m.ref) ? { ...m, caption: captions.get(m.ref)! } : m));
    const a = await this.db.first<{ id: string; first_name: string; last_name: string; status: string }>('SELECT a.id, a.first_name, a.last_name, a.status FROM properties p JOIN agents a ON a.id = p.agent_id WHERE p.id = ?', [propertyId]);
    const card = await this.db.first<{ phone: string; email: string }>(
      'SELECT c.phone, c.email FROM agent_public_cards c JOIN properties p ON p.agent_id = c.agent_id WHERE p.id = ? ORDER BY c.set_at DESC, c.rowid DESC LIMIT 1',
      [propertyId],
    );
    // Un agent parti n'est plus montré : la page reste, sans ses coordonnées.
    const agent =
      a && a.status === 'active'
        ? { firstName: a.first_name, lastName: a.last_name, phone: card?.phone ?? null, email: card?.email ?? null, title: await professionalTitle(this.db, networkId, a.id) }
        : null;
    let english: PageInput['english'] = null;
    if (language === 'en' && v.draft_id && payload.title && payload.body && (payload.state === 'en_vente' || payload.state === 'sous_offre')) {
      const translation = await new AnnoncesTraduites(this.db, this.acces, this.journal, { now: this.now }).current(networkId, propertyId, { id: v.draft_id, title: payload.title, body: payload.body }, 'en');
      if (translation?.validated) english = { title: translation.title, body: translation.body, validatedAt: translation.validated.at };
    }
    return { payload, agent, photos, propertyId, language, english };
  }

  async page(networkId: string, propertyId: string, language: PublicLanguage = 'fr'): Promise<string | null> {
    const input = await this.inputFor(networkId, propertyId, language);
    return input ? renderListingPage(input) : null;
  }

  async print(networkId: string, propertyId: string): Promise<string | null> {
    const input = await this.inputFor(networkId, propertyId);
    return input ? renderListingPrint(input) : null;
  }
}
