# DS073b1 · relire le texte anglais du bien

Les scènes comparent le vrai catalogue AGENT_APP_FILES du parent photo `e424c61ad8fc596da72dbc8bb57e11628b9fde20` avec celui du candidat anglais `a235d5971a5402be10d727da90466f583955640c`. Les deux catalogues ont été exportés de nouveau depuis leurs sources gelées. Aucun ancien fichier coquilles.json n’a servi à ces prises.

Le même jeu entièrement inventé est employé : Camille, Villebrune, REF-1, un appartement de trois pièces, le français validé et sa traduction de 62 m², un prix fictif de 240 000 euros. Le bien n’a aucune photo publiée. Les réponses API sont des fixtures de lecture interceptées dans Chromium ; ces images prouvent le rendu du vrai client et ne remplacent pas les tests des routes et du métier. Aucun appel vers une origine extérieure, aucun envoi ou texte réel de client. Le service worker est neutralisé pour servir exactement le catalogue exporté.

Les captures sont celles de la page web, sans cadre de téléphone ni barre système ajoutés. Elles n’ont pas été retouchées. La barre inférieure est la vraie navigation web. Une image pleine page peut la montrer au milieu du document, à la position où elle reste fixée dans la fenêtre de 844 pixels ; les vues défilées complètent ces images pour lire les champs sans cet effet de prise pleine page.

## Menu à 390 pixels

| Thème | Avant | Après |
| --- | --- | --- |
| Clair | ![Menu avant en clair](avant-menu-light-390.png) | ![Menu après en clair](apres-menu-light-390.png) |
| Sombre | ![Menu avant en sombre](avant-menu-dark-390.png) | ![Menu après en sombre](apres-menu-dark-390.png) |

La rangée Texte anglais s’ajoute au menu. À cette taille, toutes les rangées restent visibles dans la même fenêtre. Les cibles et le style du menu existant sont conservés.

## Menu à 320 pixels et texte à 200 pour cent

| Thème | Avant | Après |
| --- | --- | --- |
| Clair | ![Menu avant avec texte agrandi](avant-menu-light-320-200.png) | ![Menu après avec texte agrandi](apres-menu-light-320-200.png) |
| Sombre | ![Menu sombre avant avec texte agrandi](avant-menu-dark-320-200.png) | ![Menu sombre après avec texte agrandi](apres-menu-dark-320-200.png) |

Le débordement horizontal du document est de 86 pixels avant et après. La scène est le menu de l’appartement inventé, avec le texte du corps mesuré à 32 pixels. Le titre `#un-bien-titre` est mesuré à 68 pixels, avec un clientWidth de 288 et un scrollWidth de 390 ; le mot Appartement reste sans coupure avec overflow-wrap normal. Il explique le document à 406 pixels de large dans une fenêtre de 320. Ce défaut antérieur n’est ni masqué ni corrigé par le lot de traduction.

La barre fixe `#onglets` a également 486 pixels de contenu pour 320 pixels visibles. Les boutons `#outils-ouvrir` et `#chiffres-ouvrir` dépassent à droite ; ce constat reste présent sur le parent et le candidat, y compris sur l’éditeur. Le lien d’évitement `#vers-contenu`, volontairement caché hors focus, n’est pas la cause de ce débordement. Le défilement interne du champ titre anglais est celui d’un champ de saisie, sans élargissement du document. Le diagnostic détaillé est conservé dans [diagnostic-reflow.json](diagnostic-reflow.json). La correction commune du menu et de la barre doit rester une tâche distincte.

## Éditeur et geste de relecture

| Scène après changement | Clair | Sombre |
| --- | --- | --- |
| Document entier à 390 pixels | ![Éditeur clair](apres-relecture-light-390.png) | ![Éditeur sombre](apres-relecture-dark-390.png) |
| Document entier à 320 pixels et texte à 200 pour cent | ![Éditeur clair agrandi](apres-relecture-light-320-200.png) | ![Éditeur sombre agrandi](apres-relecture-dark-320-200.png) |
| Champs et validation, vraie vue défilée à 390 pixels | ![Champs anglais et validation en clair](apres-choix-light-390.png) | ![Champs anglais et validation en sombre](apres-choix-dark-390.png) |

L’éditeur laisse lire le français, les mentions françaises et le prix publié. La saisie anglaise et sa validation restent deux gestes distincts. Les captures n’effectuent aucun de ces gestes d’écriture. Son document ne déborde pas à 320, 390 ou 1280 pixels, ni à 320 pixels avec le texte à 200 pour cent, dans les deux thèmes. La limite de la barre commune décrite plus haut reste visible.

## Mesures et provenance

La version de Chromium est inscrite dans [controle.json](controle.json), celle de Node dans [sources.json](sources.json) et celle d’Axe dans son résultat. Les 24 mesures de largeur, hauteur et taille du texte sont dans [mesures.json](mesures.json). Axe a exécuté douze audits sur les menus et l’éditeur, à 390 pixels et à 320 pixels avec texte agrandi, dans les deux thèmes : aucune violation automatisée. Les résultats et les contrôles incomplets sont dans [axe.json](axe.json). Cela ne constitue pas une certification d’accessibilité et ne fait pas disparaître le défaut de reflow connu.

Les fixtures inventées sont dans [fixtures.json](fixtures.json). [sources.json](sources.json) garde les commits, les empreintes des sources réellement compilées et celles des 98 fichiers rendus avant et 99 après. [empreintes.json](empreintes.json) garde les empreintes des preuves. Les scènes ont été ouvertes et inspectées visuellement. Les scripts de prise et d’export sont des outils locaux de preuve, leurs empreintes figurent au contrôle. Aucune capture Chromium n’est annoncée comme une capture native ou de store.

Avant proposition, ce lot doit encore passer la suite complète finale, conserver check et garde-fous verts et être relu sur son dernier commit. Il ne publie aucun texte anglais et ne ferme pas DS073b2.
