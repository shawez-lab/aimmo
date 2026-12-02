# ACC02 · Récepteur local et remise privée de l’invitation

Base locale autorisée : ACC01 `e784964aed3b9ad559b11565089e8fb04e28a3d0`, dans une copie neuve sans hardlinks ni objets empruntés. Une branche `codex/ACC02`. Aucun gel ou publisher existant n’est modifié.

Shawez a déjà autorisé la création des clés et accès. Une initialisation réelle future est une étape distincte déjà autorisée, à effectuer après preuve de la remise et restitution du contrôle manuel dans un contexte privé. Aucune nouvelle confirmation par conversation n’est ajoutée. Tant que ces conditions ne sont pas établies, aucune vraie clé, lecture de coffre ou présentation d’un vrai QR n’est exécutée.

## Huit chemins propres

- `chantier/taches/ACC02.md`
- `docs/API.md`
- `packages/api/outils/ouvrir-acces-chiffre.ts`
- `packages/api/outils/extraire-acces-chiffre.py`
- `packages/api/outils/acces-prive.swift`
- `packages/api/test/acces-reception.test.ts`
- `packages/api/test/acces-prive.test.ts`
- `.github/workflows/acces-local.yml`

ACC01, mail et SEC01 restent inchangés. Aucun Worker, schéma SQL, authentification, mode essai, dépendance npm ou contrôle global Vérifier n’est modifié.

## Contrat et critères d’acceptation

- Une intention publique est épinglée avant le dispatch : dépôt/identifiant, workflow et code approuvé, commit main, acteur, SPKI/empreinte et origine. Root lui rattache ensuite les identifiants réels de run, tentative et artefact dans un reçu complété et figé. Aucun identifiant n’est inventé avant sa création ; pas de sélection du « dernier run ».
- Avant tout coffre, vérifier par `gh api` REST en lecture le dépôt et head-repository, workflow et blob au commit approuvé, `workflow_dispatch`, main, acteur, run et tentative exacte terminée avec succès. Vérifier artefact, nom run/tentative, association, expiration, taille et digest SHA-256 ; télécharger l’archive bornée puis relire les identités avant la phase privée. Toute contradiction ferme, sans reprise automatique.
- ZIP limité à 64 KiB, lu entièrement en mémoire par `zipfile` de Python standard : un membre racine exact `invitation-chiffree.json`, 4 096 octets au plus, pas de doublon, répertoire, lien/type spécial, traversée ou entrée supplémentaire. CRC et erreurs vérifiés, pas d’extraction sur disque ni de parseur ZIP maison.
- JSON UTF-8 strict et canonique, sept champs seuls, sans doublons/normalisation ; empreinte de la clé publique épinglée, longueur exacte du ciphertext, dates UTC espacées de 24 h et heure courante dans la fenêtre. Origin et URL littérales ACC01. Node22 conserve padding OAEP, SHA-256 et label contextuel ACC01 inchangés.
- La phase réseau est finie avant le coffre. Le privé passe seulement par des descripteurs anonymes supplémentaires hérités, messages typés, bornés et soumis à délais : ni stdin/stdout/stderr, arguments, environnement, fichier, presse-papiers, journal ou capture. Aucune commande réseau après la lecture de clé. Erreurs fixes sans valeur, stack, corps API ou sortie brute.
- Host Swift : item de trousseau local dédié, non synchronisé, présence utilisateur ; PKCS8 exportable seulement en mémoire pour Node. Initialisation distincte : refuser si l’item existe, ne jamais remplacer, mettre à jour ou supprimer un item. Une course d’ajout ferme aussi. Les tests emploient uniquement des doubles et n’appellent jamais un vrai coffre.
- Geste manuel explicite et contexte privé déclaré avant toute UI/coffre réels. QR CoreImage en mémoire, UI simple « Scannez avec votre iPhone », aucun lien textuel ou payload d’accessibilité. Fermeture au plus après 60 s, à l’expiration, perte d’activité, verrouillage/veille, annulation ou perte du contrôleur. Anciennes réponses et sessions invalidées ne redessinent rien. Aucun affichage, ouverture, POST, consommation ou dispatch automatique.
- Aucun secret dans les sorties ou fichiers. L’image QR est elle-même le secret ; aucune promesse « incapturable » ou d’effacement absolu de copies système. Le Worker conserve le TTL et l’usage unique ; fermer le QR n’affirme pas que l’invitation est consommée.
- Une petite preuve macOS compile/exécute les vrais CoreImage et Vision, décode un QR inventé en mémoire sans fenêtre, et éprouve le vrai FD. Elle ne publie que des booléens ; aucune clé/URL/image n’est imprimée. Le workflow n’utilise aucun secret et ne modifie pas Vérifier.

## Tests et validation

Écrire d’abord les rouges Node et natifs sur cette base. Clés synthétiques éphémères en mémoire, APIs/transport/coffre doubles. Couvrir provenance/tentative/digest/ZIP/schéma/temps/empreinte, erreurs fermées, mauvais label/clé/lien, captures de toutes les sorties, initialisation existante/course/refus, FD incomplet/hors borne/invalide/délai, fermeture/réponse tardive et preuve CoreImage/Vision sans fenêtre.

Puis ciblés Node en un worker, check et garde-fous, compilation Swift et preuves natives pures. Pas de full, publication, workflow réel, compte, coffre, accès ou UI réels dans cette tâche locale. Un aller-retour crypto ou une preuve QR synthétique n’affirme ni connexion de l’iPhone ni bootstrap réel ; ces gestes opérationnels déjà autorisés attendent le retour du contrôle et leur créneau privé.
