# NAT02 · Liens, connexion durable et reprise sans réseau

Préparation isolée au-dessus de NAT01. Le parent NAT01 final sera repris avant proposition ; aucune modification de sa copie de stabilisation ni des fichiers PLAN, JOURNAL ou HUMAIN dans ce lot.

- Les seuls liens admis sont HTTPS, sur l’origine officielle de l’API, vers les écrans DS007, l’invitation existante ou un envoi de notification. L’écran reste embarqué. Une invitation n’est consommée qu’au geste déjà prévu par Z05.
- À froid et à chaud, App.getLaunchUrl et appUrlOpen suivent le même contrôle. Une lecture lente de la connexion native retient le démarrage de l’application jusqu’à sa fin.
- Les accès de l’appareil vont dans Keychain sur iOS et sous chiffrement Keystore sur Android, sans réinjection dans localStorage. Une écriture refusée n’est jamais annoncée comme une conservation réussie. La migration éventuelle attend le rangement protégé avant de retirer l’ancienne valeur.
- La connexion par passkey depuis l’origine locale reste fermée et dite comme indisponible ; sa préparation native sera le lot distinct NAT02b. Aucune origine R16 ni durée serveur n’est élargie.
- Relance, sortie et clé refusée sont testées ; une sortie pendant une écriture ne reconnecte pas ensuite. Les rôles restent vérifiés par l’API. Une panne de rangement ou de lecture ferme l’accès et donne un texte de secours sans accès ni URL dans les journaux.
- Au retour actif ou du réseau, la boîte hors ligne existante reprend avec les contrôles du serveur et ses mêmes clés d’envoi, sans double saisie. Le mode privé se verrouille en arrière-plan, annule les continuations engagées avant la pause et retire le texte sensible immédiatement. Les six régressions contrôlent la préparation serveur, le chiffrement, les déchiffrements avec bon et mauvais code, puis les lectures et dessins partiels ou complets. L’archive chiffrée et la note en cours restent intactes après cette simple fermeture ; aucune remise à zéro des essais ni ouverture tardive n’est admise.
- Les déclarations d’association iOS/Android utilisent le seul domaine officiel. La preuve publique reste fermée sans les identifiants H80 ; aucun compte, certificat, accès ou domaine tiers n’est inventé.
- Catalogue initial mesuré à 44 637 octets compressés après annulation des remplacements dépassés. Le plafond de 49 152 reste inchangé, et le total avec les injections SDK doit encore être établi. Les gestes web existants, les contrôles centraux des envois et les déclarations caméra de NAT01 sont conservés.
- Preuves : fixtures inventées, vrais parcours Chromium, instrumentation native et compilation lorsqu’elles ont réellement tourné. Le poste n’a ni Java utilisable ni SDK simulateur Xcode ; aucune réussite native locale n’est annoncée. Check, suite complète et garde-fous verts, relectures indépendantes et Codex du dernier commit avant fusion.

Le contrôle du catalogue est une mesure partielle. Les scripts de démarrage injectés par le SDK doivent entrer dans le total : le lot de mesure complète et de réduction reste une condition avant de présenter le natif comme prêt, sans relever les 49 152 octets.

Relecture du 2 décembre, P2 sur #865 : l’écran anglais déjà livré partage ses deux identifiants avec le routage DS007 web. Sa porte native doit accepter ces liens au lancement, avant le routeur et à chaud, avec les mêmes refus d’origine, de recherche et d’identifiants. Quatre rouges réels sont conservés avant l’ajout de la seule entrée anglais à deux identifiants ; aucun autre écran ni contrôle élargi.

Diagnostic du vrai job iPhone 143390640380 sur e451153b : après le tap, la hiérarchie conserve le volet fermé. Le sélecteur exact du texte désigne son bouton enfant de 21 points ; le volet entier mesure 49 points et porte le signe du CSS. Préparation limitée au sélecteur XCUITest du bouton parent, pour les deux états fermé et ouvert. Aucun DOM, produit, accès, assertion, délai ou geste du parcours ne change.

Le prédicat Swift réellement employé est exécuté par Foundation contre une réduction sans identifiants privés de cette hiérarchie. Rouge avant correction, puis choix du parent vérifié aux deux états et refus d'un autre volet. Ce test s'exécute obligatoirement dans le job macOS avant XCUITest ; ailleurs, son cas Foundation se signale sauté. La préparation et les vérifications Node ne prouvent pas le nouveau tap iPhone : la confirmation SDK reste nécessaire.


### Notice réservée au HTML natif

La phrase d’aide sur la clé d’appareil n’est pas utile dans les deux pages web. Elle est désormais ajoutée uniquement aux HTML embarqués de l’agent et de la direction, avant la construction du paquet, au même emplacement et sans modifier son texte. L’ancre doit être unique ; une ancre absente ou répétée et une notice déjà présente ferment la construction. Le catalogue reçu reste intact.

Les essais Node vérifient les deux pages web sans notice, la notice identique une fois dans les HTML natifs agent, direction et racine, le refus des ancres invalides et le catalogue inchangé. La mesure Node22 isole un gain HTML de 77 octets compressés ; le script et les styles publics restent identiques. BR103 conserve son assertion et sa réserve de 8 000 octets. Ce correctif n’annonce aucune compilation SDK ni réussite de la distribution.
