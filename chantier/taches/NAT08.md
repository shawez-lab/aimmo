# NAT08 · Archive appareil iPhone sans signature

Source initiale sur main c240a494, réconciliée après le coffre NAT02e a1cace8 et les mesures du gel natif 9538b102. Petit lot de construction uniquement, sans ouverture de compte ni signature ou distribution. Les preuves de session, de mesure et du coffre sont conservées ; la démo NAT05b1 reste séparée. Le dixième fichier propre, Info.DebugSimulator.plist, est redérivé pour reprendre le français et arm64 sans les deux chargements automatiques de storyboard.

- Ajouter une commande npm et un script sans arguments libres qui préparent les ressources et la coquille, synchronisent iOS, puis archivent App avec le SDK iphoneos et arm64. Répertoire distinct du simulateur ; aucune ancienne archive ne peut servir de preuve après une panne.
- Refuser clairement outils ou SDK absents, Xcode trop ancien, arguments inconnus et erreurs de préparation ou de construction. Aucune acceptation de licence, aucun compte, certificat, clé, profil ni paiement.
- Vérifier après le vrai xcodebuild les métadonnées de l’archive et du bundle, leur identifiant cohérent avec la configuration embarquée, leurs versions, la langue française, le binaire arm64 iOS appareil et les ressources natives et web réellement présentes. Refuser une signature ou un profil embarqué.
- Aligner la langue déclarée et la capacité 64 bits du projet sur ce qu’il livre. Aucun ajout de permission ni de capacité de service.
- Ajouter un job macOS distinct du simulateur qui doit vraiment construire et vérifier cette archive avant fusion. Artefact de compilation non signé, non installable et non distribuable.
- Documenter la reprise H80 : équipe et capacités réelles dans Xcode, nouvelle archive signée puis validation et export depuis Organizer après compte. Aucun téléversement ni export signé automatisé dans ce lot.

Tests Node d’abord rouges avec vrais processus CLI dans des dossiers isolés et doubles explicites des outils Apple. Aucun SDK local, navigateur ni full. Check et garde-fous avant gel ; le job macOS est la preuve obligatoire de compilation appareil, pas ces doubles. Aucun PLAN, JOURNAL ni HUMAIN.
