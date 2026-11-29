# Applications iPhone et Android

NAT01 prépare une enveloppe native de l'application existante. Les fichiers sont embarqués dans le paquet signé, avec leurs scripts de page. La racine ouvre l'application sans téléchargement. Une page distante n'obtient jamais le pont natif.

## Préparer et construire

Depuis la racine du dépôt, sous Node 22 :

```sh
npm ci
npm run build:web --workspace @aimmo/mobile
npm run sync --workspace @aimmo/mobile
npm run build:android --workspace @aimmo/mobile
npm run build:ios --workspace @aimmo/mobile
```

Android demande un JDK 21 et le SDK Android 36. Les appareils sont pris en charge à partir d'Android 8, API 26 : le transport binaire de Capacitor n'écrit pas le corps des fichiers sur les API 24 et 25. iPhone demande macOS et Xcode 26 au minimum et cible iOS 15 ou plus récent. Les seuls outils de ligne de commande Apple ne suffisent pas. La commande iOS produit une application de simulateur, sans signature. La commande Android produit un AAB de version, non signé. Rien n'est téléversé vers un store.

Le workflow « Applications natives » construit ces deux paquets avec les outils des runners habituels et exécute les tests de lancement et de transport dans un émulateur Android. Aucun abonnement de construction n'est créé. Aucune commande n'accepte une licence à la place de Shawez : l'installation de l'image système doit être couverte par les licences déjà présentes sur le runner. Une construction ou un essai natif est prouvé seulement par son travail vert, jamais par la présence de fichiers de projet. Les artefacts de vérification expirent après sept jours.

Le test `mobile-shell.test.ts` ouvre le vrai HTML embarqué dans Chromium et vérifie l'entrée de l'agent et de la direction sans appel extérieur. Il prouve la coquille web ; il ne remplace pas le test de WebView Android `NativeLaunchTest`. Pour celui-ci, brancher un téléphone de test ou lancer un émulateur, puis exécuter `sh gradlew connectedDebugAndroidTest` dans `packages/mobile/android`. Aucun résultat natif n'est annoncé tant que ce test n'a pas réellement tourné sur un appareil ou un émulateur. Le rejeu iPhone sur simulateur appartient à NAT02.

## Transport et rangement

L'origine de l'API est une adresse publique fixe, sans accès embarqué. Le transport natif refuse tout autre domaine, les adresses contenant des identifiants et les redirections. Les corps de requête restent identiques, y compris les pièces binaires. Le JSON est transmis comme texte UTF-8, les autres corps comme octets. Les délais natifs sont bornés à trente secondes, au lieu des dix minutes par défaut sur iPhone. L'authentification et les refus restent ceux de l'API ; aucun contrôle d'envoi n'est déplacé dans le téléphone.

Les photos publiques utilisent le fetch original de la WebView, avec les identifiants omis, sans aucun en-tête d'accès fourni par l'appelant et sans redirection. Le jar de cookies du transport HTTP natif n'est jamais utilisé pour elles. Seuls les chemins publiés de la forme `/medias/biens/...` sont admis, en GET ou HEAD, avec éventuellement `?vignette=1`. La CSP autorise les images de cette seule origine. `AIMMO_MEDIA_ORIGIN` est placé par le bootstrap et ne peut pas être réécrit.

Le build contrôle les cinq fichiers initiaux, pont et styles natifs compris, avec le même plafond de 49 152 octets compressés que l'application web. Un fichier manquant ou un dépassement arrête la construction avant synchronisation des projets.

L'origine locale est stable, `localhost`. La connexion et la boîte hors réseau gardent les mécanismes de l'application existante. Aucune réponse de l'API n'est incluse dans le paquet. La sauvegarde automatique Android est désactivée pour empêcher de copier ces données dans une sauvegarde de l'appareil. Le comportement complet de reprise et les liens profonds seront rejoués en NAT02 dans les WebViews.

## Ce qui reste avant les stores

- NAT02 : liens profonds, reprise de session et tests des visites sans réseau dans les WebViews.
- NAT03 : notifications natives raccordées au contrôle central des envois, après configuration des services par Shawez.
- Ressources : les icônes et lancements sont régénérés depuis DS016, voir `RESSOURCES.md`. Leur compilation et leur affichage sur appareil restent à vérifier par les travaux natifs.
- NAT05 : fiches français et anglais, captures inventées aux tailles officielles, confidentialité provisoire, collecte des données, âge et notes de relecture.
- Comptes, signature et choix de publication : voir `chantier/HUMAIN.md`. Aucun compte, secret, accès ni mot de passe n'est créé par les scripts.

## Sources techniques

Consultées le 29 novembre 2026 : [installation de Capacitor](https://capacitorjs.com/docs/getting-started), [environnement requis](https://capacitorjs.com/docs/getting-started/environment-setup), [configuration de production](https://capacitorjs.com/docs/config), [transport HTTP natif](https://capacitorjs.com/docs/apis/http), [barres système et zones sûres](https://capacitorjs.com/docs/apis/system-bars).

## Caméra du Studio et de la visite

La coquille reprend les gestes photo déjà présents sur le web. iOS déclare `NSCameraUsageDescription` avec une explication française de leur usage. Android déclare `CAMERA` et rend caméra et autofocus facultatifs pour conserver le choix depuis les fichiers sur les appareils sans caméra. Aucune demande de permission n’est lancée au démarrage. Les déclarations n’ajoutent ni microphone ni localisation, que ce lot n’utilise pas. Le refus garde les secours de l’application existante ; l’essai sur appareil des gestes photo et de leur refus reste à joindre avant distribution.

Source vérifiée le 29 novembre 2026 : [description d’usage de la caméra Apple](https://developer.apple.com/documentation/bundleresources/information-property-list/nscamerausagedescription). Le contrôle Android de lancement lit aussi la permission dans le binaire construit et vérifie qu’elle n’est pas accordée automatiquement. Aucun essai système Android n’est présenté comme exécuté sur le poste sans SDK.
