import type { StorageAdapter } from './types';

/**
 * Persistance du SDK.
 *
 * Le cœur du SDK ne connaît que l'interface StorageAdapter — c'est ce qui lui
 * permet d'être testé sans React Native, et réutilisé tel quel côté web.
 */

export const KEYS = {
  deviceId: '@apppub/deviceId',
  referralCode: '@apppub/referralCode',
  programKey: '@apppub/programKey',
} as const;

/** Implémentation en mémoire : tests, et repli si AsyncStorage est absent. */
export class MemoryStorage implements StorageAdapter {
  private map = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.map.delete(key);
  }
}

/**
 * Identifiant de terminal, généré une fois puis persisté.
 *
 * Volontairement anonyme : ni IDFA, ni Advertising ID, ni empreinte matérielle.
 * Un simple UUID v4 local, effacé avec les données de l'application. Cela évite
 * les déclarations App Tracking Transparency et le consentement publicitaire,
 * au prix d'un comptage d'utilisateurs uniques approximatif après réinstallation.
 */
export async function getOrCreateDeviceId(storage: StorageAdapter): Promise<string> {
  const existing = await storage.getItem(KEYS.deviceId);
  if (existing) return existing;
  const generated = uuidv4();
  await storage.setItem(KEYS.deviceId, generated);
  return generated;
}

/** UUID v4 sans dépendance externe. */
export function uuidv4(): string {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variante RFC 4122
  const hex: string[] = [];
  for (let i = 0; i < 16; i += 1) hex.push(bytes[i].toString(16).padStart(2, '0'));
  return (
    hex.slice(0, 4).join('') +
    '-' +
    hex.slice(4, 6).join('') +
    '-' +
    hex.slice(6, 8).join('') +
    '-' +
    hex.slice(8, 10).join('') +
    '-' +
    hex.slice(10, 16).join('')
  );
}

/**
 * Octets aléatoires. Utilise crypto.getRandomValues quand il existe (React
 * Native récent, navigateurs), sinon Math.random — suffisant ici, l'identifiant
 * n'a aucune valeur de sécurité.
 */
function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  const g = globalThis as unknown as {
    crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array };
  };
  if (g.crypto && typeof g.crypto.getRandomValues === 'function') {
    g.crypto.getRandomValues(out);
    return out;
  }
  for (let i = 0; i < length; i += 1) out[i] = Math.floor(Math.random() * 256);
  return out;
}
