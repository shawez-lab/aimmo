# NAT04 · Les icônes et le lancement, depuis le logo DS016

Demande de Shawez du 29 novembre 2026. Dépend de DS016 et de l'enveloppe NAT01.

- Un seul dessin source : le monogramme de `LOGO_SVG` dans le système de design, sans police ni copie de marque.
- Génération reproductible des tailles iPhone, de la grande icône App Store, de l'icône Google Play, des densités Android et des couches adaptatives et monochromes.
- Les icônes iPhone sont opaques et carrées, sans masque anticipé. Les couches Android restent dans la zone sûre officielle de 66 dp sur 108 dp.
- Les lancements iPhone et Android suivent le clair et le sombre, avec la même géométrie et les couleurs du système.
- Les ressources de gabarit sont retirées. Un manifeste garde l'empreinte du dessin et des fichiers générés, sans date ni donnée personnelle.
- Tests avant le code : dimensions, absence de transparence interdite, composition depuis le même monogramme, stabilité des octets, manifestes des plateformes et suppression des anciens gabarits.
- Un script régénère les ressources avant chaque construction native. Aucun compte, paiement ni signature ; aucun secret ni donnée réelle.

La compilation des projets utilise les vérifications natives de NAT01. La génération des images ne prouve pas seule le bon affichage dans une WebView ou sur un téléphone.

Le lot comprend aussi le visuel de présentation Google Play de 1 024 par 500 pixels, opaque et tiré uniquement du logotype partagé. Aucun texte commercial, photographie ou nom de client ; aucun écran natif simulé. Dimensions et absence de transparence sont vérifiées, après un test d’abord rouge sur la ressource absente.


## Relecture Codex de la proposition 864

P1 4732373932 : les PNG iPhone générés n’avaient pas chacun d’assertion de taille et d’opacité. L’essai lit maintenant les onze entrées du catalogue Xcode, convertit points et échelle en pixels et vérifie pour chaque fichier le format PNG, les deux dimensions et l’absence de canal alpha, y compris clair, sombre et teinté. Aucun générateur ni visuel modifié. Les constructions système restent exigées avant fusion.
