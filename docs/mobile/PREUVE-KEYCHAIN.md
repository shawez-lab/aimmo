# Preuve préparée du coffre iPhone

NAT02e ajoute un parcours natif d’essai exclusivement sous DEBUG sur simulateur. Il n’existe ni dans Release ni sur un appareil physique. Il utilise le vrai AimmoSessionStore et les API Security du système ; aucun coffre JavaScript ou chiffrement alternatif n’est créé.

Sur le simulateur neuf du lanceur existant, XCUITest génère deux valeurs distinctes à l’exécution. Il fait écrire cette paire, termine l’application, la relance et exige une relecture identique. La sonde relit aussi les attributs réels : WhenUnlockedThisDeviceOnly et absence de résultat pour une requête synchronisable. Une altération native de l’item doit ensuite être refusée par la vraie lecture.

L’effacement passe par le rangement de production avec les deux emplacements vides. L’item initialisé reste vide, comme lors d’une déconnexion normale ; aucun accès ne subsiste. Un nouveau processus confirme cette absence. Le nettoyage final est lui-même contrôlé, même après les étapes principales.

Le Debug sur simulateur emploie une copie du plist qui retire uniquement les deux chargements automatiques de storyboard. Tous les autres champs restent identiques. Release et appareil gardent leur configuration originale. Cette variante ne précharge jamais Main, même lors de la reconnexion d’une session UIKit après terminaison ; SceneDelegate construit déjà la fenêtre et le contrôleur habituels. Cette différence de configuration d’essai doit rester visible dans les preuves : elle ne démontre pas le démarrage Release complet. SceneDelegate choisit ensuite le contrôleur natif avant toute création de WebView ou de plugin de réseau. Un marqueur non secret précède la première écriture d’essai. Si le test s’interrompt, un lancement sans flag garde ce parcours natif et tente la purge. Un refus conserve le blocage, sans valeur ni détail privé dans le diagnostic. Le lancement suivant ne revient au parcours habituel qu’après confirmation du vide et retrait du marqueur. La suppression du simulateur neuf reste dans le finally du lanceur.

Les contrôles Node inspectent ce confinement et le raccordement au vrai bundle. L’analyse syntaxique Swift et le contrôle de types Foundation/Security ne lisent ni n’écrivent le coffre local de ce poste. Ils ne prouvent pas une exécution iPhone. Cette preuve restera en attente tant que le vrai XCUITest du dernier commit n’aura pas réussi. Elle ne prouvera pas une connexion à l’API, une réinstallation sur un autre appareil ni une synchronisation iCloud.

Sources primaires : [WhenUnlockedThisDeviceOnly](https://developer.apple.com/documentation/security/ksecattraccessiblewhenunlockedthisdeviceonly), [requêtes synchronisables](https://developer.apple.com/documentation/security/ksecattrsynchronizable).

Confinement de scène : [storyboard initial de UIKit](https://developer.apple.com/documentation/uikit/uisceneconfiguration/storyboard).
