# La preuve du SDK iPhone

`npm run test:ios --workspace @aimmo/mobile` demande un Xcode complet et un runtime iOS installé. Le lanceur régénère les ressources de marque, construit la coquille, synchronise Capacitor, crée un iPhone neuf compatible, exécute le vrai bundle XCUITest puis retire seulement cet appareil. Il garde le résultat dans `packages/mobile/build/ios-ui-results.xcresult`.

Le test lit « Connexion » à travers l'accessibilité de la vraie WKWebView et refuse les secours d’un rangement sécurisé ou d’une liaison native en panne. Il ouvre la saisie de clé et tape seulement `abc`, trop court pour partir vers l'API. Il vérifie le maintien sur cet écran, puis la fermeture complète, la relance et un vrai passage par l'arrière-plan avec retour au premier plan. Les captures de ces écrans sans donnée sont attachées au résultat Xcode.

Le simulateur doit être créé par ce lanceur. Aucun compte, aucune clé valide, aucun serveur de démonstration ni transport fictif n'est ajouté au produit.

La preuve native est l'exécution verte du travail macOS avec son résultat Xcode. Le contrôle du lanceur, le parsing Swift et Chromium ne prouvent pas une exécution iOS. L'environnement local sans Xcode complet ne peut pas annoncer ce résultat.

Ces premiers essais ne prouvent pas une connexion complète à l'API ni la persistance d'un accès après connexion. Les liens universels attendent H80 et l'association du vrai domaine. Ouvrir une adresse dans Safari sans cette association n'est pas une preuve d'ouverture de l'application. Ces limites restent visibles avant le dépôt au store.

Référence de la commande de test et du choix de destination : [documentation Apple sur xcodebuild](https://developer.apple.com/library/archive/technotes/tn2339/_index.html).
