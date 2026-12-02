# NAT02e · La paire d’accès survit dans le vrai coffre iPhone

Préparer un essai système de AimmoSessionStore sur le simulateur neuf du lanceur existant. Ne pas créer une autre implémentation du coffre, de réponse JavaScript ou de transport. Aucun compte ni accès valide, aucun appel API.

Critères écrits avant le code :

- XCUITest produit deux valeurs inventées à l’exécution, demande leur écriture par le vrai AimmoSessionStore, termine complètement l’application puis relit exactement la même paire dans un nouveau processus.
- Les attributs retournés par Security confirment WhenUnlockedThisDeviceOnly et l’absence de synchronisation. Une corruption native de l’item réel doit provoquer un refus de lecture, sans détail privé dans le diagnostic.
- L’essai efface les deux accès par le vrai rangement, termine puis confirme leur absence dans un nouveau processus. Le nettoyage reste tenté après un échec et le lanceur retire toujours son seul simulateur.
- Le parcours est exclu entièrement de Release et des appareils physiques. Dans une construction DEBUG sur simulateur, il ouvre un contrôleur natif avant toute création de WebView ou de plugin de réseau. Aucun accès inventé ne peut être présenté à l’API officielle.
- Un marqueur non secret est posé avant l’écriture. Si l’essai s’arrête brutalement, même un lancement sans flag reste natif et tente l’effacement avant toute autre ouverture. Un refus de coffre ou de marqueur conserve ce blocage et affiche seulement un échec générique.
- Les autres parcours et le coffre de production ne sont pas refactorisés. Node, analyse syntaxique Swift, check et garde-fous ne sont pas une preuve Keychain : seule l’exécution iPhone exacte verte permettra de la revendiquer.

Une tâche, une branche, une proposition. Suite complète et relecture indépendante avant publication ; puis Codex, Vérifier et iPhone verts sur le dernier commit. Aucun secret fixe, aucune donnée réelle ni nouvelle dépense.
