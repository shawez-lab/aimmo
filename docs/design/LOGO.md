# La signature AIMMO · DS016

Le passage : un A ouvert dont le seuil part vers la droite, puis les cinq lettres dessinées sur la même grille. Le signe a été créé de zéro pour AIMMO, sans référence à une marque existante. Ses ouvertures et ses pleins restent francs dans une petite icône. Le dessin monochrome accompagne les photos sans leur disputer la couleur.

La source unique est `LOGO_SVG` dans `packages/core/src/design/systeme.ts`. Les lettres sont des tracés, sans police, image, script ni requête extérieure. Le monogramme est partagé avec `ICON_SVG`, distribué par `/app/icon.svg` et le manifeste. Le nom accessible est AIMMO, avec un titre SVG de secours. `currentColor` reprend l'encre du thème ; sur papier, la base claire s'applique.

La marque est présente dans l'application de l'agent, l'espace partenaire, les pages du site, le cadre de l'espace vendeur et les nouveaux documents. Les références des biens, noms et qualités qui accompagnaient la marque sont conservés. Les documents enregistrés, figés ou signés ne sont pas modifiés.

## Preuves du 29 novembre 2026

Les captures de `captures/avant-apres/DS016/` montrent les rendus avant et après sur données inventées : 1 application, 2 accueil public, 3 page d'un bien, 4 fiche imprimable. `logo-clair-sombre.png` montre les deux thèmes et le monogramme à 16, 24 et 48 px. Elles ont été rendues dans Chromium depuis les écrans réels de `packages/api/test/ecrans.ts` ; les images de bien sont les références inventées des essais, jamais les photos de production.

La coquille est mesurée comme la somme des poids gzip de son HTML, CSS et JavaScript : 39 623 octets avant, 39 932 après, pour un plafond de 49 152. Axe-core WCAG 2.2 AA a également été exécuté dans Chromium sur les 27 surfaces de référence, en clair et sombre : aucune violation sur les 54 rendus, résultat dans `captures/avant-apres/DS016/axe.json`. Les contrôles de toutes les pages restent ceux de `design.test.ts`. `logo.test.ts` vérifie la présence du dessin sur toutes les surfaces, le monogramme commun, l'absence de ressource extérieure, sa taille et son nom accessible, puis le rendu à 16 px et dans un en-tête de 320 px avec texte doublé, en clair et sombre. Si Chromium manque, la dernière mesure se dit sautée.

Contrôles ponctuels supplémentaires : marque contenue à 320 et 390 px, texte à 100 et 200 %. Deux débordements existaient déjà avant ce changement avec texte à 200 % : les rangées de l'accueil public et les étiquettes énergétiques. La fiche imprimable conserve sa largeur papier. Ils ne sont pas corrigés dans DS016 et devront être traités dans leur propre proposition.
