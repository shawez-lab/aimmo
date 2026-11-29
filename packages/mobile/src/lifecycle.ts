import type { NativeLink, nativeLink } from './links.ts';
export interface LifecycleHost {
  ready: Promise<void>; launchId(): string; seen(marker: string): boolean; mark(marker: string, cold: boolean): void;
  fingerprint(url: string): Promise<string>; route(link: NativeLink, cold: boolean): void | Promise<void>;
  resume(): Promise<boolean>; pause(): void; online(): void; warn(): void;
}
type Events = { addListener(name: string, callback: (event: any) => unknown): Promise<unknown> };
type AppEvents = Events & { getLaunchUrl(): Promise<{ url: string } | undefined> };
export async function installLifecycle(app: AppEvents, network: Events, host: LifecycleHost, load: () => Promise<typeof nativeLink>): Promise<void> {
  let links: Promise<void> = Promise.resolve(), active: Promise<void> | null = null;
  const route = (url: string, cold: boolean) => {
    const next = links.then(async () => {
      await host.ready;
      const link = (await load())(url);
      if (!link) { host.warn(); return; }
      const marker = host.launchId() + ':' + await host.fingerprint(url);
      if (cold && host.seen(marker)) { host.mark(marker, true); return; }
      host.mark(marker, cold);
      await host.route(link, cold);
    });
    links = next.catch(() => { host.warn(); });
    return links;
  };
  const resume = () => {
    if (active) return active;
    active = host.ready.then(async () => { if (await host.resume()) host.online(); })
      .catch(() => { host.warn(); }).finally(() => { active = null; });
    return active;
  };
  try {
    await app.addListener('appUrlOpen', (event) => route(event.url, false));
    await app.addListener('appStateChange', (event) => event.isActive ? resume() : host.pause());
    await network.addListener('networkStatusChange', (event) => event.connected ? resume() : undefined);
    const initial = await app.getLaunchUrl();
    if (initial?.url) await route(initial.url, true);
  } catch {
    host.warn();
    throw new Error('liaison_indisponible');
  }
}
