# ACC01 · Remise d'une invitation par artefact chiffré

Lot local indépendant au-dessus de SEC01 `6e80380e`, arbre `cccd9fef`. ACC01 et ACC02 sont libres dans le PLAN de cette base. Sept propres : les deux tâches ACC01/ACC02, le workflow `creer-acces.yml`, son outil, `acces-chiffre.ts`, `acces-chiffre.test.ts` et `docs/API.md`. Aucun PLAN, JOURNAL, Worker, droit, mode essai, dépendance ou clé réelle modifié.

ACC01 livre l'émetteur et son format public, vérifiés par un roundtrip natif en test. ACC02 reste le lot distinct du récepteur, de la provenance et du canal privé vers l'iPhone. Aucun déchiffreur utilisable, raccord de coffre ni bootstrap iPhone n'est annoncé livré par ACC01. Ne pas lancer d'invitation réelle avant ACC02 et la vérification de cette remise privée.

- Nouveau mode `chiffre`, sans modifier le mail ni les gardes SEC01 de `resume`. La clé publique est lue dans l'événement ; aucune entrée publique n'est interpolée dans une commande shell.
- Avant jeton ou SQL : destination, origine exacte, SPKI DER/base64 canonique borné, RSA 3072 à 8192 bits, exposant 65537 et réexport byte-identique. Clé privée, autre conteneur, algorithme, taille ou valeur douteuse refusés. Le préflight CI précède aussi les migrations ; l'outil refait la validation. Le futur export local validé avant dispatch est une exigence ACC02 : un secret envoyé par erreur dans un input public serait déjà sorti du coffre.
- RSA-OAEP SHA256 explicite, label applicatif versionné et métadonnées canoniques, lien seul de 192 octets au plus. TTL de 24 heures partagé avec SQL ; horloge non recevable fermée avant jeton. Chiffrement avant SQL ; écriture d'un seul JSON public borné à 4 096 octets après succès D1. Pas d'URL, jeton, clé privée ou identité dans cet artefact.
- Upload d'un chemin exact après succès seulement, rétention d’un jour, aucun fichier caché ni écrasement. Erreur de chiffrement, D1 ou remise : texte fixe, aucun autre canal ni reprise automatique ; une invitation non divulguée déjà rangée expire seule.
- Tests inventés, clés privées uniquement en mémoire au runtime et jamais affichées ou écrites en fixture. Rouge avant code, roundtrip NodeCrypto, mauvaises clés et formats, origine, horloge, erreurs, métadonnées modifiées, sorties et fichiers contrôlés. Les 66 tests antérieurs restent conservés.

Validation : ciblés Node22, SQLite obligatoire, check et garde-fous. Relecture indépendante puis gel ; root décide de la full et de la publication. Aucune UI/CUA, clé réelle, action production ou exécution de workflow dans ce lot.
