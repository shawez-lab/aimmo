# Le dessin AIMMO sur les téléphones

Les ressources de NAT04 viennent du monogramme de `LOGO_SVG` dans le système de design. Aucun nom, adresse, photo ni accès n'entre dans cette fabrication.

```sh
npm run assets --workspace @aimmo/mobile
```

La commande régénère les ressources iPhone et Android ainsi que les deux icônes des stores. Elle s'exécute aussi avant chaque construction native. `packages/mobile/assets/generated/manifest.json` conserve les empreintes du dessin et des fichiers produits. Les fichiers sont sans date et une seconde fabrication sur le même environnement produit les mêmes octets.

| Usage | Sortie |
| --- | --- |
| iPhone | Tailles de 40 à 180 px et source universelle de 1 024 px, opaque et sans masque anticipé |
| Apparences iPhone | Géométrie identique, variantes sombre et teintée ; les effets de verre et autres apparences restent ceux du système |
| Android | Icônes de 48, 72, 96, 144 et 192 px, couches vectorielles de 108 dp, fond et monochrome |
| Zone sûre Android | Le dessin tient dans les 66 dp centraux et mesure au moins 48 dp |
| App Store | PNG de 1 024 × 1 024 px sans canal alpha |
| Google Play | PNG de 512 × 512 px, quatre canaux, fond entièrement opaque |
| Lancement iPhone | Dessin centré de 128 points, ressources 1×, 2× et 3×, image et fond clair ou sombre |
| Lancement Android | Fond et dessin vectoriels adaptés au thème, avec les attributs de lancement Android 12 et une composition pour les versions précédentes |

Les seuls fichiers supprimés sont les ressources de gabarit connues de NAT01. Une ressource ajoutée en dehors de cette liste est préservée. Le catalogue iPhone et les ressources Android désignent les nouveaux fichiers ; les anciens dessins ne restent pas dans une variante prioritaire.

Sharp est le seul outil ajouté pour convertir le SVG en PNG. Il n'entre pas dans l'application embarquée. Ce moteur est également utilisé par l'outil officiel `@capacitor/assets`. La géométrie Android reste vectorielle.

Les contrôles vérifient les dimensions et les canaux des vrais fichiers, les pixels de la zone sûre, les variantes, la stabilité et le retrait du gabarit. La compilation native reste nécessaire pour vérifier les catalogues Xcode et les ressources Android ; un PNG correctement produit ne prouve pas une compilation ou un lancement sur appareil.

Sources consultées le 29 novembre 2026 : [Capacitor, icônes et lancement](https://capacitorjs.com/docs/guides/splash-screens-and-icons), [Apple, formats et apparences des icônes](https://developer.apple.com/design/human-interface-guidelines/app-icons), [Android, icônes adaptatives](https://developer.android.com/develop/ui/compose/system/icon_design_adaptive), [Android, lancement compatible](https://developer.android.com/develop/ui/views/launch/splash-screen/migrate), [Google Play, icône de la fiche](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en).
