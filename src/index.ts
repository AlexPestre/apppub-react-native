import { Platform as RNPlatform } from 'react-native';

import { AppPubCore, SDK_VERSION } from './core';
import { MemoryStorage } from './storage';
import type { AppPubConfig, Platform, StorageAdapter } from './types';

export { AdBanner, type AdBannerProps } from './AdBanner';
export { AppPubError } from './client';
export { AppPubCore, SDK_VERSION } from './core';
export { isFill } from './types';
export type {
  AppPubConfig,
  BannerFill,
  BannerNoFill,
  BannerResponse,
  FetchBannerOptions,
  Platform,
  ReferralInput,
  StorageAdapter,
} from './types';

/**
 * Instance partagée du SDK. Une seule par application.
 */
export const AppPub = new AppPubCore();

/**
 * Charge AsyncStorage s'il est installé, sinon retombe sur un stockage mémoire.
 *
 * Sans persistance, le deviceId change à chaque lancement : le plafonnement de
 * fréquence et le comptage d'utilisateurs uniques deviennent faux. Le SDK
 * fonctionne quand même — on prévient, on ne bloque pas.
 */
function resolveStorage(explicit?: StorageAdapter, debug?: boolean): StorageAdapter {
  if (explicit) return explicit;
  try {
    // require() plutôt qu'import : la dépendance est optionnelle, un import
    // statique ferait échouer le bundle des apps qui ne l'installent pas.
    const req = (globalThis as { require?: (id: string) => unknown }).require
      ?? (eval('typeof require !== "undefined" ? require : undefined') as
        | ((id: string) => unknown)
        | undefined);
    if (!req) return new MemoryStorage();

    const mod = req('@react-native-async-storage/async-storage') as
      | { default?: StorageAdapter }
      | StorageAdapter;
    const impl = ((mod as { default?: StorageAdapter }).default ??
      mod) as StorageAdapter | undefined;
    if (impl && typeof impl.getItem === 'function') return impl;
  } catch {
    // paquet absent
  }
  if (debug !== false) {
    console.warn(
      '[AppPub] @react-native-async-storage/async-storage introuvable — ' +
        'le SDK utilise un stockage mémoire. Le deviceId ne survivra pas au ' +
        "redémarrage de l'application, ce qui fausse le plafonnement de fréquence."
    );
  }
  return new MemoryStorage();
}

function detectPlatform(): Platform {
  switch (RNPlatform.OS) {
    case 'ios':
      return 'ios';
    case 'android':
      return 'android';
    case 'web':
      return 'web';
    default:
      return 'other';
  }
}

/**
 * Démarre AppPub en une ligne, au lancement de l'application.
 *
 * @example
 * ```ts
 * await start('ap_…');
 * ```
 *
 * La clé SDK se trouve sur apppub.fr, dans la fiche de l'application.
 * `userId` sert au parrainage, `appVersion` au ciblage par version (facultatifs).
 */
export function start(
  sdkKey: string,
  options?: { userId?: string | null; appVersion?: string | null; debug?: boolean }
): Promise<void> {
  return configure({
    sdkKey,
    externalUserId: options?.userId ?? null,
    appVersion: options?.appVersion ?? null,
    debug: options?.debug ?? false,
  });
}

/**
 * Initialise le SDK avec tous les réglages. Pour la plupart des apps,
 * `start` suffit. À appeler une fois, au démarrage de l'application.
 *
 * @example
 * ```ts
 * await configure({
 *   sdkKey: 'ap_…',
 *   appVersion: '2.1.0',
 *   externalUserId: user?.id,
 *   referralCode: storedReferralCode,   // facultatif
 * });
 * ```
 */
export function configure(
  config: AppPubConfig,
  options?: { storage?: StorageAdapter }
): Promise<void> {
  return AppPub.configure(config, {
    storage: resolveStorage(options?.storage, config.debug),
    platform: detectPlatform(),
    osVersion: String(RNPlatform.Version ?? ''),
  });
}

/**
 * Déclare le code de parrainage de l'utilisateur courant.
 *
 * Appelable à tout moment. L'application hôte reste seule responsable de son
 * obtention — via ReferralKit, son propre backend, ou un lien d'installation.
 *
 * @example
 * ```ts
 * const { code } = await ReferralKit.generateReferralCode({ … });
 * await setReferral({ code });
 * ```
 */
export function setReferral(input: { code: string | null; programKey?: string | null }) {
  return AppPub.setReferral(input);
}

/** Efface le code de parrainage, typiquement à la déconnexion. */
export function clearReferral(): Promise<void> {
  return AppPub.clearReferral();
}

/** Met à jour l'identifiant utilisateur sans reconfigurer le SDK. */
export function setExternalUserId(externalUserId: string | null): void {
  AppPub.setExternalUserId(externalUserId);
}

/**
 * Envoie tout de suite les impressions en attente de confirmation. Le composant
 * AdBanner l'appelle déjà au passage en arrière-plan ; utile si vous affichez
 * des bannières sans ce composant.
 */
export function flushImpressions(): Promise<void> {
  return AppPub.flushImpressions();
}

export default {
  AppPub,
  configure,
  setReferral,
  clearReferral,
  setExternalUserId,
  flushImpressions,
  SDK_VERSION,
};
