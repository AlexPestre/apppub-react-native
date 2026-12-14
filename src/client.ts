import type { BannerResponse } from './types';

/**
 * Client REST des Cloud Functions AppPub.
 *
 * Aucune dépendance React Native : seulement `fetch`, disponible partout où le
 * SDK tourne. C'est ce qui rend ce fichier testable en Node.
 */

export interface ClientOptions {
  appId: string;
  restApiKey: string;
  serverUrl?: string;
  timeoutMs?: number;
  debug?: boolean;
}

export class AppPubError extends Error {
  readonly code: number | null;
  readonly retriable: boolean;

  constructor(message: string, code: number | null, retriable: boolean) {
    super(message);
    this.name = 'AppPubError';
    this.code = code;
    this.retriable = retriable;
  }
}

/**
 * Valeurs publiques de la régie AppPub, communes à toutes les applications.
 * Aucune n'est un secret : elles sont faites pour vivre dans un binaire.
 * Le relais api.apppub.fr transmet au serveur actuel : ne jamais mettre
 * l'adresse de l'hébergeur en dur.
 */
export const DEFAULT_APP_ID = 'rE7LNgVNZvT3LBrAbRNjRbTTVEFbxy65ErlvS8Qw';
export const DEFAULT_REST_API_KEY = 'q66FVNcYHdHiW6o2eJ8aQgOPkg09WI1NdzGMEXAy';
const DEFAULT_SERVER = 'https://api.apppub.fr';
const DEFAULT_TIMEOUT = 5000;

export class ParseClient {
  private readonly appId: string;
  private readonly restApiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly debug: boolean;

  constructor(options: ClientOptions) {
    if (!options.appId) throw new Error('AppPub: appId requis');
    if (!options.restApiKey) throw new Error('AppPub: restApiKey requis');

    this.appId = options.appId;
    this.restApiKey = options.restApiKey;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;
    this.debug = options.debug ?? false;

    const raw = options.serverUrl ?? DEFAULT_SERVER;
    this.baseUrl = raw.endsWith('/') ? raw.slice(0, -1) : raw;
  }

  /** Appelle une Cloud Function et renvoie le contenu de `result`. */
  async call<T>(fn: string, params: Record<string, unknown>): Promise<T> {
    const body = JSON.stringify(stripUndefined(params));
    const url = `${this.baseUrl}/functions/${encodeURIComponent(fn)}`;

    if (this.debug) console.log(`[AppPub] → ${fn}`, params);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'X-Parse-Application-Id': this.appId,
          'X-Parse-REST-API-Key': this.restApiKey,
          'Content-Type': 'application/json',
        },
        body,
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const aborted = (err as { name?: string })?.name === 'AbortError';
      throw new AppPubError(
        aborted ? `Timeout sur ${fn}` : `Réseau indisponible sur ${fn}`,
        null,
        true // réseau et timeout : ça vaut la peine de réessayer
      );
    }
    clearTimeout(timer);

    type ParseEnvelope = { result?: T; error?: string; code?: number };
    let payload: ParseEnvelope | null = null;
    try {
      payload = (await res.json()) as ParseEnvelope;
    } catch {
      payload = null;
    }

    if (!res.ok) {
      const message = payload?.error ?? `Erreur HTTP ${res.status} sur ${fn}`;
      // 5xx et 429 valent un nouvel essai ; les 4xx sont des erreurs d'appel.
      const retriable = res.status >= 500 || res.status === 429;
      throw new AppPubError(message, payload?.code ?? res.status, retriable);
    }

    if (this.debug) console.log(`[AppPub] ← ${fn}`, payload?.result);

    return (payload?.result ?? null) as T;
  }

  getBanner(params: Record<string, unknown>): Promise<BannerResponse> {
    return this.call<BannerResponse>('getBanner', params);
  }

  trackImpression(params: Record<string, unknown>): Promise<{ ok: boolean }> {
    return this.call<{ ok: boolean }>('trackImpression', params);
  }

  trackClick(params: Record<string, unknown>): Promise<{ ok: boolean; url?: string }> {
    return this.call<{ ok: boolean; url?: string }>('trackClick', params);
  }
}

/** Parse rejette les valeurs `undefined` : on les retire avant l'envoi. */
export function stripUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  Object.keys(obj).forEach((key) => {
    const value = obj[key];
    if (value !== undefined) out[key] = value;
  });
  return out;
}
