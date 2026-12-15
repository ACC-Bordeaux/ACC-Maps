# Brief — écrans de chargement ACC Parcours

Ajoute deux états de chargement à l'appli, en suivant les maquettes de ce dossier et la charte ACC (bleu profond `#04073C`, bleu clair `#70B1DB`, voile `#EBF4FA`, police Arimo 400/700).

Maquettes : `mockups/screenshots/*.png` (×2), `mockups/html/*.html` (à ouvrir dans un navigateur pour voir l'animation), `mockups/sources/*.dc.html` (sources du canvas).

## 1. Chargement plein écran — `chargement-plein-ecran`

À afficher au lancement de l'appli et pendant la vérification de la session Slack, avant le premier écran.

- Fond bleu profond, logo ACC blanc centré (`assets/acc-logo-blanc.png`, hauteur 112 px, `width: auto`, jamais déformé), repère « PARCOURS » en bleu clair (capitales, interlettrage 3 px).
- Dessous, le **loader « boucle de parcours »** en 200 × 125 px : tracé fixe blanc à 14 % d'opacité, trait bleu clair qui en fait le tour.
- En bas : « Chargement des parcours » (Bold 15 px) et « Afterwork Cycling Club · Bordeaux » (12 px, capitales, blanc 60 %).
- Le logo apparaît en fondu (0,6 s).

## 2. Chargement dans un écran — `chargement-dans-un-ecran`

Remplace le texte « Chargement… » actuel dans les écrans (exemple : Paramétrage Slack).

- L'en-tête, le titre, les éléments déjà connus (pastille « Connecté à … ») et la barre d'onglets restent affichés ; seul le contenu en attente est remplacé.
- Bloc centré dans l'espace libre : loader 144 × 90 px (tracé bleu clair à 45 %, trait bleu profond), libellé en Bold 16 px, phrase d'aide facultative en 13 px.
- Le bloc n'apparaît qu'après ~250 ms (fondu) pour éviter un clignotement sur les chargements rapides.

## Composant à créer

Un composant réutilisable, par exemple `<Loader variant="sombre|clair" label="Chargement de la planification" hint?="…" />`, utilisé par les deux écrans. Libellés selon l'écran : « Chargement de la planification », « Chargement des parcours », « Chargement du paramétrage »…

Loader : un SVG `viewBox="0 0 320 200"` avec deux fois le même tracé ; le second a `pathLength="100"`, `stroke-dasharray="18 82"` et l'animation ci-dessous.

```html
<svg viewBox="0 0 320 200" width="144" height="90" aria-hidden="true">
  <path
    d="M52 33L73 44L81 49L91 60L96 82L102 96L126 99L134 111L143 127L159 136L174 152L182 171L187 180L204 188L223 180L241 180L259 186L266 170L264 155L271 134L274 127L258 110L247 100L236 83L240 56L232 34L230 17L207 21L185 24L168 22L150 14L132 14L117 15L99 16L81 18L64 19L48 25L46 26Z"
    fill="none"
    stroke="#70B1DB"
    stroke-opacity="0.45"
    stroke-width="7"
    stroke-linejoin="round"
  />
  <path
    class="acc-ride"
    d="M52 33L73 44L81 49L91 60L96 82L102 96L126 99L134 111L143 127L159 136L174 152L182 171L187 180L204 188L223 180L241 180L259 186L266 170L264 155L271 134L274 127L258 110L247 100L236 83L240 56L232 34L230 17L207 21L185 24L168 22L150 14L132 14L117 15L99 16L81 18L64 19L48 25L46 26Z"
    pathLength="100"
    fill="none"
    stroke="#04073C"
    stroke-width="8"
    stroke-linejoin="round"
    stroke-linecap="round"
    stroke-dasharray="18 82"
  />
</svg>
```

```css
@keyframes acc-ride {
  from {
    stroke-dashoffset: 100;
  }
  to {
    stroke-dashoffset: 0;
  }
}
.acc-ride {
  animation: acc-ride 2.4s linear infinite;
}
@media (prefers-reduced-motion: reduce) {
  .acc-ride {
    animation: none;
  }
}
```

Variante sombre (plein écran) : tracé fixe `rgba(255,255,255,.14)` épaisseur 4, trait `#70B1DB` épaisseur 5.

## Accessibilité

- Conteneur `role="status"` + `aria-live="polite"` avec un libellé (« Chargement des parcours »), SVG en `aria-hidden`.
- `prefers-reduced-motion` : aucune animation, loader affiché immobile.
- Pas de texte blanc sur bleu clair.

## Critères d'acceptation

- [ ] Le plein écran s'affiche au démarrage et disparaît dès que la session est vérifiée.
- [ ] Tous les « Chargement… » textuels sont remplacés par le composant, avec un libellé propre à l'écran.
- [ ] Aucun clignotement si le chargement prend moins de 250 ms.
- [ ] Animation fluide, arrêtée en mode « réduire les animations ».
