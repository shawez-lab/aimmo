# DS073b2 · Pages du bien et de l’agent en anglais

Les images comparent le vrai rendu français du parent `282a02d1b9815015362f570f06ab56b3239e8431` et les fonctions de rendu du candidat `a094258b992004fa33a6eac4e7031b73877d1e27`. Les pages anglaises sont nouvelles : leur référence avant changement est la page française du parent. Les anciens HTML et captures ne sont pas réutilisés.

Le jeu est entièrement inventé : Camille Exemple, Villebrune, un logement de 62 m² et 240 000 €. Le dessin lumineux a été réalisé au canvas dans le test de cette tâche. Il est lié à la seule référence fictive de cette scène. Aucune photo réelle, adresse ou identité de client. Les autres scènes montrent un prix et une surface volontairement grands, le bien sous offre et l’absence de texte anglais relu.

## Comparer les rendus

| Vue | Avant en français | Après en anglais |
| --- | --- | --- |
| Bien, clair | [Page entière](avant-bien-fr-light-390.jpg) | [Page entière](apres-bien-en-light-390.jpg) |
| Bien, sombre | [Page entière](avant-bien-fr-dark-390.jpg) | [Page entière](apres-bien-en-dark-390.jpg) |
| Agent, clair | [Page entière](avant-agent-fr-light-390.jpg) | [Page entière](apres-agent-en-light-390.jpg) |
| Agent, sombre | [Page entière](avant-agent-fr-dark-390.jpg) | [Page entière](apres-agent-en-dark-390.jpg) |
| Bien, 320 pixels et texte à 200 % | [Avant sombre](avant-bien-fr-dark-320-200.jpg) | [Après sombre](apres-bien-en-dark-320-200.jpg) |
| Agent, 320 pixels et texte à 200 % | [Avant sombre](avant-agent-fr-dark-320-200.jpg) | [Après sombre](apres-agent-en-dark-320-200.jpg) |

![Bien anglais clair](apres-bien-en-light-390.jpg)

Dans les captures de page entière, la vraie barre de demande de visite garde sa position collée au bas de la fenêtre et apparaît au milieu de l’image longue. Les vues défilées montrent le texte anglais et les mentions au même endroit, avec cette barre réelle toujours présente. Aucun habillage de téléphone ni barre native ajoutés.

| Cas | Capture |
| --- | --- |
| Texte relu et mentions françaises, clair | [Vue défilée](apres-bien-en-light-details.jpg) |
| Texte relu et mentions françaises, sombre | [Vue défilée](apres-bien-en-dark-details.jpg) |
| Prix et surface grands | [320 pixels, texte à 200 %](apres-bien-en-grand-dark-320-200.jpg) |
| Mentions du grand montant | [Vue défilée](apres-bien-en-grand-light-details.jpg) |
| Bien sous offre | [Vue claire](apres-bien-en-sous-offre-light-390.jpg) |
| Sans anglais relu | [Vue claire](apres-bien-en-francais-light-390.jpg) et [vue sombre à 200 %](apres-bien-en-francais-dark-320-200.jpg) |
| Page française conservée | [Vue sombre à 200 %](apres-bien-fr-dark-320-200.jpg) |

## Mesures et limites

Quarante captures directes de Chromium, sans retouche. Les sept rendus après changement sont mesurés dans les deux thèmes à 320, 390 et 1 280 pixels, puis à 320 pixels avec le texte à 200 %. Les deux rendus avant sont mesurés de la même façon. Quatre lectures supplémentaires accompagnent les vues défilées : 76 mesures au total.

La taille de police du corps est confirmée à 16 ou 32 pixels avant chaque mesure. Le débordement retient le maximum de `documentElement.scrollWidth` et `body.scrollWidth`. La largeur de fenêtre et la largeur de la capture figurent ensemble dans [mesures.json](mesures.json) et [controle.json](controle.json).

| Scène à 320 pixels et texte à 200 % | Largeur avant | Largeur après | Résultat |
| --- | --- | --- | --- |
| Bien | 496 pixels | 320 pixels | Le dépassement de 176 pixels des étiquettes énergie et climat est fermé |
| Agent | 335 pixels | 320 pixels | Le dépassement de 15 pixels de l’en-tête est fermé |

Aucun débordement après changement dans les 60 lectures. Les classes C et A, leur ordre et leurs couleurs sont conservés. Le plus grand rendu reste à 5 099 octets gzip, sous le budget de page de 14 336 octets. Les tailles exactes figurent dans `controle.json`.

Axe 4.14.1 a exécuté 36 audits avec les règles WCAG 2 A et AA, WCAG 2.1 AA et les bonnes pratiques. Résultat : **zéro violation WCAG et 24 avertissements mineurs de bonne pratique**. Le seul motif est `image-redundant-alt` : le texte alternatif de la photo répète sa légende « Séjour lumineux ». Il est déjà présent avant, dans les quatre audits de la fiche française, et se retrouve dans les vingt audits des variantes après. Ce constat est conservé dans [axe.json](axe.json) et n’est pas masqué par une modification du jeu ou du produit.

Les images concernent les fonctions `renderListingPage` et `renderAgentPage`, compilées depuis les sources indiquées. La réponse média est simulée sur la seule référence du dessin inventé. Ce parcours de rendu n’est pas présenté comme une capture d’une base de production ni comme une nouvelle validation juridique. Les vraies routes `handleRequest`, les droits, la qualification, les versions publiées, les retraits, le prix du JSON-LD et les mentions inchangées sont éprouvés séparément par les tests SQLite de `pages-publiques-anglais.test.ts` et les autres ciblés.

Les 159 essais Node ciblés dans douze fichiers, TypeScript et les garde-fous passent avant ce gel. La suite complète doit encore passer sur le commit final avant proposition. Aucun envoi ni appel extérieur : les demandes du navigateur sont bornées à `site.example.test`.

## Provenance

[Fixtures inventées](fixtures.json), [sources et empreintes des rendus](sources.json), [contrôle de capture](controle.json), [empreintes des fichiers de preuve](empreintes.json). Les 17 vues examinées visuellement sont nommées dans `controle.json`.

Les captures ont été produites avec Chromium 159.0.8154.6. Les empreintes de chaque source compilée, de chaque HTML et des scripts privés d’export, de capture et de mesure sont conservées. Le dessin est fourni pour vérifier sa provenance, sans réutilisation d’une photographie réelle. La dépendance PhotoP1 est rangée dans un commit local séparé et ne fait pas partie du delta DS073b2.
