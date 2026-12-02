# Preuve de la refonte du design d'AIMMO (DS00, étape 6)

Les chiffres « maintenant » sont dans `docs/design/captures/mesures-29-novembre.txt` (une ligne par état). Mesures du 29 novembre 2026, sur `main` au commit `b44202bd`. La commande `node scripts/captures.mjs <dossier>` rejoue les captures des 118 vues à 390 et 1 440 px, avec leur hauteur, leurs boutons pleins et leur débordement horizontal. Les contrôles complémentaires des 27 états de l'application — cibles tactiles, focus, reflow à 320 px, texte à 200 % et axe-core WCAG 2.2 AA en clair et en sombre — ont été recueillis ponctuellement. Leur runner n'est pas déposé dans le dépôt : les résultats sont conservés, mais cette commande ne les reproduit pas. Données inventées, base en mémoire, aucun appel au dehors.

## 1. Ce que les mesures disent

| Écran de l'agent | Hauteur à l'audit | Hauteur maintenant | Boutons pleins avant | Maintenant |
| --- | --- | --- | --- | --- |
| Journée (portefeuille vide) | 5,4 écrans | 1,2 | n. d. | 0 |
| Journée (portefeuille chargé) | 288 écrans | 2,7 | n. d. | 5 |
| Fiche d'un client | 5,2 | 1,6 | 9 | 1 |
| Mandat | 2,2 | 1,3 | 4 | 0 |
| Gagner des mandats | 3,1 | 1,4 | 8 | 1 |
| Vente (mise en vente) | 3,6 | 2,9 | 5 | 0 |
| Fiche du bien (42 champs) | 7,5 | 4,6 | n. d. | 1 |
| Réseau (direction) | 12 | 1,4 | n. d. | 0 |
| Conformité | 6,3 | 1,8 | 7 | 1 |

- axe-core : aucune violation sur les 27 états, clair et sombre.
- 320 px : aucun débordement. 200 % de texte : aucun débordement (la barre d'onglets en débordait, corrigé par #851).
- Poids : la coquille tient dans son budget (49 152 octets compressés), le script du mandat dans le sien (14 336).
- Sur les 118 vues photographiées, 3 débordent à 390 px : le bon de visite, la fiche imprimable et les lettres de quartier. Ce sont des documents faits pour le papier ; ils ne sont pas corrigés ici et restent à regarder.
- Reste mal servi : la liste des clients et celle des biens font 3,9 écrans (recherche et pagination au-delà de 20 lignes à reprendre), la fiche du bien 4,6.

## 2. Les 89 points de l'audit, un par un

Le verdict est lu dans le « Suivi » de chaque point du PLAN, pas dans son statut seul (plusieurs points « à faire » y portent du travail fusionné). « Corrigé » : la correction est fusionnée ; sans numéro ni capture, l'essai est `packages/api/test/design.test.ts` (ou celui du point). « Corrigé en partie » : ce qui est fait est prouvé, le reste est écrit dans la colonne de droite. « Reporté » : rien de livré, la raison est dite.

Mises à jour ciblées des 29 et 30 novembre et du 2 décembre après les fusions #863, #860, #862, #867, #868, #869, #875 et #878 à #886 : les preuves ciblées liées ci-dessous utilisent uniquement des jeux inventés. Les fusions #878 à #880 adaptent les contrôles de capture, de focus et de reprise ; elles ne constituent pas une nouvelle campagne de captures. Ces preuves complètent les mesures historiques du début du document ; aucun nouveau passage global des 118 vues ni aucune observation de production ne sont déduits de cette mise à jour.

| Point | Titre | Verdict | Preuve | Reste ou raison |
| --- | --- | --- | --- | --- |
| DS000 | Choisir la direction de design | corrigé | essai `design.test.ts` | — |
| DS001 | L'accueil est une pile de 23 cartes égales | corrigé | PR #816 ; capture DS001-journee.jpg | — |
| DS002 | L'accueil n'a pas de limite | corrigé | PR #816 | — |
| DS003 | Aucune liste ni recherche de clients | corrigé en partie, reste reporté | PR #824, [#883](https://github.com/shawez-lab/aimmo/pull/883) et [#886](https://github.com/shawez-lab/aimmo/pull/886) ; capture historique DS003-clients.jpg ; tests [serveur](../../packages/core/test/recherche-clients.test.ts), [route](../../packages/api/test/clients-recherche-routes.test.ts), [écran](../../packages/api/test/clients-app.test.ts) et [navigation réelle](../../packages/api/test/clients-app-browser.test.ts) | Recherche privée et bornée par téléphone, bien, type de projet et étape livrée côté serveur ; recherche par téléphone complet livrée dans l’écran Clients. Restent les filtres visuels par bien, projet et étape. |
| DS004 | Aucune liste de biens | corrigé en partie, reste reporté | PR #827 et #857 ; captures DS004-biens.jpg et avant-après DS019a | La vignette contrôlée est livrée sur chaque ligne par #857. Restent : adresse et prix sourcés, biens vendus et pagination au-delà de 200 biens. |
| DS005 | Aucune navigation permanente | corrigé | PR #812, #851 ; capture DS005-onglets.jpg | — |
| DS006 | « Se déconnecter » occupe la meilleure place | corrigé | PR #812 | — |
| DS007 | Aucun écran n'a d'adresse | corrigé en partie, reste reporté | PR #847 ; capture DS007-adresse-par-ecran.jpg | Restent la direction et la conformité. |
| DS008 | « Le réseau » empile 35 blocs | corrigé | PR #829 ; capture DS008-reseau.jpg | — |
| DS009 | « Conformité » empile 13 blocs | corrigé | PR #830 ; capture DS009-conformite.jpg | — |
| DS010 | La fiche d'un client fait cinq écrans, sans synthèse | corrigé en partie, reste reporté | PR #826 ; capture DS010-fiche.jpg | Restent : le rôle et le bien lié dits en tête (la lecture de la fiche ne les donne pas). |
| DS011 | Les outils secondaires pèsent autant que le cœur du métier | corrigé | PR #812 ; capture DS011-outils.jpg | — |
| DS012 | Des cartes vides, réduites à un bouton | reporté | — | un bloc vide tient déjà sur une ligne (DS060) ; la carte réduite à un bouton reste sur quelques écrans de l'agent, à reprendre avec les composants (DS042) |
| DS013 | Un bien n'a pas d'écran à lui | corrigé en partie, reste reporté | PR #822 ; capture DS013-un-bien.jpg | Restent : le fil d'avancement et les étapes en onglets (voir la Suite de DS013 dans `docs/design/AUDIT. |
| DS014 | « Gagner des mandats » déplie sept outils l'un sous l'autre | corrigé en partie, reste reporté | PR #823 ; capture DS014-gagner.jpg | Reste : ouvrir chaque outil sur son propre écran, avec son « Retour » (voir la Suite de DS014 dans `docs/design/AUDIT. |
| DS015 | La marque n'a pas de voix typographique tenue | corrigé | essai `design.test.ts` | — |
| DS016 | Pas de logotype | corrigé | PR #856 ; docs/design/LOGO.md ; captures avant-après DS016 | Dessin original autorisé par Shawez le 29 novembre : SVG partagé de 561 octets, application, site et nouveaux documents. Coquille 39 932 sur 49 152 octets compressés ; 54 contrôles Axe sans violation. Les documents signés restent figés. |
| DS017 | En sombre, le bordeaux devient rose | corrigé | essai `design.test.ts` | — |
| DS018 | La frise rayée se lit comme un ruban de chantier | corrigé | essai `design.test.ts` | — |
| DS019 | Aucune image dans toute l'application | corrigé en partie, reste reporté | PR #857, #867 et #868 ; captures avant-après DS019a | Vignettes contrôlées sur liste et détail, fermeture des métadonnées publiques et préparation JPEG sRGB sur appareil livrées. Droits relus à chaque image, originaux privés conservés. Restent le rattachement privé des vraies photos haut de gamme et MEDIA H25/H45. Aucune photo réelle dans le dépôt ou les essais. |
| DS020 | Le losange est partout, donc nulle part | corrigé | essai `design.test.ts` | — |
| DS021 | Rien ne dit le haut de gamme | corrigé en partie, reste reporté | PR #856, #863, #869, #875, [#881](https://github.com/shawez-lab/aimmo/pull/881) et [#882](https://github.com/shawez-lab/aimmo/pull/882) ; DS015 et preuves DS073 ci-dessous ; captures historiques DS016 et DS073 | Logotype original, voix typographique, palette, accueil, liste, fiches de biens et pages d’agents en anglais livrés ; choix EUR/GBP/USD et conversions indicatives datées livrés sur ces quatre pages publiques. Restent les vraies photos haut de gamme rattachées avec leurs droits (H25), le renseignement effectif des traductions relues et les autres pages à traduire. |
| DS022 | Trop de boutons pleins : aucune action ne domine | corrigé en partie, reste reporté | PR #826, #828, #835 ; capture DS022-attirer.jpg | Restent : le détail des offres, deux mandats préparés en même temps (chacun garde son contrôle plein), les formulaires des blocs ouverts au geste (coffre, réclamations, dates connues), et l'écran de visite (l'alerte de sécurité et deux moments gardent leur bouton plein). |
| DS023 | Le bien s'appelle « B-E6B8BB51 » | corrigé en partie, reste reporté | PR #837 ; capture DS023-titres-des-outils.jpg | Restent la rue, et « l'étape est l'onglet ». |
| DS024 | Toutes les cartes ont le même poids | reporté | — | retouche de hiérarchie visuelle des cartes ; l'effet visé (un seul bouton plein) est déjà mesuré, le poids des cartes attend une seconde passe visuelle |
| DS025 | Les états s'écrivent en phrases | reporté | — | états en phrases : changer ces mots change le texte client, chaque mot veut son essai ; à prendre écran par écran |
| DS026 | Les chiffres qui comptent sont en petit gris | reporté | — | chiffres en grand : retouche de style des chiffres, sans effet sur le comportement ; seconde passe visuelle |
| DS027 | Trop de texte secondaire en gris | reporté | — | gris secondaire : contraste déjà vérifié par axe-core (0 violation) ; le reste est du réglage de teinte, seconde passe |
| DS028 | Une graisse de 650 qui n'existe pas partout | corrigé | essai `design.test.ts` | — |
| DS029 | Une seule échelle pour le téléphone et l'ordinateur | reporté | — | échelle téléphone/ordinateur : touche tous les écrans à la fois, trop large pour une petite proposition ; avec DS033 |
| DS030 | L'action et le danger sont deux rouges voisins | corrigé | essai `design.test.ts` | — |
| DS031 | Le moutarde a quatre sens | reporté | — | le moutarde a quatre sens : demande de choisir un sens par usage, décision de marque ; avec DS021 |
| DS032 | Pas de teinte pour « information » ni « attention » | reporté | — | teintes d'information et d'attention : décision de palette liée à DS031 |
| DS033 | Sur ordinateur, une colonne de 608 px | reporté | — | mise en page large (liste à gauche, détail à droite) : refonte de la coquille pour ordinateur ; l'agent travaille d'abord sur téléphone, à planifier à part |
| DS034 | Les boutons en ligne se décalent en passant à la ligne | reporté | — | retouche de présentation des boutons en ligne ; aucun effet mesurable sur les parcours, seconde passe |
| DS035 | Un bouton collé à la phrase | reporté | — | retouche de présentation (espace entre phrase et bouton) ; seconde passe |
| DS036 | Un seul rythme vertical | reporté | — | rythme vertical unique : touche tous les écrans, avec DS029 |
| DS037 | « Retour » a trois formes | corrigé en partie, reste reporté | PR #822 | Restent : le poser dans l'en-tête, et nommer l'écran d'où l'on vient. |
| DS038 | Les formulaires sont toujours ouverts | corrigé en partie, reste reporté | PR #836 ; capture DS038-volets.jpg | Restent : les formulaires encore ouverts de « Louer », des commerces et de la preuve à Dijon, et la feuille elle-même. |
| DS039 | La fiche du bien : 42 champs d'un seul tenant | corrigé en partie, reste reporté | PR #844 ; capture DS039-fiche-du-bien.jpg | Reste l'enregistrement partie par partie. |
| DS040 | La preuve de chaque phrase est toujours dépliée | corrigé | PR #838 ; capture DS040-annonce-d-un-trait.jpg | — |
| DS041 | Une liste ne se touche que par son bouton | corrigé en partie, reste reporté | PR #822 | Restent : les contacts chauds et les rendez-vous, dont la ligne porte encore un bouton. |
| DS042 | Pas de composant de niveau produit | reporté | — | composants de niveau produit : chantier de fond qui ne se prouve pas écran par écran ; les volets, rangées et fils faits en tiennent lieu |
| DS043 | Le même composant pour naviguer et pour filtrer | reporté | — | séparer navigation et filtre : à faire avec les composants (DS042) |
| DS044 | Des listes déroulantes pour deux ou trois choix | reporté | — | listes déroulantes pour deux ou trois choix : remplacement par des boutons à choix, à reprendre avec DS042 |
| DS045 | Aucune icône | reporté | — | icônes : dépend du choix d'un jeu et du poids (budget de la coquille 49 152 octets, 39 100 utilisés) |
| DS046 | Le chargement est un mot | reporté | — | chargement : squelette à la place du mot ; à reprendre avec DS042 |
| DS047 | Rien ne relie une liste à son détail | reporté | — | lien d'une liste à son détail : couvert pour les biens (DS013, DS041), reste pour les autres listes |
| DS048 | Un geste réussi ne se voit qu'en petit texte | reporté | — | geste réussi visible : confirmation plus visible qu'un petit texte ; à reprendre avec DS042 |
| DS049 | La signature du mandat n'a pas de fil | corrigé en partie, reste reporté | PR #834 ; capture DS049-fil-du-mandat.jpg | Restent le dossier de vente et l'offre. |
| DS050 | La fiche n'ouvre pas sur le geste du jour | corrigé en partie, reste reporté | PR #826 | Restent : écrire un message ou un mail depuis la fiche (un lien `sms:` ou `mailto:` passerait à côté du contrôle central des envois : c'est au cahier de le dire). |
| DS051 | Dix requêtes pour ouvrir l'accueil | reporté | — | requêtes à l'ouverture : travail côté serveur, sans symptôme sur l'écran (1,2 écran, aucune violation) ; à mesurer sur une vraie base |
| DS052 | La mention de l'assistant dit « de Alex » et « réponse immédiate » hors de propos | corrigé | essai `design.test.ts` | — |
| DS053 | Une référence interne dans un mot de remerciement | reporté | PR #841 | reporté : ôter la référence rendait identiques deux demandes d'avis au même client (règles R05, R64) ; Codex l'a vu, proposition #841 retirée |
| DS054 | Des libellés de bouton qui ne disent rien seuls | corrigé | PR #824 | — |
| DS055 | Une écriture de tableur | corrigé | PR #816 | — |
| DS056 | Des dates au format des machines dans un document remis au vendeur | corrigé | capture DS056-dossier-de-presentation.jpg | — |
| DS057 | L'identifiant d'un agent dans un libellé | corrigé | capture DS057-grille-des-commissions.jpg | — |
| DS058 | L'erreur s'écrit loin du champ | corrigé en partie, reste reporté | PR #849 ; capture DS058-refus-sous-le-champ.jpg | Restent les autres formulaires. |
| DS059 | Le bouton d'envoi est au bout du formulaire | corrigé en partie, reste reporté | PR #849, #850 ; capture DS059-envoi-a-portee.jpg | reste décrit au PLAN |
| DS060 | Un état vide prend la place d'un état plein | corrigé en partie, reste reporté | PR #832 ; capture DS060-blocs-vides.jpg | Restent : les blocs vides qui ne sont pas des listes, et « un seul message quand tout est vide ». |
| DS061 | Une panne ressemble à une information | corrigé en partie, reste reporté | PR #821 ; capture DS061-panne.jpg | Restent les écrans des modules (Studio, partenaires, finances…), qui écrivent encore leur phrase eux-mêmes. |
| DS062 | L'écran de connexion est nu | corrigé | PR #821 | — |
| DS063 | Le titre de la page ne change jamais | corrigé en partie, reste reporté | PR #821 | Reste le niveau des titres : le seul `h1` est la marque, chaque écran garde un `h2` ; les changer touche tous les modules à la fois. |
| DS064 | Le focus se perd à chaque changement d'écran | corrigé | essai `design.test.ts` | — |
| DS065 | Une cible de 40 px dans l'en-tête | corrigé | PR #812 | — |
| DS066 | Pas de lien d'évitement ni de repère de navigation | corrigé | PR #812 | — |
| DS067 | Les documents imprimés n'ont ni repère principal ni titre de niveau 1 | corrigé | essai `design.test.ts` | — |
| DS068 | Les budgets de poids sont pleins | corrigé en partie, reste reporté | PR #831, #839 | Restent : les scripts de page près de leur plafond (mandat 13 873 pour 14 336), et les composants communs à sortir. |
| DS069 | Chaque agent télécharge l'écran de la direction | corrigé | PR #811 | — |
| DS070 | Les gestes sont hors de portée du pouce | corrigé en partie, reste reporté | PR #850 (DS059), [#884](https://github.com/shawez-lab/aimmo/pull/884) et [#885](https://github.com/shawez-lab/aimmo/pull/885) ; tests [colonne et onglets](../../packages/api/test/colonne-onglets-app.test.ts) et [message dans le flux](../../packages/api/test/note-flux-app.test.ts) | Envoi de la fiche du bien livré ; colonne dégagée des onglets latéraux et message d’information maintenu dans le flux livrés, avec contrôles de géométrie, clic, retour et accessibilité sur jeux inventés. Les autres gestes et écrans restent à reprendre. |
| DS071 | L'accueil du site est une liste de liens | corrigé | PR #814, #833 ; capture DS071-accueil-du-site.jpg | — |
| DS072 | La page d'un bien ne vend pas le bien | corrigé | PR #813 ; capture DS072-page-du-bien.jpg | — |
| DS073 | Aucune page en anglais | corrigé en partie | [PR #863](https://github.com/shawez-lab/aimmo/pull/863), [PR #869](https://github.com/shawez-lab/aimmo/pull/869), [PR #875](https://github.com/shawez-lab/aimmo/pull/875), [PR #881](https://github.com/shawez-lab/aimmo/pull/881) et [PR #882](https://github.com/shawez-lab/aimmo/pull/882) ; [DS073a](captures/avant-apres/DS073a/PREUVE.md), [DS073b1](captures/avant-apres/DS073b1/PREUVE.md), [DS073b2](captures/avant-apres/DS073b2/PREUVE.md) ; tests [source de devises](../../packages/core/test/devises.test.ts), [pages et calculs](../../packages/core/test/devises-pages.test.ts) et [pages publiques](../../packages/api/test/devises-publiques.test.ts) | Accueil, liste, fiches publiques de biens et pages d’agents en anglais, éditeur et relecture explicite livrés, avec mêmes portes de publication. Les sources françaises non traduites sont signalées. Choix EUR/GBP/USD livré sur ces quatre pages dans les deux langues ; prix EUR publié toujours visible comme référence, conversions GBP/USD indicatives avec source datée fraîche, absence ou ancienneté explicites. Restent le renseignement effectif des traductions relues et les autres pages à traduire. Aucun site entièrement traduit en production n’est déduit de ces jeux inventés. |
| DS074 | « Rejoindre AIMMO » demande d'agir par un lien souligné | corrigé | PR #817 ; capture DS074-candidature.jpg | — |
| DS075 | Les listes d'agents et de communes n'ont ni recherche ni index | corrigé | PR #818 ; capture DS075-listes.jpg | — |
| DS076 | Le jargon de la preuve passe avant le contenu | corrigé | essai `design.test.ts` | — |
| DS077 | Des liens trop petits pour le doigt | corrigé | essai `design.test.ts` | — |
| DS078 | L'espace du vendeur montre des valeurs internes | corrigé | capture DS078-espace-du-vendeur.jpg | — |
| DS079 | La source de chaque chiffre coupe la phrase | corrigé | PR #815 ; capture DS079-espace-du-vendeur.jpg | — |
| DS080 | Le vendeur voit « REF-V1 · Dijon », pas sa maison | corrigé en partie | PR #815 ; [PR #860](https://github.com/shawez-lab/aimmo/pull/860) ; [captures et contrôles DS082a](captures/avant-apres/DS082a/PREUVE.md) | Photo et adresse privées du bien livrées au vendeur, sous ses droits, sur jeu inventé. Restent les photos réelles autorisées de Shawez et la liaison MEDIA sous H25/H45 ; aucune image réelle dans le dépôt ou les essais. |
| DS081 | Le seul bouton plein est « Me déconnecter » | corrigé | PR #815 | — |
| DS082 | Ni avancement, ni prochaine étape, ni agent | corrigé en partie | PR #815 ; [PR #860](https://github.com/shawez-lab/aimmo/pull/860), [PR #862](https://github.com/shawez-lab/aimmo/pull/862) ; [présentation DS082a](captures/avant-apres/DS082a/PREUVE.md), [choix DS082b](captures/avant-apres/DS082b/PREUVE.md) | Vendeur : faits constatés, prochaine étape rangée, agent immobilier et choix personnel daté d’une offre livrés sur jeux inventés. Restent les autres espaces DS082, dont l’acquéreur, et les médias réels H25/H45. Sans envoi, signature ni statut collectif modifié ; textes juridiques provisoires. |
| DS083 | La fiche imprimable rejette la description sur une page presque vide | corrigé | PR #820 ; capture DS083-fiche-imprimable.jpg | — |
| DS084 | L'avis de valeur ne porte pas la marque | corrigé | PR #819 ; capture DS084-avis-de-valeur.jpg | — |
| DS085 | Les mails sont du texte brut, sans signature | reporté | — | mails en HTML : aucun canal de mail branché, un message n'a qu'un corps en texte (regardé le 2026-11-27) |
| DS086 | Les captures de référence datent d'un mois et couvrent cinq écrans | corrigé | PR #825 | — |
| DS087 | Le contrôle ne compte pas les boutons pleins ni la hauteur des écrans | corrigé | essai `design.test.ts` | — |

Les captures avant et après sont dans `docs/design/captures/avant-apres/`.

## 3. Six surfaces face aux concurrents

Les sites des concurrents n'ont pas pu être ouverts dans un navigateur depuis le poste de travail : la comparaison est faite sur ce qu'ils publient (pages, avis, comparatifs), sources en fin de document. Aucune capture de concurrent. Les indications sur les concurrents restent celles de ce relevé initial ; les deux lignes AIMMO du vendeur et du site sont actualisées avec les livraisons vérifiées des 29 novembre et 2 décembre.

| Surface | AIMMO maintenant | Concurrent | Ce qu'on sait de lui | Verdict |
| --- | --- | --- | --- | --- |
| Journée de l'agent | 1,2 écran : ce qui presse, les rendez-vous, les biens en cours ; trois onglets | Hektor | Les comparatifs jugent son interface vieillissante ; il propose le rapprochement et un assistant vocal | Mieux lisible d'après les comparatifs ; moins de fonctions |
| Fiche d'un client | une phrase, le geste du jour (« Appeler »), quatre parties dont une seule ouverte | Hektor | Rapprochement des clients et des biens | Plus lisible ; le rapprochement n'y est pas |
| Mandat | fil Préparer, Contrôler, Signer, Inscrit ; état du mandat de vente et de location | Modelo | Aucune source conservée : pas de comparaison | Non jugé |
| Fiche du bien | six parties repliées avec leur compte, une seule action d'enregistrement collée en haut | Hektor | Aucun détail publié sur sa fiche bien | Pas de comparaison possible ; la fiche d'AIMMO se remplit au pouce |
| Espace du vendeur | Sur jeux inventés : bien, adresse et photo privés, agent immobilier, faits de vente, prochaine étape et choix personnel d’une offre | Sextant | Six onglets (résumé, vendeur, documents, visites, offres, contacts), le vendeur accepte ou refuse une offre lui-même | Présentation et choix personnel livrés par #860/#862. Photos réelles et MEDIA sous H25/H45, autres espaces DS082 et validation juridique restent distincts. |
| Site public (accueil et bien) | Accueil, liste, fiches de biens et pages d’agents disponibles en français et en anglais ; sources françaises non traduites identifiées | Barnes, iad | Barnes sert six langues et un prestige visuel fort ; iad ouvre sur son estimation | Pages anglaises et relecture livrées par #863, #869 et #875. Restent les traductions effectivement relues, les devises et les photos réelles DS019. Aucun nouveau classement des concurrents. |

Le relevé initial décrivait un retard de l’espace vendeur et l’absence de pages anglaises. Les fusions #860, #862, #863, #869 et #875 apportent les fonctions ciblées et leurs preuves sur jeux inventés. Le travail restant est conservé dans DS019, DS073 et DS082 ; ces captures ne fondent aucun nouveau classement global des concurrents.

## 4. Vérification par un second agent

Un agent sans contexte a relu ce document le 29 novembre. Verdict : fiable avec réserves. Écarts trouvés et corrigés ici : le verdict d'un point se lit dans le Suivi du PLAN (le statut seul est en retard) ; 5,4 écrans à l'audit pour la journée vide (et non 5,7) ; DS070 passé en « en partie » ; DS087b retiré (absent de l'audit) ; la ligne Modelo n'avait pas de source, elle est retirée ; les chiffres « maintenant » sont déposés dans `mesures-29-novembre.txt`. Restent assumés : les sites des concurrents n'ont pas été ouverts, la comparaison est lue en texte ; la fiche du bien n'a aucun point de comparaison publié.

## Sources

- Hektor : [comparatif Hackceleration](https://www.hackceleration.com/fr/labs/meilleur/crm-immobilier), [fiche La Fabrique du Net](https://www.lafabriquedunet.fr/logiciel/hektor).
- Sextant, espace vendeur : [MySweetImmo, février 2020](https://www.mysweetimmo.com/2020/02/18/).
- iad : [page d'estimation](https://www.iadfrance.fr/en/estimate/housevilla), [avis clients](https://www.iadfrance.fr/en/avis).
- Barnes : [questions fréquentes](https://www.barnes-international.com/en/about-barnes/frequently-asked-questions.html).
