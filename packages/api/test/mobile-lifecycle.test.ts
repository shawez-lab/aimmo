import { describe, expect, it } from 'vitest';
import { installLifecycle, type LifecycleHost } from '../../mobile/src/lifecycle.ts';
import { nativeLink } from '../../mobile/src/links.ts';
import { API_ORIGIN } from '../../mobile/src/shell.ts';

function device(url?: string) {
  const events = new Map<string, (event: any) => unknown>();
  const ordered: string[] = [], routes: unknown[] = [];
  const host: LifecycleHost = { ready: Promise.resolve(), launchId: () => 'lancement-invente',
    seen: () => false, mark: () => { ordered.push('marqué'); }, fingerprint: async () => 'empreinte-inventee',
    route: (link, cold) => { routes.push({ link, cold }); }, resume: async () => { ordered.push('droits'); return true; },
    pause: () => { ordered.push('verrouillé'); }, online: () => { ordered.push('reprise'); }, warn: () => { ordered.push('secours'); } };
  const app = { addListener: async (name: string, callback: (event: any) => unknown) => { ordered.push(name); events.set(name, callback); return { remove: async () => {} }; }, getLaunchUrl: async () => { ordered.push('lancement'); return url ? { url } : undefined; } };
  const network = { addListener: async (name: string, callback: (event: any) => unknown) => { events.set(name, callback); return { remove: async () => {} }; } };
  return { host, app, network, ordered, events, routes };
}

describe('NAT02 · reprise des événements natifs', () => {
  it('[R13] écoute les liens chauds avant de lire le froid, ne route que l’origine officielle et n’enregistre qu’une empreinte', async () => {
    const t = device(API_ORIGIN + '/app/#clients');
    await installLifecycle(t.app, t.network, t.host, async () => nativeLink);
    expect(t.ordered.indexOf('appUrlOpen')).toBeLessThan(t.ordered.indexOf('lancement'));
    expect(t.routes).toEqual([{ link: nativeLink(API_ORIGIN + '/app/#clients'), cold: true }]);
    await t.events.get('appUrlOpen')!({ url: 'https://autre.example.test/app/#clients' });
    expect(t.routes).toHaveLength(1);
    await t.events.get('appUrlOpen')!({ url: API_ORIGIN + '/app/#mes-biens' });
    expect(t.routes).toHaveLength(2);
  });
  it('[R16] une lecture lente retient aussi les liens et un froid déjà traité ne rouvre pas une invitation consommée', async () => {
    const t = device(API_ORIGIN + '/app/#invitation=' + 'a'.repeat(43));
    let release!: () => void;
    t.host.ready = new Promise<void>((yes) => { release = yes; });
    t.host.seen = () => true;
    const start = installLifecycle(t.app, t.network, t.host, async () => nativeLink);
    await new Promise((yes) => setImmediate(yes));
    expect(t.routes).toEqual([]);
    release(); await start;
    expect(t.routes).toEqual([]);
    expect(t.ordered).toContain('marqué');
  });
  it('[R16] le retour actif et le retour du réseau relisent les droits avant de reprendre la boîte, une seule reprise simultanée', async () => {
    const t = device();
    await installLifecycle(t.app, t.network, t.host, async () => nativeLink);
    let resolve!: (ok: boolean) => void;
    t.host.resume = () => new Promise<boolean>((yes) => { resolve = yes; t.ordered.push('droits'); });
    const one = t.events.get('appStateChange')!({ isActive: true });
    const two = t.events.get('networkStatusChange')!({ connected: true });
    await new Promise((yes) => setImmediate(yes));
    expect(t.ordered.filter((s) => s === 'droits')).toHaveLength(1);
    expect(t.ordered).not.toContain('reprise');
    resolve(true); await Promise.all([one, two]);
    expect(t.ordered.filter((s) => s === 'reprise')).toHaveLength(1);
    await t.events.get('appStateChange')!({ isActive: false });
    expect(t.ordered.at(-1)).toBe('verrouillé');
    t.host.resume = async () => false;
    await t.events.get('networkStatusChange')!({ connected: true });
    expect(t.ordered.filter((s) => s === 'reprise')).toHaveLength(1);
  });
  it('un événement natif en panne dit son secours sans rendre son erreur ou son adresse', async () => {
    const t = device();
    t.app.getLaunchUrl = async () => { throw new Error('détail inventé à ne pas afficher'); };
    await expect(installLifecycle(t.app, t.network, t.host, async () => nativeLink)).rejects.toThrow('liaison_indisponible');
    expect(t.ordered).toContain('secours');
  });
});
