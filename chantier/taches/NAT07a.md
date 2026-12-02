# NAT07a · Mettre en vente chargé au geste

Préparation initiale sur NAT06 `8800d68`, puis reprise des seuls six chemins sur le parent natif `9538b102`. Les corrections de contrat enfant et des identifiants avec underscore de `5044ea6` sont conservées. Extraire le corps de l’écran Mettre en vente dans `/app/vente.js`, avec un petit chargeur commun au Web et à la variante native. Aucun SDK, dépendance, plafond ou contrôle serveur modifié.

- Le premier tableau de bord garde toute sa journée, ses rendez-vous, briefs, alertes et besoins réels. Aucun chargement vente avant clic, historique ou lien DS007 explicite.
- Le contrat du module ne donne aucune clé : seulement les outils DOM, le transport déjà soumis à la session, le numéro de session et les gestes nécessaires. Aucun nouveau cache de réponse ou donnée privée.
- Un chargement refusé ou incomplet est dit et se reprend au prochain geste. Pendant le chargement ou les lectures, le dernier bien demandé gagne.
- Une sortie pendant le chargement, une lecture ou une réponse d’écriture ne réaffiche rien et efface l’état du module. Le même bien rouvert ne reçoit jamais une ancienne réponse.
- La correction conserve son formulaire et son texte pendant un envoi ; ni double envoi ni validation croisée. Les refus du serveur, la réponse perdue, les mentions, preuves et portes de validation restent ceux du circuit actuel.
- Le catalogue natif embarque le module disponible hors réseau. Le service worker Web ne garde que sa coquille existante. Les budgets continuent de mesurer les fichiers initiaux réellement servis ; les injections natives restent à compter et aucun total SDK n’est annoncé par le seul profil Node.

Tests Node et faux DOM rouges avant extraction, puis ciblés, TypeScript et garde-fous. Les vrais clics, liens DS007, caches et sorties dans Chromium sur Web et paquet natif compacté, puis la suite complète et la mesure SDK réelle restent obligatoires avant proposition. Suite complète et captures à joindre sur la base finale avant proposition. Aucun autre Chromium sans créneau coordonné, aucune publication ni modification du PLAN, JOURNAL ou HUMAIN.
