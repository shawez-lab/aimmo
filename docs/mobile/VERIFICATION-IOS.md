# La preuve du SDK iPhone

`npm run test:ios --workspace @aimmo/mobile` demande un Xcode complet et un runtime iOS installé. Le lanceur régénère les ressources de marque, construit la coquille, synchronise Capacitor, crée un iPhone neuf compatible, exécute le vrai bundle XCUITest puis retire seulement cet appareil. Il garde le résultat dans `packages/mobile/build/ios-ui-results.xcresult`.

Le test lit « Connexion » à travers l'accessibilité de la vraie WKWebView et refuse les secours d’un rangement sécurisé ou d’une liaison native en panne. Il ouvre la saisie de clé et tape seulement `abc`, trop court pour partir vers l'API. Il vérifie le maintien sur cet écran, puis la fermeture complète, la relance et un vrai passage par l'arrière-plan avec retour au premier plan. Les captures de ces écrans sans donnée sont attachées au résultat Xcode.

Le simulateur doit être créé par ce lanceur. Pour ce seul test DEBUG sur simulateur, Xcode garde la signature locale ad hoc et injecte les habilitations de base nécessaires au vrai Keychain. Le lanceur impose l’identité locale `-`, une équipe et un profil vides, le SDK `iphonesimulator`, sans mise à jour de profil. Il n’emploie aucun certificat privé, compte Apple ni signature de distribution. La construction Release séparée reste sans signature.

Le premier travail réel de la tête 465e20da a compilé mais refusé le démarrage sécurisé : les deux processus de l’application ont reçu `errSecMissingEntitlement` de Keychain, code -34018. Le lanceur désactivait alors la signature et ses habilitations jusque dans le test. Ce diagnostic ne justifie ni de simuler le coffre ni de retirer les assertions sur les secours. Sur la tête 88d7ab55, la signature locale corrige ce refus : le premier écran sécurisé et le test complet de relance et retour actif passent. Le travail iPhone reste rouge : après la saisie trop courte, la validation HTML conserve le clavier et fait défiler le titre hors écran. Le parcours corrigé referme le vrai volet, attend la disparition du clavier et remonte avant de conserver les mêmes assertions de visibilité et d’absence des secours. Il doit encore passer le vrai job macOS ; aucune réussite globale iOS n’est revendiquée. Aucun compte, aucune clé valide, aucun serveur de démonstration ni transport fictif n'est ajouté au produit.

La preuve native est l'exécution verte du travail macOS avec son résultat Xcode. Le contrôle du lanceur, le parsing Swift et Chromium ne prouvent pas une exécution iOS. L'environnement local sans Xcode complet ne peut pas annoncer ce résultat.

Ces premiers essais ne prouvent pas une connexion complète à l'API ni la persistance d'un accès après connexion. Les liens universels attendent H80 et l'association du vrai domaine. Ouvrir une adresse dans Safari sans cette association n'est pas une preuve d'ouverture de l'application. Ces limites restent visibles avant le dépôt au store.

Référence de la commande de test et du choix de destination : [documentation Apple sur xcodebuild](https://developer.apple.com/library/archive/technotes/tn2339/_index.html).

Références du diagnostic : [habilitation Keychain manquante](https://developer.apple.com/documentation/security/errsecmissingentitlement), [réglages de construction Xcode](https://developer.apple.com/documentation/xcode/build-settings-reference).
