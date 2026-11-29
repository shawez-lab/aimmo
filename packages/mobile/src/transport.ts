import { isNativeMedia, requestTarget } from './shell.ts';

export interface NativeHttp {
  request(options: {
    url: string;
    method: string;
    headers: Record<string, string>;
    data?: string;
    dataType?: 'file';
    responseType: 'arraybuffer';
    disableRedirects: true;
    connectTimeout: number;
    readTimeout: number;
  }): Promise<{ status: number; headers: Record<string, string>; data: unknown }>;
}

const base64 = (bytes: Uint8Array): string => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};

/** Aucune clé embarquée, aucun suivi de redirection ni journal de requête dans le transport natif. */
export function nativeFetch(http: NativeHttp, localFetch: typeof fetch, local: string, origin: string): typeof fetch {
  return async (input, init) => {
    const inputUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(inputUrl, local);
    const localUrl = new URL(local);
    if (url.protocol === localUrl.protocol && url.host === localUrl.host && url.pathname.startsWith('/app/')) return localFetch(input, init);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const target = requestTarget(inputUrl, origin, local, method);
    const request = input instanceof Request ? new Request(input, init) : new Request(target, init);
    if (request.signal.aborted) throw new DOMException('Requête annulée.', 'AbortError');
    // Les médias sont publics et passent par fetch WebView, pas par le jar de cookies du SDK HTTP natif.
    if (isNativeMedia(new URL(target))) {
      // `cache` existe dans fetch WebView, mais manque encore à RequestInit des types Node du chantier.
      const mediaInit: RequestInit & { cache: 'no-store' } = { method: request.method, headers: { accept: 'image/*' }, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store', mode: 'cors', signal: request.signal };
      const response = await localFetch(target, mediaInit);
      if (response.redirected || (response.status >= 300 && response.status < 400)) throw new Error('La photo a changé d’adresse.');
      if (response.url && new URL(response.url).origin !== new URL(origin).origin) throw new Error('Adresse extérieure refusée pour cette photo.');
      return response;
    }
    const headers = Object.fromEntries(request.headers.entries());
    const bytes = request.body ? new Uint8Array(await request.arrayBuffer()) : null;
    // Android traite application/json avant dataType=file ; iOS fait l'inverse.
    // Du JSON passe donc en texte UTF-8 brut sur les deux plateformes, les autres corps en octets.
    const jsonBody = bytes && /\bapplication\/(?:[\w.-]+\+)?json\b/i.test(headers['content-type'] ?? '');
    if (bytes && !headers['content-type']) headers['content-type'] = 'application/octet-stream';
    const result = await http.request({
      url: target, method: request.method, headers,
      ...(bytes ? jsonBody ? { data: new TextDecoder('utf-8', { fatal: true }).decode(bytes) } : { data: base64(bytes), dataType: 'file' as const } : {}),
      responseType: 'arraybuffer', disableRedirects: true, connectTimeout: 30_000, readTimeout: 30_000,
    });
    if (result.status >= 300 && result.status < 400) throw new Error('Le service a changé d’adresse. Rouvrez l’application plus tard.');
    if (result.status < 200 || result.status > 599) throw new Error('Le service ne répond pas.');
    const responseHeaders = new Headers(result.headers);
    const json = /\bjson\b/i.test(responseHeaders.get('content-type') ?? '');
    let body: string | Uint8Array | null = null;
    if (request.method !== 'HEAD' && ![204, 205, 304].includes(result.status)) {
      if (json) body = JSON.stringify(result.data);
      else if (typeof result.data === 'string') body = Uint8Array.from(atob(result.data), (c) => c.charCodeAt(0));
      else throw new Error('La réponse du service ne se lit pas.');
    }
    return new Response(body, { status: result.status, headers: responseHeaders });
  };
}
