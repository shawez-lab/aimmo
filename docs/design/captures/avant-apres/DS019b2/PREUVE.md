# DS019b2 · Préparer la photo sans exposer son original

Avant : parent B1 `87f5b1dadfe5346b7928ef8e92e5acd74d10d3eb`. Après : code produit du candidat B2 `8467375a771aab01a39d7c8e439dee0ba70b3078`, avec les unités « · » et la libération des anciennes copies. Les captures utilisent la véritable application `/app/`, ses fichiers servis par `handleRequest`, puis Biens, le bien et Studio. Aucun écran redessiné ni réponse d’API fabriquée.

Le même dessin entièrement inventé est chargé dans les deux versions, sans correction visuelle. Ses octets sont rangés ici pour rendre le jeu vérifiable : [dessin source inventé](dessin-source-invente.jpg), SHA-256 `e1b57eeaba533ca9d90978bc5e3a1ba2b48da77e8cc380bba757afac839c8745`. Il contient une orientation EXIF 6, le profil ICC produit par le canvas et des blocs APP1/APP13 portant des textes de métadonnées et des repères GPS inventés. Il ne représente aucun vrai bien et ne contient aucune donnée de client.

Avant, le Studio prépare encore l’original tel quel lorsqu’aucune correction n’est choisie. Le dépôt de l’original privé réussit, puis la photo brute est refusée avec 415 par B1. La capture montre ce refus, sans modifier le parent et sans publier l’original. Après, le Studio présente la copie JPEG sRGB sans métadonnées, son empreinte propre et l’explication du réencodage avant de la ranger.

| Vue | Avant | Après | Débordement avant → après | Actions pleines avant → après |
| --- | --- | --- | --- | --- |
| 390 px, clair, texte normal | [capture](avant-390-light-1.png) | [capture](apres-390-light-1.png) | 157 px → 0 | 3 → 1 |
| 390 px, sombre, texte normal | [capture](avant-390-dark-1.png) | [capture](apres-390-dark-1.png) | 157 px → 0 | 3 → 1 |
| 320 px, clair, texte à 200 % | [capture](avant-320-light-2.png) | [capture](apres-320-light-2.png) | 729 px → 0 | 3 → 1 |
| 320 px, sombre, texte à 200 % | [capture](avant-320-dark-2.png) | [capture](apres-320-dark-2.png) | 729 px → 0 | 3 → 1 |

Les [mesures brutes](mesures.json) donnent viewport, largeur réelle, hauteur, taille du texte et boutons d’action. Le débordement avant vient notamment de l’empreinte sur une ligne ; la classe d’empreinte existante assure son retour à la ligne après. Navigation sélectionnée et lien d’évitement replié ne sont pas des actions pleines du formulaire.

Chromium 159.0.8154.6, 390 par 844 et 320 par 844 pixels. Captures de pages complètes après retour réel en haut, sans retouche ni barre système ajoutée. La barre de navigation de l’application reste fixée au bas du viewport, comme dans le navigateur ; ces images ne sont pas des captures natives de store. Clair et sombre sont imposés par le navigateur, texte normal à 16 px et agrandi à 32 px. Une seule instance à la fois, fermée après le passage. La première prise, qui plaçait l’en-tête sticky au défilement laissé par le clic, a été remplacée par une recapture avec retour en haut.

Le ciblé réel a aussi terminé le dépôt après la prise : original privé identique, copie de 400 par 600 pixels orientés sans redimensionnement caché, couleurs contrôlées sur quatre zones avec une tolérance JPEG de 12 unités par canal, certificat, vignette et publication. Le plein format sert les octets correspondant à l’empreinte certifiée. Original privé, résultat altéré et bien retiré sont refusés. Le second clic pendant le dépôt retardé n’ajoute aucun geste. Toute origine extérieure est bloquée et aucune n’a été appelée.

Le test livré `packages/api/test/studio-preparation.test.ts` passe désormais par la vraie coquille et les vrais en-têtes, sans hôte de composant. L’après est reproductible avec `AIMMO_DS019B2_CAPTURE=docs/design/captures/avant-apres/DS019b2 npm test -- packages/api/test/studio-preparation.test.ts --maxWorkers=1`. L’avant a été pris dans le même passage à partir des modules du parent 87f5, dans une copie de ce test qui charge le parent et s’arrête sur le refus 415 ; son runner ponctuel n’est pas livré. Les deux cas de ce passage étaient verts, sans suite complète. Les empreintes des images, des mesures, du dessin et du test sont dans [empreintes.json](empreintes.json).

Portée du texte de certificat : travail provisoire, sans transmission à un tiers. Aucune vraie photo n’a été importée, aucune donnée réelle publiée et aucun message envoyé. Le trio complet final et les relectures du dernier commit restent exigés avant proposition et fusion.
