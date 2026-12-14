import { ParseClient, AppPubError, DEFAULT_APP_ID, DEFAULT_REST_API_KEY } from './client';
import { MemoryStorage, KEYS, getOrCreateDeviceId } from './storage';
import type {
  AppPubConfig,
  BannerResponse,
  DeviceInfo,
  FetchBannerOptions,
  Platform,
  ReferralInput,
  StorageAdapter,
} from './types';

export const SDK_VERSION = '0.3.0';

/**
 * Cœur du SDK, sans aucune dépendance React Native.
 *
 * Tout ce qui est spécifique à la plateforme — stockage, détection d'OS,
 * ouverture d'URL — est injecté. Le même fichier sert de référence pour les
 * portages Flutter, Swift et Kotlin.
 */

interface PendingEvent {
  fn: 'trackImpression' | 'trackClick';
  params: Record<string, unknown>;
  attempts: number;
}

const MAX_PENDING = 50;
const MAX_ATTEMPTS = 3;
/** Le serveur traite au plus 10 confirmations par demande de bannière. */
const MAX_DEFERRED = 10;
const DEFAULT_FLUSH_MS = 90_000;

export class AppPubCore {
  private client: ParseClient | null = null;
  private config: AppPubConfig | null = null;
  private storage: StorageAdapter = new MemoryStorage();
  private platform: Platform = 'other';
  private osVersion: string | null = null;

  private deviceId: string | null = null;
  private referralCode: string | null = null;
  private programKey: string | null = null;

  /** Jetons déjà confirmés, pour ne pas envoyer deux fois la même impression. */
  private seenImpressions = new Set<string>();
  private seenClicks = new Set<string>();

  /** Événements de télémétrie non transmis, rejoués au prochain appel réussi. */
  private pending: PendingEvent[] = [];

  /** Impressions vues, à confirmer avec la prochaine demande de bannière. */
  private deferred: string[] = [];
  private deferredTimer: ReturnType<typeof setTimeout> | null = null;

  private readyPromise: Promise<void> | null = null;

  // ---------------------------------------------------------------- cycle de vie

  configure(
    config: AppPubConfig,
    runtime?: { storage?: StorageAdapter; platform?: Platform; osVersion?: string | null }
  ): Promise<void> {
    if (!config.sdkKey) throw new Error('AppPub: sdkKey requis');

    this.config = config;
    this.client = new ParseClient({
      appId: config.appId || DEFAULT_APP_ID,
      restApiKey: config.restApiKey || DEFAULT_REST_API_KEY,
      serverUrl: config.serverUrl,
      timeoutMs: config.timeoutMs,
      debug: config.debug,
    });

    if (runtime?.storage) this.storage = runtime.storage;
    if (runtime?.platform) this.platform = runtime.platform;
    if (runtime?.osVersion !== undefined) this.osVersion = runtime.osVersion;

    this.readyPromise = this.bootstrap(config);
    return this.readyPromise;
  }

  private async bootstrap(config: AppPubConfig): Promise<void> {
    this.deviceId = await getOrCreateDeviceId(this.storage);

    // Le code passé à configure() gagne sur celui persisté : l'app hôte fait foi.
    if (config.referralCode !== undefined && config.referralCode !== null) {
      await this.setReferral({ code: config.referralCode, programKey: config.programKey });
    } else {
      this.referralCode = await this.storage.getItem(KEYS.referralCode);
      this.programKey =
        config.programKey ?? (await this.storage.getItem(KEYS.programKey));
    }
  }

  private async ready(): Promise<void> {
    if (!this.readyPromise) {
      throw new Error('AppPub: appelez configure() avant toute autre méthode');
    }
    await this.readyPromise;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  // ---------------------------------------------------------------- parrainage

  /**
   * Déclare le code de parrainage de l'utilisateur courant.
   *
   * Appelable à tout moment — au démarrage, après la connexion, après un
   * changement de compte. Les bannières déjà affichées gardent leur URL ; les
   * suivantes intègrent le nouveau code.
   */
  async setReferral(input: ReferralInput): Promise<void> {
    this.referralCode = input.code && input.code.length > 0 ? input.code : null;

    if (input.programKey !== undefined && input.programKey !== null) {
      this.programKey = input.programKey;
    }

    if (this.referralCode) {
      await this.storage.setItem(KEYS.referralCode, this.referralCode);
    } else {
      await this.storage.removeItem(KEYS.referralCode);
    }

    if (this.programKey) {
      await this.storage.setItem(KEYS.programKey, this.programKey);
    }
  }

  /** Efface le code, typiquement à la déconnexion. */
  async clearReferral(): Promise<void> {
    this.referralCode = null;
    await this.storage.removeItem(KEYS.referralCode);
  }

  getReferralCode(): string | null {
    return this.referralCode;
  }

  /** Met à jour l'identifiant utilisateur sans reconfigurer le SDK. */
  setExternalUserId(externalUserId: string | null): void {
    if (this.config) this.config.externalUserId = externalUserId;
  }

  getDeviceInfo(): DeviceInfo | null {
    if (!this.deviceId) return null;
    return {
      deviceId: this.deviceId,
      platform: this.platform,
      osVersion: this.osVersion,
      sdkVersion: SDK_VERSION,
    };
  }

  // ---------------------------------------------------------------- serving

  async fetchBanner(options: FetchBannerOptions): Promise<BannerResponse> {
    await this.ready();
    const config = this.config as AppPubConfig;
    const client = this.client as ParseClient;

    // Les impressions en attente partent avec cette demande (une requête au
    // lieu de deux). En cas d'échec, elles sont remises en attente.
    const confirmations = this.takeDeferred();

    let response: BannerResponse;
    try {
      response = await client.getBanner({
      sdkKey: config.sdkKey,
      placement: options.placement,
      format: options.format,
      deviceId: this.deviceId,
      platform: this.platform,
      osVersion: this.osVersion,
      appVersion: config.appVersion,
      sdkVersion: SDK_VERSION,
      country: config.country,
      language: config.language,
      externalUserId: config.externalUserId,
      referralCode: this.referralCode,
      impressions: confirmations.length > 0 ? confirmations : undefined,
    });
    } catch (err) {
      this.restoreDeferred(confirmations);
      throw err;
    }

    // Un appel réussi prouve que le réseau est revenu : on vide la file.
    void this.flushPending();

    return response;
  }

  // ---------------------------------------------------------------- télémétrie

  /**
   * Confirme l'affichage d'une bannière. À appeler quand elle est réellement
   * visible, pas au montage du composant.
   */
  async trackImpression(token: string): Promise<void> {
    await this.ready();
    if (this.seenImpressions.has(token)) return;
    this.seenImpressions.add(token);

    if ((this.config as AppPubConfig).batchImpressions !== false) {
      this.deferred.push(token);
      if (this.deferred.length >= MAX_DEFERRED) {
        await this.flushImpressions();
      } else {
        this.armDeferredTimer();
      }
      return;
    }

    await this.sendImpression(token);
  }

  private async sendImpression(token: string): Promise<void> {
    await this.send('trackImpression', {
      sdkKey: (this.config as AppPubConfig).sdkKey,
      token,
      platform: this.platform,
      country: (this.config as AppPubConfig).country,
    });
  }

  /**
   * Enregistre un clic. Purement informatif : l'URL à ouvrir est déjà connue
   * du composant, donc cet appel ne doit jamais retarder l'ouverture du lien.
   */
  async trackClick(token: string): Promise<void> {
    await this.ready();
    if (this.seenClicks.has(token)) return;
    this.seenClicks.add(token);

    await this.send('trackClick', {
      sdkKey: (this.config as AppPubConfig).sdkKey,
      token,
      externalUserId: (this.config as AppPubConfig).externalUserId,
      referralCode: this.referralCode,
      platform: this.platform,
      country: (this.config as AppPubConfig).country,
    });
  }

  /** Envoie un événement, ou le met en file d'attente si le réseau est coupé. */
  private async send(
    fn: 'trackImpression' | 'trackClick',
    params: Record<string, unknown>
  ): Promise<void> {
    const client = this.client as ParseClient;
    try {
      await client.call(fn, params);
      void this.flushPending();
    } catch (err) {
      if (err instanceof AppPubError && err.retriable) {
        this.enqueue({ fn, params, attempts: 1 });
      }
      // Une erreur non retriable (jeton expiré, app désactivée) est définitive :
      // inutile de la rejouer, et hors de question de faire échouer l'appelant.
      if ((this.config as AppPubConfig).debug) {
        console.warn(`[AppPub] ${fn} échoué :`, (err as Error).message);
      }
    }
  }

  private enqueue(event: PendingEvent): void {
    if (this.pending.length >= MAX_PENDING) this.pending.shift();
    this.pending.push(event);
  }

  /** Rejoue les événements en attente. Silencieux par construction. */
  async flushPending(): Promise<void> {
    if (this.pending.length === 0 || !this.client) return;

    const queue = this.pending;
    this.pending = [];

    for (const event of queue) {
      try {
        await this.client.call(event.fn, event.params);
      } catch (err) {
        const retriable = err instanceof AppPubError && err.retriable;
        if (retriable && event.attempts < MAX_ATTEMPTS) {
          this.enqueue({ ...event, attempts: event.attempts + 1 });
        }
      }
    }
  }

  pendingCount(): number {
    return this.pending.length;
  }

  /** Impressions vues mais pas encore transmises. */
  deferredCount(): number {
    return this.deferred.length;
  }

  /**
   * Envoie tout de suite les impressions en attente, une par une. À appeler
   * quand l'app passe en arrière-plan (le composant AdBanner le fait).
   */
  async flushImpressions(): Promise<void> {
    if (!this.client) return;
    const tokens = this.takeDeferred();
    for (const token of tokens) {
      await this.sendImpression(token);
    }
  }

  private takeDeferred(): string[] {
    if (this.deferredTimer) {
      clearTimeout(this.deferredTimer);
      this.deferredTimer = null;
    }
    return this.deferred.splice(0, MAX_DEFERRED);
  }

  private restoreDeferred(tokens: string[]): void {
    if (tokens.length === 0) return;
    this.deferred = tokens.concat(this.deferred);
    this.armDeferredTimer();
  }

  private armDeferredTimer(): void {
    if (this.deferredTimer || this.deferred.length === 0) return;
    const delay = (this.config as AppPubConfig).impressionFlushMs ?? DEFAULT_FLUSH_MS;
    this.deferredTimer = setTimeout(() => {
      this.deferredTimer = null;
      void this.flushImpressions();
    }, delay);
    // Ne retient pas le processus (tests, environnements Node).
    const t = this.deferredTimer as { unref?: () => void };
    if (typeof t.unref === 'function') t.unref();
  }

  /** Réinitialisation complète — utilisée par les tests. */
  reset(): void {
    this.client = null;
    this.config = null;
    this.storage = new MemoryStorage();
    this.deviceId = null;
    this.referralCode = null;
    this.programKey = null;
    this.seenImpressions.clear();
    this.seenClicks.clear();
    this.pending = [];
    if (this.deferredTimer) clearTimeout(this.deferredTimer);
    this.deferredTimer = null;
    this.deferred = [];
    this.readyPromise = null;
  }
}
