# NAT06 · Mesurer le démarrage natif réel

Le contrôle des cinq fichiers du catalogue ne compte pas le runtime et les en-têtes de plugins injectés par Capacitor. Il ne suffit donc pas à établir le poids natif total. Le plafond reste de 49 152 octets compressés. Le calcul utilise explicitement gzip niveau 9, identique au contrat audit.gzipSize existant.

Critères écrits avant le code :

- Rapports distincts pour le catalogue web embarqué, les réponses réellement servies dans la WebView et les scripts injectés par le SDK, plugins inclus.
- Sur Android, le secours inline est déjà dans la réponse HTML et ne se compte pas deux fois. Le chemin document-start de Capacitor 8.6.3 doit être observé séparément sur la vraie WebView via CDP, sans reconstruire JSInjector ; le socle absent du HTML s’ajoute au total. Sur iOS, tous les WKUserScript installés s’ajoutent aux réponses du catalogue.
- Toute ressource observée pendant le scénario doit être mesurée, sans liste cachant un nouveau script. Les données de l’écran ne sont pas capturées. Un fichier ou une injection absent ferme la mesure.
- Les rapports exportés contiennent seulement chemins de code, tailles, empreintes et noms de plugins publics. Aucun corps de script, donnée de client, accès ou secret n’est publié.
- Le rapport établit explicitement si le total tient le plafond. Une mesure supérieure reste supérieure, sans changement de plafond ni redéfinition favorable.
- Première preuve limitée au scénario Connexion sans accès. Le premier tableau de bord exigera son propre scénario inventé et la preuve de son fonctionnement avant toute affirmation de poids complet.
- Le SDK n’est pas modifié. Les éventuels crochets iOS de mesure sont limités à DEBUG sur simulateur, au seul argument explicite du test. Aucun accès inventé ne part vers la production.
- Essais Node du calcul avant code, puis preuve dans les vrais jobs Android et iOS lorsqu’ils ont tourné. Aucun succès OS local n’est annoncé sans SDK. La réduction du démarrage sera un lot distinct et devra garder les gestes, liens profonds et parcours sans réseau.

Une tâche, une branche, une proposition. Check, tests et garde-fous verts ; relecture indépendante et Codex sur le dernier commit ; Vérifier et travaux natifs verts avant fusion. PLAN, JOURNAL et HUMAIN restent coordonnés séparément.

Diagnostic SDK du 2 décembre : le collecteur iPhone termine à la phase url car Foundation normalise capacitor://localhost/app/ en chemin /app. Le vrai prédicat Swift doit accepter cette racine et garder les mêmes refus de schéma, hôte et préfixe. Un cas Foundation exécuté avant correction reproduit le refus, puis vérifie neuf cas dont la valeur absente. Le job iPhone impose ce contrôle avant ses XCUITests. Les trois assertions UI et leurs délais restent inchangés ; leur nouveau passage SDK demeure requis.

Diagnostic natif borné, critères écrits avant le code :

- À la phase collect seulement, reconnaître le domaine NSError exact WKErrorDomain et les deux codes WebKit javaScriptExceptionOccurred et javaScriptResultTypeIsUnsupported. Exporter respectivement javascript-exception et result-type-unsupported. Tout autre domaine, code ou phase conserve refused.
- Le diagnostic conserve exclusivement format, phase et cause. Aucune exception, URL, source, donnée, domaine ou code brut ne quitte la WebView. Le collecteur hôte refuse les deux nouvelles causes hors de collect, les champs supplémentaires et toute taille supérieure à la limite existante de 4 096 octets.
- Le collecteur JavaScript, ses gardes, ses délais, les limites de mesure et les seuils restent identiques. Ce lot distingue deux refus sans affirmer leur cause dans un job iPhone ni corriger la collecte. Une preuve WebKit macOS séparée peut vérifier le classifieur extrait, sans valoir succès iOS.
- Écrire et exécuter le rouge du validateur hôte avant la modification produit, puis les mêmes cas verts. Le nouveau passage SDK iPhone reste requis.
