# NAT02 · Liens, connexion durable et reprise sans réseau

Préparation isolée au-dessus de NAT01. Le parent NAT01 final sera repris avant proposition ; aucune modification de sa copie de stabilisation ni des fichiers PLAN, JOURNAL ou HUMAIN dans ce lot.

- Les seuls liens admis sont HTTPS, sur l’origine officielle de l’API, vers les écrans DS007, l’invitation existante ou un envoi de notification. L’écran reste embarqué. Une invitation n’est consommée qu’au geste déjà prévu par Z05.
- À froid et à chaud, App.getLaunchUrl et appUrlOpen suivent le même contrôle. Une lecture lente de la connexion native retient le démarrage de l’application jusqu’à sa fin.
- Les accès de l’appareil vont dans Keychain sur iOS et sous chiffrement Keystore sur Android, sans réinjection dans localStorage. Une écriture refusée n’est jamais annoncée comme une conservation réussie. La migration éventuelle attend le rangement protégé avant de retirer l’ancienne valeur.
- La connexion par passkey depuis l’origine locale reste fermée et dite comme indisponible ; sa préparation native sera le lot distinct NAT02b. Aucune origine R16 ni durée serveur n’est élargie.
- Relance, sortie et clé refusée sont testées ; une sortie pendant une écriture ne reconnecte pas ensuite. Les rôles restent vérifiés par l’API. Une panne de rangement ou de lecture ferme l’accès et donne un texte de secours sans accès ni URL dans les journaux.
- Au retour actif ou du réseau, la boîte hors ligne existante reprend avec les contrôles du serveur et ses mêmes clés d’envoi, sans double saisie. Le mode privé se verrouille en arrière-plan.
- Les déclarations d’association iOS/Android utilisent le seul domaine officiel. La preuve publique reste fermée sans les identifiants H80 ; aucun compte, certificat, accès ou domaine tiers n’est inventé.
- Catalogue initial mesuré à 44 637 octets compressés après annulation des remplacements dépassés. Le plafond de 49 152 reste inchangé, et le total avec les injections SDK doit encore être établi. Les gestes web existants, les contrôles centraux des envois et les déclarations caméra de NAT01 sont conservés.
- Preuves : fixtures inventées, vrais parcours Chromium, instrumentation native et compilation lorsqu’elles ont réellement tourné. Le poste n’a ni Java utilisable ni SDK simulateur Xcode ; aucune réussite native locale n’est annoncée. Check, suite complète et garde-fous verts, relectures indépendantes et Codex du dernier commit avant fusion.

Le contrôle du catalogue est une mesure partielle. Les scripts de démarrage injectés par le SDK doivent entrer dans le total : le lot de mesure complète et de réduction reste une condition avant de présenter le natif comme prêt, sans relever les 49 152 octets.
