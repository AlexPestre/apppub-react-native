# @apppub/react-native

SDK AppPub pour React Native : affiche une bannière publicitaire et injecte le
code de parrainage dans le lien de destination.

---

## Démarrage rapide

**Première installation ? Suivez le [tutoriel pas à pas](TUTORIEL.md) (5 minutes).**

```bash
npm install github:AlexPestre/apppub-react-native#v0.3.0
npm install @react-native-async-storage/async-storage
```

```tsx
import { start, AdBanner } from '@apppub/react-native';

start('ap_…');                          // clé de la fiche de l'app sur apppub.fr

<AdBanner placement="home_bottom" />
```

Seule la clé SDK est demandée : le relais `https://api.apppub.fr`, l'App ID et
la clé REST de la régie sont intégrés au SDK. `configure({ … })` reste
disponible pour les réglages avancés, et les apps configurées avant la 0.3
n'ont rien à changer.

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
