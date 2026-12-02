# SEC01 · Fermer la remise d'un accès dans un résumé public

Tâche indépendante sur l'arbre exact de main `fdc2eaacfc10926493f7a657724f989e7fd0b615`. L'identifiant SEC01 est réservé dans le PLAN de cette base. Le dépôt est public : un résumé Actions n'est pas un coffre.

Périmètre : cette tâche, `creer-acces.yml`, l'outil `creer-acces.ts`, ses tests `acces.test.ts` et `docs/API.md`. Aucun changement d'authentification, de rôle, d'origine ou de mode essai. Aucun PLAN, JOURNAL, compte, secret, accès ou envoi réel modifié.

- La remise `resume` exige une métadonnée REST actuelle, `private === true`, liée au dépôt exact. Public, inconnu, réponse mal formée, contradictoire ou erreur ferment avant toute génération de jeton, fichier SQL ou invitation. L'ancien événement du lancement ne suffit pas.
- Le workflow refuse avant les migrations D1 ; l'outil refuse lui-même avant création et vérifie aussi la destination. Le mail reste le défaut et son circuit actuel ne dépend pas de la visibilité.
- La visibilité est relue immédiatement avant la remise. Si cette relecture observe une visibilité publique ou inconnue, aucun lien n'est écrit ; l'invitation non divulguée expire. La relecture REST et l'écriture ne sont pas atomiques : un changement après la relecture peut précéder la publication, et la visibilité peut aussi changer ensuite. Un résumé ne constitue pas un coffre.
- Les refus utilisent un texte fixe, sans métadonnée, erreur réseau, lien, jeton ou adresse. Les cas privés conservent les assertions d'usage unique et de 24 heures ; aucun lien en sortie, au mail ou en clair dans SQL.

Tests Node et VM du vrai préflight rouges avant code, puis ciblés, check et garde-fous sous Node22 et SQLite obligatoire. Relecture indépendante avant proposition. Aucune CUA/UI pendant la prise en main manuelle. Suite complète sur cette base exacte avant proposition ; relecture Codex du dernier commit et Vérifier vert exigés avant fusion. Aucun accès réel créé par cette tâche.
