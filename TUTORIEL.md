# Installer AppPub dans une app React Native — 5 minutes

AppPub affiche dans votre app une bannière vers les apps d'autres développeurs,
et la vôtre apparaît chez eux. Un seul code pour iOS et Android.

**Il vous faut :** React Native 0.68 ou plus (Expo compris).

---

## Étape 1 — Créer votre app sur apppub.fr (2 min)

1. Allez sur **https://apppub.fr** et créez votre compte (*Inscription*).
2. Dans **Mon compte**, cliquez **Activer le compte éditeur**.
3. Dans **Mes applications**, cliquez **Ajouter une application**. Si votre
   app existe sur les deux stores, créez-en une pour iOS et une pour Android :
   chacune a sa clé, et ses statistiques séparées.
4. Ouvrez la fiche de l'app et copiez la **clé SDK**. Elle commence par `ap_`.

Un emplacement `home_bottom` est créé d'office. Vous pourrez en ajouter d'autres
depuis la même fiche.

> La clé SDK n'est pas un secret : elle peut vivre dans votre code et dans Git.

---

## Étape 2 — Ajouter le paquet (1 min)

```bash
npm install github:AlexPestre/apppub-react-native#v0.3.0
npm install @react-native-async-storage/async-storage
```

Le second paquet garde le code de parrainage et l'identifiant anonyme entre deux
lancements. Sur iOS sans Expo, terminez par `cd ios && pod install`.

---

## Étape 3 — Démarrer AppPub (1 ligne)

Au lancement, par exemple dans `App.tsx` :

```tsx
import { start } from '@apppub/react-native';

start('ap_VOTRE_CLE');
```

Avec deux clés (iOS et Android) :

```tsx
import { Platform } from 'react-native';

start(Platform.OS === 'ios' ? 'ap_CLE_IOS' : 'ap_CLE_ANDROID');
```

---

## Étape 4 — Afficher la bannière (1 ligne)

Là où elle doit apparaître, avec la clé d'emplacement de votre fiche :

```tsx
import { AdBanner } from '@apppub/react-native';

<View style={{ flex: 1 }}>
  <MonContenu />
  <AdBanner placement="home_bottom" />
</View>
```

Sans campagne disponible, la bannière se masque et ne laisse pas de trou :
votre mise en page doit fonctionner avec ou sans elle.

---

## Étape 5 — Vérifier que ça marche (1 min)

1. Remplacez temporairement la ligne de l'étape 3 par :
   ```tsx
   start('ap_VOTRE_CLE', { debug: true });
   ```
2. Lancez l'app et regardez la console Metro :
   - `"fill":true` → une bannière est servie, tout fonctionne ;
   - `"fill":false` avec `no_eligible_campaign` → l'installation est bonne, mais aucune campagne
     ne vise encore votre app ;
   - `Application désactivée` → votre app attend la validation de la régie
     (quelques heures en général) ;
   - `Application inconnue` → la clé SDK est mal copiée.
3. Retirez `debug: true` avant de publier.

---

## Pour aller plus loin

- **Parrainage :**
  ```tsx
  start('ap_VOTRE_CLE', { userId: utilisateur.id });
  setReferral({ code: codeDeParrainage });
  ```
- **Plusieurs emplacements :** créez-les sur apppub.fr (`game_end`, `menu`…)
  et utilisez leur clé dans `<AdBanner placement="…" />`.
- **Pubs existantes :** AppPub cohabite avec AdMob ou toute autre régie.

La référence complète est dans le [README](README.md).

**Une question ?** alexandre@letsgrowapps.com, ou le Discord :
https://letsgrowapps.com/discord
