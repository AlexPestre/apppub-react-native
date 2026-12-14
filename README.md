# @apppub/react-native

SDK AppPub pour React Native : affiche une bannière publicitaire et injecte le
code de parrainage dans le lien de destination.

---

## Installation

```bash
npm install @apppub/react-native
npm install @react-native-async-storage/async-storage   # recommandé
```

AsyncStorage est optionnel mais fortement conseillé : sans lui, l'identifiant de
terminal est régénéré à chaque lancement, ce qui fausse le plafonnement de
fréquence et le comptage d'utilisateurs uniques. Le SDK prévient dans la console
et continue de fonctionner.

---

## Configuration

Une fois, au démarrage de l'application.

```ts
import { configure } from '@apppub/react-native';

await configure({
  sdkKey: 'ap_…',            // créé depuis l'app web AppPub
  appId: 'rE7LNg…',          // App ID Back4App de l'app AppPub
  restApiKey: '…',           // REST API key Back4App
  serverUrl: 'https://api-pub.ap-ce.com', // le relais, jamais Back4App en dur

  appVersion: '2.1.0',       // ciblage par version
  country: 'FR',
  language: 'fr-FR',
  externalUserId: user?.id,  // doit correspondre au referrerId ReferralKit
});
```

Aucune de ces valeurs n'est un secret : le `sdkKey` et la REST API key sont
conçus pour vivre dans un binaire mobile. Toute la logique sensible — sélection
de campagne, budget, facturation — reste côté serveur.

**`serverUrl` : toujours le relais `https://api-pub.ap-ce.com`.** Le jour où le
backend change d'hébergeur, seule la destination du relais change, et les
versions déjà publiées de l'app continuent de fonctionner.

### Une requête par bannière

Depuis la 0.2, la confirmation d'affichage accompagne la demande de bannière
suivante au lieu de partir seule : une requête serveur par bannière au lieu de
deux. Les confirmations en attente partent seules quand l'app passe en
arrière-plan (le composant `AdBanner` s'en charge), au bout de 90 secondes, ou
dès que 10 sont en attente.

Options de `configure` : `batchImpressions: false` pour revenir à l'envoi
immédiat (backend antérieur à la 0.2), `impressionFlushMs` pour changer le
délai. `flushImpressions()` force l'envoi.

---

## Affichage d'une bannière

```tsx
import { AdBanner } from '@apppub/react-native';

<AdBanner placement="home_bottom" />
```

C'est tout. Le composant gère le chargement, l'impression, le clic et le
rafraîchissement automatique.

### Options

```tsx
<AdBanner
  placement="home_bottom"
  format="banner_320x50"          // sinon celui du placement
  impressionDelayMs={1000}        // visibilité requise avant de compter l'impression
  disableAutoRefresh={false}
  fallback={<MonContenuDeSecours />}
  onLoad={(banner) => {}}
  onNoFill={(reason) => {}}
  onClick={(banner) => {}}
  onError={(err) => {}}
/>
```

Quand aucune campagne n'est disponible, le composant rend `fallback` (rien par
défaut) — il ne réserve pas d'espace vide.

---

## Parrainage

Le SDK n'appelle **jamais** ReferralKit. C'est votre application qui obtient le
code, comme elle veut, et le lui transmet.

```ts
import { setReferral, clearReferral } from '@apppub/react-native';

// après connexion, quand le code est connu
const { code } = await ReferralKit.generateReferralCode({ referrerId: user.id, programKey });
await setReferral({ code });

// à la déconnexion
await clearReferral();
```

`setReferral` est appelable à tout moment. Les bannières déjà affichées gardent
leur URL ; les suivantes intègrent le nouveau code. Le SDK persiste la dernière
valeur connue et la réutilise au lancement suivant.

**Sans code, tout fonctionne quand même** : la bannière s'affiche et le clic part
sans paramètre `ref`. C'est le comportement normal au premier lancement, avant
connexion.

Le mode d'injection (`?ref=CODE` ou code dans le chemin) se règle campagne par
campagne dans l'app web AppPub, pas ici.

---

## Ce qui se passe au clic

L'URL de destination est calculée **par le serveur au moment de l'affichage**,
code de parrainage inclus. Au clic, le SDK ouvre l'URL immédiatement, puis envoie
la télémétrie en tâche de fond. L'utilisateur n'attend jamais le réseau.

Si la télémétrie échoue (réseau coupé), elle est mise en file d'attente et
rejouée au prochain appel réussi. La file est plafonnée à 50 événements et
chaque événement est retenté 3 fois au maximum.

---

## Vie privée

L'identifiant de terminal est un UUID aléatoire généré localement — ni IDFA, ni
Advertising ID, ni empreinte matérielle. Il disparaît avec les données de
l'application.

Conséquence pratique : pas de déclaration App Tracking Transparency à faire pour
ce SDK, au prix d'un comptage d'utilisateurs uniques approximatif après
réinstallation. Si votre application collecte par ailleurs un consentement
publicitaire, appelez simplement `configure()` après l'avoir obtenu.

---

## API

| Fonction | Rôle |
|---|---|
| `configure(config, options?)` | Initialise le SDK. À appeler une fois. |
| `setReferral({ code, programKey? })` | Déclare le code de parrainage. |
| `clearReferral()` | Efface le code. |
| `setExternalUserId(id)` | Met à jour l'identifiant utilisateur. |
| `<AdBanner />` | Composant d'affichage. |
| `AppPub` | Instance bas niveau, pour un rendu personnalisé. |

### Rendu personnalisé

Si `<AdBanner />` ne convient pas, pilotez le cycle vous-même :

```ts
import { AppPub, isFill } from '@apppub/react-native';

const response = await AppPub.fetchBanner({ placement: 'home_bottom' });
if (isFill(response)) {
  // afficher response.image.url
  await AppPub.trackImpression(response.token);   // quand c'est visible
  // au clic : ouvrir response.clickUrl, puis
  await AppPub.trackClick(response.token);
}
```

`trackImpression` et `trackClick` sont idempotents par jeton et ne lèvent jamais
d'erreur réseau — vous pouvez les appeler sans `try/catch`.

---

## Développement

```bash
npm install
npm test              # 26 tests du cœur, avec fetch simulé
npm run typecheck     # typage complet (nécessite react-native installé)
```

Le cœur du SDK (`src/core.ts`, `src/client.ts`, `src/storage.ts`) n'a aucune
dépendance React Native. Il sert de spécification de référence pour les portages
Flutter, Swift et Kotlin.
