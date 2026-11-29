# NAT06 · Relevé du démarrage Android

L’instrumentation exige un émulateur neuf. Elle vide les deux emplacements du coffre avant et après le scénario, ouvre la vraie MainActivity et attend Connexion, le pont et sa disponibilité. Aucune clé inventée ne part vers l’API officielle.

Le collecteur lit les cinq réponses initiales et tout chemin de code supplémentaire observé par la WebView. Il relève le HTML réellement servi par le serveur local Capacitor, qui contient le runtime et les en-têtes de plugins injectés par JSInjector. Ce code inline apparaît séparément dans l’inventaire mais ne s’ajoute pas une seconde fois au total du HTML. Les sources originales proviennent des assets de la même application installée. Le SDK n’est pas modifié.

Une ressource extérieure, un paramètre ambigu, un encodage UTF-8 invalide ou une injection SDK absente refuse le relevé. Les réponses de données API et médias ne sont pas lues. Un script placé sous un chemin de données reste refusé. Le contenu du DOM et les stockages privés ne sont pas capturés.

Le brut de code reste temporairement dans le répertoire privé de l’application de test. Le job le récupère avec run-as, produit startup-android-report.json puis supprime le brut local et celui de l’émulateur. L’artefact public contient seulement des tailles, chemins de code, empreintes et noms de plugins. Le plafond demeure 49 152 octets compressés ; le rapport peut établir qu’il est dépassé sans le relever. Le scénario Connexion sans accès ne prouve pas le poids du premier tableau de bord.

Les tests Node exécutent le vrai corps du collecteur et vérifient le calcul, les exclusions et les fermetures. Ils ne compilent pas Java et ne constituent pas une exécution Android. Le job Linux avec SDK doit compiler puis exécuter NativeStartupBudgetTest et produire le rapport avant toute affirmation de mesure réelle.

Le calcul Node utilise explicitement gzip niveau 9, comme le contrôle de référence audit.gzipSize ; le niveau figure dans le rapport exporté. Le relevé conserve son plafond inchangé.

Seuls les initiateurs de données fetch, xmlhttprequest et img peuvent être exclus sous /v1 ou /medias, sans lire leur corps. Un initiateur CSS reste du code potentiel, notamment pour un import, et refuse le relevé hors des chemins de code locaux admis.
