/**
 * Tests du cœur du SDK AppPub, avec un `fetch` simulé.
 *
 *   npm test
 *
 * Aucune dépendance React Native : on teste ce qui porte la logique — les
 * paramètres envoyés, la gestion du no-fill, la déduplication et la file
 * d'attente hors ligne.
 */

import assert from 'node:assert';

import { AppPubCore, SDK_VERSION } from '../src/core';
import { MemoryStorage } from '../src/storage';
import { stripUndefined } from '../src/client';

// --- micro framework -------------------------------------------------------

let passed = 0;
const failures: { name: string; err: Error }[] = [];

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    process.stdout.write(`  ✓ ${name}\n`);
  } catch (err) {
    failures.push({ name, err: err as Error });
    process.stdout.write(`  ✗ ${name}\n    ${(err as Error).message}\n`);
  }
}

function group(name: string): void {
  process.stdout.write(`\n${name}\n`);
}

// --- fetch simulé ----------------------------------------------------------

interface Call {
  fn: string;
  params: Record<string, unknown>;
}

interface MockOptions {
  /** Réponse par fonction. Peut être un objet, ou une fonction du numéro d'appel. */
  responses?: Record<string, unknown | ((callIndex: number) => unknown)>;
  /** Codes HTTP à renvoyer par fonction. */
  status?: Record<string, number>;
  /** Fonctions qui doivent échouer au niveau réseau. */
  networkError?: string[];
}

function installMockFetch(options: MockOptions = {}): { calls: Call[] } {
  const calls: Call[] = [];
  const counters: Record<string, number> = {};

  (globalThis as { fetch?: unknown }).fetch = async (
    url: string,
    init: { body: string }
  ) => {
    const fn = decodeURIComponent(String(url).split('/functions/')[1] ?? '');
    const params = JSON.parse(init.body) as Record<string, unknown>;
    calls.push({ fn, params });

    counters[fn] = (counters[fn] ?? 0) + 1;

    if (options.networkError?.includes(fn)) {
      throw new Error('network down');
    }

    const status = options.status?.[fn] ?? 200;
    const raw = options.responses?.[fn];
    const result = typeof raw === 'function' ? raw(counters[fn]) : raw;

    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () =>
        status >= 200 && status < 300
          ? { result: result ?? { fill: false } }
          : { error: 'boom', code: 141 },
    };
  };

  return { calls };
}

const FILL = {
  fill: true,
  token: 'tok_1',
  campaignId: 'c1',
  creativeId: 'cr1',
  placementId: 'p1',
  format: 'banner_320x50',
  image: { url: 'https://cdn/x.png', width: 320, height: 50 },
  width: 320,
  height: 50,
  altText: null,
  headline: null,
  body: null,
  ctaLabel: null,
  clickUrl: 'https://boutique.fr/promo?ref=A3F9C2&ap_c=c1',
  referralApplied: true,
  referralSource: 'sdk',
  refreshSeconds: 60,
  servedAt: '2026-07-25T12:00:00.000Z',
};

const BASE = {
  sdkKey: 'ap_test',
  appId: 'APPID',
  restApiKey: 'RESTKEY',
};

async function makeSdk(config: Record<string, unknown> = {}) {
  const sdk = new AppPubCore();
  const storage = new MemoryStorage();
  await sdk.configure({ ...BASE, ...config } as never, {
    storage,
    platform: 'ios',
    osVersion: '18.2',
  });
  return { sdk, storage };
}

async function main(): Promise<void> {
  // --- helpers ---------------------------------------------------------------

  group('Utilitaires');

  await test('stripUndefined retire les undefined mais garde null et 0', () => {
    const out = stripUndefined({ a: undefined, b: null, c: 0, d: '' });
    assert.deepStrictEqual(Object.keys(out).sort(), ['b', 'c', 'd']);
  });

  await test('le deviceId est un UUID v4 persistant', async () => {
    const { sdk, storage } = await makeSdk();
    const first = sdk.getDeviceInfo()?.deviceId;
    assert.match(String(first), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);

    const sdk2 = new AppPubCore();
    await sdk2.configure(BASE as never, { storage, platform: 'ios' });
    assert.strictEqual(sdk2.getDeviceInfo()?.deviceId, first);
  });

  // --- parrainage ------------------------------------------------------------

  group('Parrainage');

  await test('le code passé à configure est retenu', async () => {
    installMockFetch();
    const { sdk } = await makeSdk({ referralCode: 'A3F9C2' });
    assert.strictEqual(sdk.getReferralCode(), 'A3F9C2');
  });

  await test('setReferral met à jour le code à chaud', async () => {
    installMockFetch();
    const { sdk } = await makeSdk();
    assert.strictEqual(sdk.getReferralCode(), null);
    await sdk.setReferral({ code: 'ZZZ999' });
    assert.strictEqual(sdk.getReferralCode(), 'ZZZ999');
  });

  await test('le code survit à un redémarrage du SDK', async () => {
    installMockFetch();
    const { sdk, storage } = await makeSdk();
    await sdk.setReferral({ code: 'PERSIST1' });

    const sdk2 = new AppPubCore();
    await sdk2.configure(BASE as never, { storage, platform: 'ios' });
    assert.strictEqual(sdk2.getReferralCode(), 'PERSIST1');
  });

  await test('clearReferral efface le code, y compris du stockage', async () => {
    installMockFetch();
    const { sdk, storage } = await makeSdk({ referralCode: 'A3F9C2' });
    await sdk.clearReferral();
    assert.strictEqual(sdk.getReferralCode(), null);

    const sdk2 = new AppPubCore();
    await sdk2.configure(BASE as never, { storage, platform: 'ios' });
    assert.strictEqual(sdk2.getReferralCode(), null);
  });

  await test('une chaîne vide équivaut à pas de code', async () => {
    installMockFetch();
    const { sdk } = await makeSdk();
    await sdk.setReferral({ code: '' });
    assert.strictEqual(sdk.getReferralCode(), null);
  });

  await test('le code est transmis à getBanner', async () => {
    const mock = installMockFetch({ responses: { getBanner: FILL } });
    const { sdk } = await makeSdk({ referralCode: 'A3F9C2' });
    await sdk.fetchBanner({ placement: 'home_bottom' });

    const call = mock.calls.find((c) => c.fn === 'getBanner');
    assert.strictEqual(call?.params.referralCode, 'A3F9C2');
  });

  await test('un code déclaré après configure part dans l\'appel suivant', async () => {
    const mock = installMockFetch({ responses: { getBanner: FILL } });
    const { sdk } = await makeSdk();

    await sdk.fetchBanner({ placement: 'home_bottom' });
    assert.strictEqual(mock.calls[0].params.referralCode, null);

    await sdk.setReferral({ code: 'LATE42' });
    await sdk.fetchBanner({ placement: 'home_bottom' });
    assert.strictEqual(mock.calls[1].params.referralCode, 'LATE42');
  });

  // --- serving ---------------------------------------------------------------

  group('Serving');

  await test('getBanner envoie le contexte complet', async () => {
    const mock = installMockFetch({ responses: { getBanner: FILL } });
    const { sdk } = await makeSdk({ appVersion: '2.1.0', country: 'FR', language: 'fr-FR' });
    await sdk.fetchBanner({ placement: 'home_bottom', format: 'banner_320x50' });

    const p = mock.calls[0].params;
    assert.strictEqual(p.sdkKey, 'ap_test');
    assert.strictEqual(p.placement, 'home_bottom');
    assert.strictEqual(p.format, 'banner_320x50');
    assert.strictEqual(p.platform, 'ios');
    assert.strictEqual(p.osVersion, '18.2');
    assert.strictEqual(p.appVersion, '2.1.0');
    assert.strictEqual(p.country, 'FR');
    assert.strictEqual(p.sdkVersion, SDK_VERSION);
    assert.ok(p.deviceId);
  });

  await test('un no-fill est renvoyé sans lever d\'erreur', async () => {
    installMockFetch({ responses: { getBanner: { fill: false, reason: 'no_creative' } } });
    const { sdk } = await makeSdk();
    const res = await sdk.fetchBanner({ placement: 'home_bottom' });
    assert.strictEqual(res.fill, false);
  });

  await test('une erreur serveur remonte à l\'appelant', async () => {
    installMockFetch({ status: { getBanner: 400 } });
    const { sdk } = await makeSdk();
    await assert.rejects(() => sdk.fetchBanner({ placement: 'home_bottom' }), /boom/);
  });

  await test('appeler une méthode sans configure lève une erreur explicite', async () => {
    const sdk = new AppPubCore();
    await assert.rejects(() => sdk.fetchBanner({ placement: 'x' }), /configure\(\)/);
  });

  // --- télémétrie ------------------------------------------------------------

  group('Télémétrie');

  await test('trackImpression n\'envoie qu\'une fois par jeton', async () => {
    const mock = installMockFetch({ responses: { trackImpression: { ok: true } } });
    const { sdk } = await makeSdk({ batchImpressions: false });

    await sdk.trackImpression('tok_1');
    await sdk.trackImpression('tok_1');
    await sdk.trackImpression('tok_2');

    assert.strictEqual(mock.calls.filter((c) => c.fn === 'trackImpression').length, 2);
  });

  await test('trackClick n\'envoie qu\'une fois par jeton', async () => {
    const mock = installMockFetch({ responses: { trackClick: { ok: true } } });
    const { sdk } = await makeSdk();

    await sdk.trackClick('tok_1');
    await sdk.trackClick('tok_1');

    assert.strictEqual(mock.calls.filter((c) => c.fn === 'trackClick').length, 1);
  });

  await test('une panne réseau ne fait jamais échouer trackImpression', async () => {
    installMockFetch({ networkError: ['trackImpression'] });
    const { sdk } = await makeSdk({ batchImpressions: false });
    await sdk.trackImpression('tok_1'); // ne doit pas lever
    assert.strictEqual(sdk.pendingCount(), 1);
  });

  await test('les événements en attente sont rejoués au retour du réseau', async () => {
    installMockFetch({ networkError: ['trackImpression'] });
    const { sdk } = await makeSdk({ batchImpressions: false });
    await sdk.trackImpression('tok_1');
    assert.strictEqual(sdk.pendingCount(), 1);

    // Réseau rétabli
    const mock = installMockFetch({ responses: { getBanner: FILL } });
    await sdk.fetchBanner({ placement: 'home_bottom' });
    await new Promise((r) => setTimeout(r, 10));

    assert.strictEqual(sdk.pendingCount(), 0);
    assert.ok(mock.calls.some((c) => c.fn === 'trackImpression'));
  });

  await test('une erreur définitive n\'est pas mise en file d\'attente', async () => {
    installMockFetch({ status: { trackImpression: 400 } });
    const { sdk } = await makeSdk({ batchImpressions: false });
    await sdk.trackImpression('tok_1');
    assert.strictEqual(sdk.pendingCount(), 0);
  });

  await test('la file d\'attente est plafonnée', async () => {
    installMockFetch({ networkError: ['trackImpression'] });
    const { sdk } = await makeSdk({ batchImpressions: false });
    for (let i = 0; i < 60; i += 1) await sdk.trackImpression(`tok_${i}`);
    assert.ok(sdk.pendingCount() <= 50, `file de ${sdk.pendingCount()} éléments`);
  });

  group('Confirmation groupée (une requête par bannière)');

  await test('par défaut, l\'impression attend la demande suivante', async () => {
    const mock = installMockFetch({ responses: { getBanner: FILL } });
    const { sdk } = await makeSdk();
    await sdk.trackImpression('tok_1');
    assert.strictEqual(mock.calls.filter((c) => c.fn === 'trackImpression').length, 0);
    assert.strictEqual(sdk.deferredCount(), 1);
    await sdk.fetchBanner({ placement: 'home_bottom' });
    const call = mock.calls.find((c) => c.fn === 'getBanner');
    assert.deepStrictEqual(call?.params.impressions, ['tok_1']);
    assert.strictEqual(sdk.deferredCount(), 0);
  });

  await test('sans impression en attente, aucun champ impressions', async () => {
    const mock = installMockFetch({ responses: { getBanner: FILL } });
    const { sdk } = await makeSdk();
    await sdk.fetchBanner({ placement: 'home_bottom' });
    assert.ok(!('impressions' in (mock.calls[0]?.params ?? {})));
  });

  await test('si la demande échoue, les impressions restent en attente', async () => {
    installMockFetch({ networkError: ['getBanner'] });
    const { sdk } = await makeSdk();
    await sdk.trackImpression('tok_1');
    await assert.rejects(sdk.fetchBanner({ placement: 'home_bottom' }));
    assert.strictEqual(sdk.deferredCount(), 1);
    const mock = installMockFetch({ responses: { getBanner: FILL } });
    await sdk.fetchBanner({ placement: 'home_bottom' });
    assert.deepStrictEqual(mock.calls.find((c) => c.fn === 'getBanner')?.params.impressions, ['tok_1']);
  });

  await test('flushImpressions envoie tout de suite (passage en arrière-plan)', async () => {
    const mock = installMockFetch({ responses: { trackImpression: { ok: true } } });
    const { sdk } = await makeSdk();
    await sdk.trackImpression('tok_1');
    await sdk.trackImpression('tok_2');
    await sdk.flushImpressions();
    assert.strictEqual(mock.calls.filter((c) => c.fn === 'trackImpression').length, 2);
    assert.strictEqual(sdk.deferredCount(), 0);
  });

  await test('sans nouvelle bannière, envoi seul après le délai', async () => {
    const mock = installMockFetch({ responses: { trackImpression: { ok: true } } });
    const { sdk } = await makeSdk({ impressionFlushMs: 20 });
    await sdk.trackImpression('tok_1');
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(mock.calls.filter((c) => c.fn === 'trackImpression').length, 1);
  });

  await test('une impression déjà confirmée n\'est jamais remise en attente', async () => {
    installMockFetch({ responses: { getBanner: FILL } });
    const { sdk } = await makeSdk();
    await sdk.trackImpression('tok_1');
    await sdk.fetchBanner({ placement: 'home_bottom' });
    await sdk.trackImpression('tok_1');
    assert.strictEqual(sdk.deferredCount(), 0);
  });

  await test('au-delà de 10 impressions en attente, envoi immédiat', async () => {
    const mock = installMockFetch({ responses: { trackImpression: { ok: true } } });
    const { sdk } = await makeSdk();
    for (let i = 0; i < 10; i += 1) await sdk.trackImpression(`tok_${i}`);
    assert.strictEqual(mock.calls.filter((c) => c.fn === 'trackImpression').length, 10);
    assert.strictEqual(sdk.deferredCount(), 0);
  });

  // --- résultat --------------------------------------------------------------

  process.stdout.write(`\n${passed} test(s) passé(s), ${failures.length} échec(s).\n`);
  process.exit(failures.length > 0 ? 1 : 0);

}

void main();
