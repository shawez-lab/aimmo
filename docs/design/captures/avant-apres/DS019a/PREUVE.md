# DS019a · La photo du même bien, sans exposer le privé

Captures du 29 novembre 2026, sur un téléphone de 320 × 640 pixels. Les deux rendus utilisent le même jeu inventé de cinq biens et le même dessin au canvas. Aucune photo réelle, aucun client et aucune adresse personnelle.

L'avant est rendu avec le catalogue de l'application au commit `a0d6bfb74acaeb5a3adac1b6f2d2205c674c283a`, qui porte déjà le nouveau logo. L'après porte seulement le lot DS019a. Le SVG de marque est identique, avec son empreinte dans `mesures.json`.

| Vue | Avant | Après |
| --- | --- | --- |
| Liste, clair | [avant](avant-liste-clair.jpg) | [après](apres-liste-clair.jpg) |
| Liste, sombre | [avant](avant-liste-sombre.jpg) | [après](apres-liste-sombre.jpg) |
| Fiche du premier bien | [avant](avant-bien-clair.jpg) | [après](apres-bien-clair.jpg) |

Les captures sont en pleine page ; la barre d'onglets reste à la position de la fenêtre de 640 pixels. La pièce dessinée sert uniquement à vérifier le chargement et la place d'une image. Elle n'est pas présentée comme une vraie photo de bien.

Le script déjà attaché à l'essai navigateur s'active par `AIMMO_DS019_CAPTURE` : il capture la liste claire, la même liste sombre et la fiche du premier bien. Avant chaque capture, les images attendent leur décodage. Pour refaire l'après avec Playwright et Chromium disponibles :

```sh
AIMMO_DS019_CAPTURE=/tmp/ds019-apres.jpg npm test -- packages/api/test/mes-biens-app.test.ts -t 'sur le plus petit téléphone'
```

L'avant rejoue ce même scénario et ces mêmes réponses de test avec `AGENT_APP_FILES` exporté depuis le commit indiqué ci-dessus. Aucun serveur de production ni stockage réel ne sert à ces captures.

## Contrôles complémentaires

- `controle.json` : deux écrans, clair et sombre, à 320 et 390 pixels, texte normal puis agrandi à 200 %. Aucun débordement sur ces seize mesures. Axe-core WCAG 2.2 AA ne signale aucune violation sur les quatre états à texte normal, après la fin de l'animation d'entrée.
- `mesures.json` : empreintes des captures et des catalogues, SVG de marque commun, poids mesurés par Node 22 avec gzip au niveau 9. La coquille passe de 39 866 à 41 015 octets, sous le plafond inchangé de 49 152.
- Les tests couvrent le bon bien et les refus, la limite réelle du corps même si l'en-tête ment, l'empreinte erronée, les métadonnées du JPEG, le mandat expiré avant toute lecture de stockage, l'absence de CORS sur les pages et refus, les lectures de liste en lot et le nettoyage de session.
- Le préfixe des vignettes est reconnu dans le stockage MEDIA. Un effacement déjà autorisé retire le dérivé facultatif avant sa source, avec reprise après panne et au rejeu d'une restauration. Une source encore citée garde son dérivé ; une ancienne photo sans vignette reste effaçable. Aucun mode d'effacement n'est activé par ce lot.

R130 reste inchangée. Le dérivé est produit sur l'appareil et ses octets sont rangés tels quels ; ni l'original ni la photo publiée ne sont réécrits sur le serveur.

Les photos réelles repérées restent hors du dépôt. Leur import attend un rattachement vérifié au bon bien et une liaison de stockage lisible. Ce lot livre le mécanisme et ses preuves, sans annoncer un import de production qui n'a pas eu lieu.
