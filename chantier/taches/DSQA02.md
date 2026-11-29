# DSQA02 · Montant entier et identifiant de source dans AU100

Le test R125 d’AU100 cherchait le fragment `759` dans toute la note. Les identifiants de source sont tirés au hasard ; l’un peut contenir ce fragment sans représenter un montant. Une fixture avec l’identifiant d’agent inventé `00000759-1111-4222-8333-000000000001` reproduit le faux refus sur main.

- Périmètre : `packages/core/test/note-investissement.test.ts`, ce fichier de tâche et la seule section DSQA02 du plan. Aucune source produit, aucun calcul ni règle métier changé.
- La fixture injecte l’identifiant connu par l’option de génération déjà offerte par FicheClient ; les autres essais gardent leurs identifiants habituels.
- Le test garde le refus du texte proposé par le rédacteur et les libellés interdits. Il compare des sommes en euros complètes, montre que 1 759 euros n’est pas 759 euros et que l’identifiant conservé n’est pas une somme. Aucune ligne ni preuve de financement ne doit entrer dans la note.
- Preuve : le cas déterministe est rouge avec l’ancienne assertion, puis vert avec le contrôle du montant entier. Le fichier entier, le check, la suite complète et les garde-fous doivent passer sous Node 22 avec SQLite.
- Dépendance : proposition fondée sur DSQA01, fusion interdite avant celle-ci ; relecture indépendante et Codex du dernier commit, Vérifier vert avant chaque fusion.
