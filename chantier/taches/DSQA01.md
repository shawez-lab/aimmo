# DSQA01 · Contrôle fidèle de l’impression Chromium

Le contrôle de `supports-chromium.test.ts` confond un glyphe peint au-delà de sa ligne avec un contenu coupé. Sur le poste macOS, les rectangles restent dans la feuille, mais les fontes serif donnent un `scrollHeight` supérieur à la hauteur de ligne. Le constat est reproduit sur les sources de main, avant le logo.

- Périmètre : le contrôle de test et ses fixtures inventées, ce fichier de tâche et sa ligne dans le plan. Aucun style ni rendu produit, aucune dépendance.
- Un débordement local est refusé sur un axe si son mode calculé est `hidden`, `clip`, `scroll` ou `auto` et si le contenu dépasse la taille de cet axe.
- Un débordement visible dont le rectangle reste dans la feuille n’est plus refusé à cause de la seule hauteur de ligne.
- Le débordement horizontal ou vertical de la feuille elle-même est refusé, même si la boîte de la ligne reste dedans. Les contrôles des rectangles hors feuille et du chevauchement avec les coordonnées de l’agent restent actifs. Les sept supports existants gardent leurs tailles et leurs nombres de pages ; la photo minimale et la position de l’agent restent vérifiées.
- Régression : fixture visible avec débordement mesuré de la ligne ; les quatre modes de masquage verticaux ; masquage horizontal ; texte visible débordant de la feuille sur chaque axe malgré une boîte intérieure ; élément dépassant la feuille ; élément sous la carte de l’agent. Le nouveau cas échoue sur l’ancien contrôle avant sa correction.
- Vérification : Chromium réellement exécuté sous Node 22, puis `npm run check`, `npm test` et `npm run garde-fous`, relecture indépendante et relecture Codex du dernier commit. Pas de fusion sans Vérifier vert.
- Limite du contrôle : il vérifie les rectangles des éléments, le débordement local masqué et le chevauchement de l’agent. Il ne mesure pas le contour peint de chaque glyphe ; ce n’est pas un validateur exhaustif de mise en page.
