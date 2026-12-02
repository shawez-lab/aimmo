import { API_ORIGIN } from './shell.ts';

export interface NativeLink { path: '/app/' | '/app/reseau.html'; hash: string; kind: 'home' | 'screen' | 'invitation' | 'notification' }

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const ROUTES: Readonly<Record<string, number>> = {
  fiche: 1, visite: 1, bien: 2, 'un-bien': 2, vente: 2, mandat: 2, dossier: 2, offres: 2, avis: 2, studio: 2, anglais: 2,
  clients: 0, 'mes-biens': 0, chiffres: 0, partenaires: 0, apres: 0, louer: 0, investir: 0, commerces: 0, gagner: 0, outils: 0,
};

/** Un lien du réseau désigne seulement un fichier embarqué et son écran, jamais une navigation distante. */
export function nativeLink(input: string): NativeLink | null {
  if (typeof input !== 'string' || input.length > 1024 || input !== input.trim() || /[\u0000-\u0020\u007f\\]/.test(input)) return null;
  let url: URL;
  try { url = new URL(input); } catch { return null; }
  if (url.origin !== API_ORIGIN || url.username || url.password || url.search) return null;
  const notification = /^\/notifications\/([A-Za-z0-9_-]{1,64})$/.exec(url.pathname);
  if (notification) return url.hash ? null : { path: '/app/', hash: '#envoi=' + notification[1], kind: 'notification' };
  if (url.pathname === '/app/reseau') return url.hash ? null : { path: '/app/reseau.html', hash: '', kind: 'home' };
  if (url.pathname !== '/app' && url.pathname !== '/app/') return null;
  const hash = url.hash;
  if (!hash) return { path: '/app/', hash: '', kind: 'home' };
  if (/^#invitation=[A-Za-z0-9_-]{43}$/.test(hash)) return { path: '/app/', hash, kind: 'invitation' };
  if (/^#envoi=[A-Za-z0-9_-]{1,64}$/.test(hash)) return { path: '/app/', hash, kind: 'notification' };
  const parts = hash.slice(1).split('/'), screen = parts[0]!;
  if (!Object.prototype.hasOwnProperty.call(ROUTES, screen) || parts.length !== ROUTES[screen]! + 1 || !parts.every((part) => ID.test(part))) return null;
  return { path: '/app/', hash, kind: 'screen' };
}
