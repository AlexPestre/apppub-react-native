/**
 * Types publics du SDK AppPub.
 */

export type Platform = 'ios' | 'android' | 'web' | 'other';

export interface AppPubConfig {
  /** Clé publique de la PublisherApp, créée depuis l'app web AppPub. */
  sdkKey: string;

  /** App ID de la régie. Par défaut celui d'AppPub : inutile de le fournir. */
  appId?: string;

  /** Clé REST de la régie. Par défaut celle d'AppPub : inutile de la fournir. */
  restApiKey?: string;

  /** Adresse du serveur. Par défaut le relais https://api.apppub.fr */
  serverUrl?: string;

  /** Identifiant utilisateur côté app hôte. Doit correspondre au referrerId ReferralKit. */
  externalUserId?: string | null;

  /** Code de parrainage connu au démarrage. Modifiable ensuite via setReferral(). */
  referralCode?: string | null;

  /** Étiquette de reporting, rapproche AppPub et ReferralKit. */
  programKey?: string | null;

  /** Version de l'application hôte, ex. "2.1.0". Sert au ciblage par version. */
  appVersion?: string | null;

  /** Code pays ISO à deux lettres, ex. "FR". Sert au ciblage géographique. */
  country?: string | null;

  /** Langue, ex. "fr-FR". */
  language?: string | null;

  /**
   * Regroupe la confirmation d'affichage avec la demande de bannière suivante :
   * une requête serveur par bannière au lieu de deux. Défaut : true.
   * Nécessite un backend AppPub qui accepte `impressions` dans getBanner.
   */
  batchImpressions?: boolean;

  /**
   * Délai maximal avant d'envoyer seules les confirmations en attente, quand
   * aucune nouvelle bannière n'est demandée entre-temps. Défaut : 90 000 ms.
   */
  impressionFlushMs?: number;

  /** Timeout des appels réseau, en millisecondes. Défaut : 5000. */
  timeoutMs?: number;

  /** Active les logs de diagnostic dans la console. */
  debug?: boolean;
}

export interface ReferralInput {
  /** Code de parrainage, ex. "A3F9C2". */
  code: string | null;
  /** Étiquette de reporting, optionnelle. */
  programKey?: string | null;
}

export interface BannerAsset {
  url: string | null;
  width: number | null;
  height: number | null;
}

/** Réponse de getBanner quand une campagne est disponible. */
export interface BannerFill {
  fill: true;
  token: string;
  campaignId: string;
  creativeId: string;
  placementId: string;
  format: string;
  image: BannerAsset;
  width: number | null;
  height: number | null;
  altText: string | null;
  headline: string | null;
  body: string | null;
  ctaLabel: string | null;
  clickUrl: string;
  referralApplied: boolean;
  referralSource: string;
  refreshSeconds: number;
  servedAt: string;
}

/** Réponse de getBanner quand rien n'est à afficher. */
export interface BannerNoFill {
  fill: false;
  reason?: string;
}

export type BannerResponse = BannerFill | BannerNoFill;

export interface FetchBannerOptions {
  /** Clé du placement, ex. "home_bottom". */
  placement: string;
  /** Force un format, sinon celui configuré sur le placement. */
  format?: string;
}

/** Abstraction du stockage persistant, pour rester indépendant de React Native. */
export interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface DeviceInfo {
  deviceId: string;
  platform: Platform;
  osVersion?: string | null;
  sdkVersion: string;
}

export function isFill(response: BannerResponse): response is BannerFill {
  return response.fill === true;
}
