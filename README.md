# dragons

Two drawings, rebuilt as 3D models you can turn, walk and fly: a pencil dragon and a
fluffy moth that flies with its ears. Pick one under the title. The dragon shows first.

**Open it:** https://zippko.github.io/dragons/

## Change it

The site is served from the `gh-pages` branch, so a change goes live once it is pushed there.
`index.html` is generated, so edit the files in `src/` and rebuild:

    npm ci
    npm run build

- `src/`: the models, walk cycles and viewer. The moth is in `moth.js`, `moth-ears.js`,
  `moth-paint.js` and `fluff.js`.
- `out/drawing.jpg`, `out/moth-drawing.jpg`: the drawings shown on the page
- `out/dragon-thumb.webp`, `out/moth-thumb.webp`: the pictures on the picker buttons
- `out/still.webp`: a saved picture of the dragon, shown where scripts can't run
