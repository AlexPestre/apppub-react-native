import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { AppPub } from './index';
import { isFill, type BannerFill, type BannerResponse } from './types';

/**
 * <AdBanner /> — affichage d'une bannière AppPub.
 *
 * Cycle de vie : chargement → affichage → impression à la visibilité → clic →
 * télémétrie en tâche de fond → rafraîchissement.
 *
 * Le clic ouvre `clickUrl`, déjà calculée par le serveur avec le code de
 * parrainage dedans. Aucun aller-retour réseau ne s'intercale entre le doigt de
 * l'utilisateur et l'ouverture du lien.
 */

export interface AdBannerProps {
  /** Clé du placement, ex. "home_bottom". */
  placement: string;

  /** Force un format, sinon celui configuré sur le placement. */
  format?: string;

  style?: StyleProp<ViewStyle>;

  /** Contenu affiché quand aucune campagne n'est disponible. Défaut : rien. */
  fallback?: React.ReactNode;

  /** Délai de visibilité avant de compter l'impression, en ms. Défaut : 1000. */
  impressionDelayMs?: number;

  /** Désactive le rafraîchissement automatique. */
  disableAutoRefresh?: boolean;

  onLoad?: (banner: BannerFill) => void;
  onNoFill?: (reason?: string) => void;
  onError?: (error: Error) => void;
  onClick?: (banner: BannerFill) => void;
}

type State =
  | { status: 'loading' }
  | { status: 'filled'; banner: BannerFill }
  | { status: 'empty'; reason?: string }
  | { status: 'error'; error: Error };

export function AdBanner(props: AdBannerProps): React.ReactElement | null {
  const {
    placement,
    format,
    style,
    fallback = null,
    impressionDelayMs = 1000,
    disableAutoRefresh = false,
    onLoad,
    onNoFill,
    onError,
    onClick,
  } = props;

  const [state, setState] = useState<State>({ status: 'loading' });

  const mounted = useRef(true);
  const visible = useRef(false);
  const impressionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- chargement ----------------------------------------------------------

  const load = useCallback(async () => {
    try {
      const response: BannerResponse = await AppPub.fetchBanner({ placement, format });
      if (!mounted.current) return;

      if (isFill(response)) {
        setState({ status: 'filled', banner: response });
        onLoad?.(response);
        scheduleRefresh(response.refreshSeconds);
      } else {
        setState({ status: 'empty', reason: response.reason });
        onNoFill?.(response.reason);
        // Pas de campagne : on retente moins souvent que le rythme nominal.
        scheduleRefresh(120);
      }
    } catch (err) {
      if (!mounted.current) return;
      const error = err as Error;
      setState({ status: 'error', error });
      onError?.(error);
      scheduleRefresh(60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placement, format]);

  const scheduleRefresh = useCallback(
    (seconds: number) => {
      if (disableAutoRefresh) return;
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => {
        if (mounted.current) void load();
      }, Math.max(10, seconds) * 1000);
    },
    [disableAutoRefresh, load]
  );

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      if (impressionTimer.current) clearTimeout(impressionTimer.current);
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    };
  }, [load]);

  // --- impression ----------------------------------------------------------
  //
  // Une impression n'est comptée que si la bannière est montée, que l'app est
  // au premier plan, et que les deux conditions tiennent `impressionDelayMs`.
  // Sans ça, on compterait des affichages que personne n'a vus — écran éteint,
  // app en arrière-plan, vue démontée aussitôt.

  const armImpression = useCallback(
    (banner: BannerFill) => {
      if (impressionTimer.current) clearTimeout(impressionTimer.current);
      impressionTimer.current = setTimeout(() => {
        if (mounted.current && visible.current) {
          void AppPub.trackImpression(banner.token);
        }
      }, impressionDelayMs);
    },
    [impressionDelayMs]
  );

  useEffect(() => {
    if (state.status !== 'filled') return undefined;

    visible.current = AppState.currentState === 'active';
    if (visible.current) armImpression(state.banner);

    const sub = AppState.addEventListener('change', (next) => {
      visible.current = next === 'active';
      if (visible.current && state.status === 'filled') armImpression(state.banner);
      else {
        if (impressionTimer.current) clearTimeout(impressionTimer.current);
        // L'app passe en arrière-plan : les impressions vues partent maintenant,
        // sans attendre la prochaine bannière qui ne viendra peut-être pas.
        void AppPub.flushImpressions();
      }
    });

    return () => sub.remove();
  }, [state, armImpression]);

  // --- clic ----------------------------------------------------------------

  const handlePress = useCallback(async () => {
    if (state.status !== 'filled') return;
    const banner = state.banner;

    onClick?.(banner);

    // L'ouverture d'abord, la télémétrie ensuite : l'utilisateur n'attend jamais.
    try {
      await Linking.openURL(banner.clickUrl);
    } catch (err) {
      onError?.(err as Error);
    }

    void AppPub.trackClick(banner.token);
  }, [state, onClick, onError]);

  // --- rendu ---------------------------------------------------------------

  if (state.status !== 'filled') {
    return <>{fallback}</>;
  }

  const { banner } = state;
  const width = banner.width ?? banner.image.width ?? undefined;
  const height = banner.height ?? banner.image.height ?? 50;

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={banner.altText ?? banner.headline ?? 'Publicité'}
      accessibilityHint={banner.ctaLabel ?? undefined}
      style={[styles.container, { width, height }, style]}
    >
      {banner.image.url ? (
        <Image
          source={{ uri: banner.image.url }}
          style={styles.image}
          resizeMode="contain"
          accessible={false}
        />
      ) : (
        <View style={styles.textFallback}>
          {banner.headline ? (
            <Text style={styles.headline} numberOfLines={1}>
              {banner.headline}
            </Text>
          ) : null}
          {banner.body ? (
            <Text style={styles.body} numberOfLines={2}>
              {banner.body}
            </Text>
          ) : null}
        </View>
      )}

      {/* Mention légale : une publicité doit être identifiable comme telle. */}
      <View style={styles.badge} pointerEvents="none">
        <Text style={styles.badgeText}>Pub</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  textFallback: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  headline: {
    fontSize: 14,
    fontWeight: '600',
  },
  body: {
    fontSize: 12,
    opacity: 0.8,
  },
  badge: {
    position: 'absolute',
    top: 2,
    left: 2,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 2,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  badgeText: {
    fontSize: 9,
    lineHeight: 11,
    color: '#fff',
  },
});

export default AdBanner;
