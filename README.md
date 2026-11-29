# BD Studio

Générez des bandes dessinées plus facilement comme jamais.

BD Studio est une application web pour créer des bandes dessinées à partir de ses propres images : dessins sur papier photographiés, illustrations, photos, personnages. Elle fonctionne dans le navigateur, sur ordinateur, tablette et téléphone, et reste utilisable sans connexion.

## Ce que l'on peut faire

**Importer et retravailler ses images**
- Import par bouton, glisser-déposer ou copier-coller (JPG, PNG, WebP…).
- Déplacer, redimensionner, pivoter, retourner, rogner une image dans une case.
- **Nettoyer un dessin papier** : à partir d'une photo prise au téléphone, enlève le papier, les ombres et le grain, et garde des traits nets sur fond transparent.
- **Supprimer le fond** uni autour d'un personnage (recadrage automatique), ou zone par zone avec la **gomme magique**.
- **Effets BD** non destructifs : luminosité, contraste, saturation, encrage noir et blanc, aplats de couleur, trame de points, contours.

**Décalquer**
- **Décalquer ce dessin** : le modèle devient transparent et verrouillé, un calque d'encrage est créé au-dessus, la plume est prête.
- **Contours automatiques** : détecte les traits d'une image et les place sur un nouveau calque, à nettoyer puis encrer.
- **Table lumineuse** : affiche la page précédente en transparence pour garder la continuité.

**Dessiner et colorier**
- Pinceaux crayon, plume (sensible à la pression du stylet ou à la vitesse du geste), feutre, pinceau doux.
- Lissage du trait réglable, mode « stylet uniquement » (le doigt déplace la page), détecté automatiquement.
- Gomme, pot de peinture qui glisse la couleur sous les traits, pipette, palette avec plusieurs tons de peau.
- Calques : visibilité, verrou, opacité, modes de fusion, ordre, fusion, duplication.

**Monter les planches**
- 13 gabarits de cases (classique, gaufrier, grande case, strip, défilement Webtoon…).
- Cases déplaçables et redimensionnables, avec alignement magnétique, découpe en deux, bordures réglables.
- Bulles : parole, pensée, cri, murmure, récitatif, avec queue orientable et taille ajustée au texte.
- Onomatopées avec contour, rotation et espacement des lettres.
- Polices de lettrage incluses (Comic Relief, Anton, Archivo Black) et import de ses propres polices.

**Réutiliser ses personnages**
- Bibliothèque commune à toutes les BD : personnages (avec leurs poses et expressions), décors, objets.
- Ajout direct depuis un calque (« Ajouter à la bibliothèque »).

**Lire et publier**
- Lecteur page par page, **case par case** (lecture guidée qui zoome sur chaque case), ou en défilement vertical pour le format Webtoon. Sens de lecture manga possible.
- Export **PDF** (format réel de la page), **PNG** (page ou toutes les pages en ZIP), **Webtoon** (tranches de 800 × 1280 px).
- Sauvegarde de projet `.bdstudio` pour garder une copie ou continuer sur un autre appareil.

## Formats de page

Album A4, Comic US, Manga, A4 paysage, Carré (réseaux sociaux), Vertical 9:16 (stories, WhatsApp), Webtoon et Strip, en qualité standard (150 dpi) ou impression (300 dpi).

## Technique

- HTML, CSS et JavaScript modernes (modules ES), **sans dépendance ni étape de compilation**.
- Rendu sur `<canvas>`, traitements d'image faits dans le navigateur (aucune image n'est envoyée à un serveur).
- Enregistrement automatique dans IndexedDB, service worker pour l'utilisation hors ligne, installable comme application (PWA).
- PDF et ZIP générés localement.

### Lancer en local

N'importe quel serveur statique suffit :

```bash
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

### Déployer

Le dossier se déploie tel quel sur un hébergeur statique (Vercel, Netlify, GitHub Pages…). Sur Vercel : importer le dépôt, aucun réglage de build n'est nécessaire.

### Structure

```
index.html            page unique
css/app.css           styles
js/main.js            démarrage et navigation
js/home.js            accueil, création de projet
js/editor.js          éditeur : vue, outils, calques, cases, historique
js/panels.js          panneaux de réglages, calques, pages, export, aide
js/library.js         bibliothèque de personnages et polices importées
js/reader.js          lecteur (page, case par case, défilement)
js/render.js          rendu des planches, bulles et textes
js/imaging.js         traitements d'image (nettoyage, fond, contours, trame, remplissage)
js/model.js           formats, gabarits, calques
js/store.js, db.js    sauvegarde locale et fichiers projet
js/exporter.js        exports PDF, PNG, ZIP, Webtoon
js/pdf.js, zip.js     générateurs PDF et ZIP minimaux
sw.js                 fonctionnement hors ligne
fonts/                polices sous licence SIL Open Font License
```

## Limites connues

- Les projets sont stockés dans le navigateur de l'appareil : vider les données du site les efface. Exporter régulièrement une sauvegarde `.bdstudio`.
- Toutes les pages d'un projet sont gardées en mémoire pendant l'édition : sur un téléphone ancien, préférer des BD de moins de 20 pages par projet, en qualité standard.
- Pas encore de comptes en ligne ni de partage public d'une BD (prochaine étape possible : comptes, stockage en ligne, publication d'une page de lecture).

## Licences

Polices : Comic Relief, Anton et Archivo Black, sous SIL Open Font License (voir `fonts/`).
