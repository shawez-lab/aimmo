# Démonstration locale · fondation NAT05b1

Ce lot prépare un moteur sans ouvrir de mode dans l’application. Il ne prouve pas l’isolation d’une WebView iOS ou Android. Aucun visuel de store n’est fourni. Le vrai shell et la vraie API sont compilés depuis les modules existants, sans seconde API de réponses fabriquées.

Depuis Node 22, `npm run build --workspace @aimmo/demo` crée uniquement `packages/demo/dist`, ignoré par Git. La dépendance officielle SQLite Wasm est épinglée à 3.54.1-build1. Le générateur utilise les migrations et le parcours inventé du dépôt. L’identité Camille Exemple est fournie avant création ; les cas ordinaires restent Alex Parcours. Il reprend chaque conversation avant sa réponse, par le module de reprise humaine, puis avance jusqu’à la visite signée inventée. Il n’efface ni ne réécrit d’historique pour enlever des réponses. Aucun message sortant ni appel de canal ne doit exister.

`seed.sqlite`, `seed.json`, `sqlite3.wasm` et `demo-worker.mjs` sont les quatre assets. `manifest.json` donne leur SHA-256 et celui des sources effectivement compilées, de toutes les migrations et du fichier de verrouillage des dépendances. La base contient des identifiants aléatoires : sa reproductibilité est celle de sa provenance et de ses empreintes, pas celle de ses octets entre deux fabrications. Le manifeste et les faits ne contiennent aucun accès. Aucun asset généré n’entre dans Git ni dans le chargement ordinaire de production.

## Contrat de l’hôte futur

L’hôte lit seulement les assets embarqués et crée un Worker de cette démonstration. Il lui adresse un message `boot` avec un identifiant entier positif et deux ArrayBuffer, `seed` et `wasm`. Les empreintes et faits attendus sont dans le Worker construit, jamais acceptés depuis le message. Le Worker vérifie les deux empreintes avant de charger SQLite. Sa réponse `ready` fournit les faits, la génération et un accès aléatoire créé à l’exécution. Seule son empreinte configure l’API éphémère, limitée à l’agent et au réseau du jeu.

Chaque message suivant est `command` avec un identifiant et une commande. `request` porte génération, URL, méthode, en-têtes admis et corps facultatif. Les seules destinations sont les chemins autorisés de `https://demo.aimmo.invalid` ; cette URL est une origine logique du moteur, pas la preuve d’un schéma natif iOS valide. GET, HEAD et POST sont les seules méthodes. Le moteur appelle `handleRequest` et retourne sa réponse véritable, erreurs comprises. L’hôte devra rendre le shell existant, aligner son horloge sur `facts.now` et montrer les fonctions non raccordées comme indisponibles. Aucun média ou document absent ne reçoit une fausse réponse de succès.

Requêtes, reset et fermeture attendent dans une seule file. `reset` ferme d’abord l’ancienne base et son accès, recrée une base mémoire depuis le seed vérifié et renouvelle génération et accès. Une ancienne requête en attente est refusée après lui. Une panne laisse l’ancienne base fermée ; un nouveau reset peut reprendre. `close` est terminal pour ce Worker. L’hôte doit ensuite le terminer et détruire sa seule WebView. Le moteur ne touche jamais localStorage, IndexedDB ni au stockage d’une autre origine.

SQLite n’ouvre que `:memory:` ; les VFS kvvfs et OPFS sont désactivés puis retirés s’ils restent compilés. La mémoire partagée est refusée. Le Worker verrouille fetch, XHR, WebSocket, EventSource et WebTransport avant l’initialisation. Aucun connecteur réel n’est configuré ; les automatismes restent fermés et le mode est essai. Ces défenses locales ne remplacent pas les interceptions natives et la CSP de NAT05b2.

## Limites à lever dans NAT05b2

L’ouverture doit se faire dans une WebView neuve, isolée de l’espace réel, sans pont Capacitor, Keychain ou Keystore, sans stockage persistant. Il reste à prouver sur les deux plateformes la fermeture de toute navigation et de toute requête dès le premier chargement, le chargement local Worker et Wasm, la destruction à la sortie et la conservation d’un brouillon témoin réel. L’origine logique ne peut pas être installée comme un handler HTTPS iOS. Aucune entrée de production ne doit être ouverte avant ces preuves.

Les tests de ce lot utilisent le vrai Worker Node et le vrai SQLite Wasm, sans navigateur. Ils prouvent lecture, écriture relue, reset, accès périmé, refus et fermeture ; ils vérifient aussi les assets réellement construits. Les essais natifs et les captures restent à faire. Aucun compte de service ni mot de passe de démonstration n’est nécessaire.

Références : [paquet officiel SQLite Wasm](https://www.sqlite.org/wasm/doc/trunk/npm.md), [chargement en mémoire](https://www.sqlite.org/wasm/doc/trunk/cookbook.md), [désérialisation et propriété du buffer](https://sqlite.org/c3ref/deserialize.html).
