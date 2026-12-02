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

## NAT08 · archive appareil iPhone sans signature

Sur macOS avec Xcode complet 26 ou plus récent et le SDK iPhone appareil installé, depuis la racine :

```sh
npm ci
npm run build:ios:archive --workspace @aimmo/mobile
```

Cette commande n’accepte aucun argument de signature ou de destination. Elle contrôle la présence du SDK `iphoneos`, prépare les icônes et la coquille avec leurs budgets existants, puis synchronise iOS. Elle appelle `xcodebuild` avec le projet `ios/App/App.xcodeproj`, le scheme `App`, Release, la destination `generic/platform=iOS`, le SDK `iphoneos`, `ARCHS=arm64`, `ONLY_ACTIVE_ARCH=NO` et l’action `archive`. La signature est désactivée par `CODE_SIGNING_ALLOWED=NO`, `CODE_SIGNING_REQUIRED=NO`, `CODE_SIGN_IDENTITY=` et le style manuel. Équipe et profils sont vides ; aucun `-allowProvisioningUpdates`, compte, licence acceptée ou export n’est demandé.

Le résultat est `packages/mobile/build/ios-device/AIMMO.xcarchive`, distinct du paquet `iphonesimulator` de `build:ios`. Une archive ou un rapport déjà présent arrête la commande avant préparation : déplacer ce seul résultat vers un dossier de conservation avant une nouvelle construction. Le script ne supprime pas une ancienne archive. Une erreur arrête la chaîne ; aucun rapport vert n’est écrit avant la vérification du produit.

Le contrôle lit les vrais plist compilés avec `plutil`. Il compare identifiants, nom et versions du bundle et de l’archive à la configuration Capacitor embarquée et à celle synchronisée. Il exige le français déclaré, les métadonnées appareil, le binaire arm64 avec `lipo` et sa plateforme IOS avec `vtool` ; arm64 seul ne distingue pas le simulateur. Il contrôle le catalogue d’icônes compilé, les storyboards et les fichiers essentiels de la coquille. `codesign --display` doit confirmer l’absence de signature ; aucun profil ni répertoire de signature n’est admis. Le rapport `archive-report.json` porte les résultats et empreintes des fichiers contrôlés. Il ne certifie ni une validation App Store ni des droits de signature.

Le job « iPhone archive appareil non signée » du workflow Applications natives doit devenir vert sur le commit proposé avant fusion de NAT08. Il construit avec le vrai SDK sur macOS et joint l’archive dans un tar pour conserver permissions et liens, ainsi que son rapport. Les essais Node du CLI remplacent explicitement les outils Apple dans un dossier temporaire ; ils prouvent les commandes et refus, jamais une compilation locale. Aucun SDK n’a été lancé pour ces essais.

**Cette archive non signée n’est pas installable et ne peut pas être distribuée.** Elle prouve une compilation appareil, pas un paquet prêt pour TestFlight ou l’App Store.

### Reprise H80 dans Xcode après ouverture du compte

La signature reste un travail humain après H79 et H80. Depuis le commit retenu, relancer `npm ci` puis `npm run sync --workspace @aimmo/mobile`, et ouvrir `packages/mobile/ios/App/App.xcodeproj` dans Xcode complet. Dans le target App, vérifier l’identifiant `fr.aimmo.agent`, les numéros de version et de build, puis choisir la vraie équipe dans Signing & Capabilities et la signature automatique. Vérifier les capacités réellement requises et les associations du vrai domaine avec les identifiants de signature H80. Aucun identifiant d’équipe, certificat, profil ou secret d’export ne va dans Git.

Choisir le scheme App et une destination appareil générique iOS, puis Product > Archive. Cette nouvelle construction signée n’emploie pas les options qui désactivent la signature du script NAT08. Dans Window > Organizer > Archives, sélectionner cette nouvelle archive, contrôler l’équipe et la signature, puis Validate App. Reprendre les essais nécessaires sur appareil signé avant distribution.

Depuis cette archive signée, Distribute App permet ensuite de choisir le circuit réel. Pour préparer seulement un fichier local, choisir l’option d’export proposée par Xcode et conserver sa configuration hors dépôt. Un envoi à App Store Connect ou à TestFlight reste un geste de publication distinct ; ce lot n’en réalise aucun. En CLI, Apple documente `xcodebuild -exportArchive -archivePath ... -exportPath ... -exportOptionsPlist ...` et demande de lire `xcodebuild -help` pour les options de la version installée. Aucun profil, méthode de distribution ou numéro d’équipe inventé n’est fourni ici. L’archive non signée de CI ne remplace pas cette reprise signée.

Sources Apple vérifiées : [TN2339 et commandes d’archive et d’export](https://developer.apple.com/library/archive/technotes/tn2339/), [destination générique iOS et action archive](https://developer.apple.com/documentation/xcode/creating-a-multi-platform-binary-framework-bundle), [distribution et Organizer](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases), [réglages de construction et signature](https://developer.apple.com/documentation/xcode/build-settings-reference), [langue par défaut du bundle](https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundledevelopmentregion), [langues gérées par l’application](https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundlelocalizations), [capacité arm64](https://developer.apple.com/documentation/bundleresources/information-property-list/uirequireddevicecapabilities).

La vérification du catalogue embarqué reste une mesure partielle : les injections SDK et le premier tableau de bord doivent conserver leurs contrôles distincts de poids dans NAT06, sans relever les 49 152 octets. L’archive appareil ne remplace pas cette preuve.

Dépendance d’intégration : NAT08 se place après le coffre NAT02e. Info.DebugSimulator.plist est redérivé du plist courant en retirant uniquement les deux chargements automatiques de storyboard. Ce dixième fichier reprend donc le français et la capacité arm64 sans rétablir les chargements automatiques ; le test d’égalité de NAT02e verrouille cette relation. Ne pas réintroduire une ancienne copie du plist de simulateur.
