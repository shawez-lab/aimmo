# NAT01 · L'application existante dans une enveloppe native

Demande de Shawez du 29 novembre 2026. Première proposition d'un chantier séparé des corrections de design.

## Périmètre

Préparer les projets iPhone et Android avec Capacitor et embarquer les fichiers de l'application existante. Aucune page distante n'obtient le pont natif. L'interface s'ouvre sans téléchargement initial. Les lectures et gestes passent par l'API existante, sous les mêmes droits et contrôles.

## Critères testables

- Le paquet contient la coquille, les scripts de page et la visite hors ligne, tirés du même catalogue que le Worker.
- Le démarrage ouvre `/app/`, sans `server.url` ni autorisation de navigation vers un domaine externe.
- Le transport refuse une destination extérieure, les identifiants dans l'adresse et les redirections ; les erreurs restent visibles par les traitements existants.
- La session et les données locales restent gérées par les mécanismes existants, sans compte ni clé embarqués.
- Les zones sûres et les barres système suivent le thème du téléphone, avec un texte de secours en cas de panne native.
- Le script prépare les deux projets et permet une construction non signée. Un SDK absent arrête la commande avec une raison explicite.
- Tests avec données inventées uniquement, puis `npm run check`, `npm test`, `npm run garde-fous`.

## Suite

NAT02 : liens profonds, reprise de session et visites hors réseau dans les WebViews. NAT03 : notifications natives en passant par le contrôle central des envois. NAT04 : icônes à toutes les tailles et lancement issus du logo DS016. NAT05 : fiches des stores, captures inventées, confidentialité provisoire et notes de relecture.

Les comptes développeur, paiements, signatures et publication restent hors de cette proposition. Aucun document signé ni envoi n'est modifié.
