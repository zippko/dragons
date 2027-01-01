# dragons

A pencil drawing of a dragon, rebuilt as a 3D model you can turn, walk and fly.

**Open it:** https://zippko.github.io/dragons/

## Change it

The site is served from the `gh-pages` branch, so a change goes live once it is pushed there.
`index.html` is generated, so edit the files in `src/` and rebuild:

    npm ci
    npm run build

- `src/`: the model, walk cycle and viewer
- `out/drawing.jpg`: the drawing shown on the page
- `out/still.webp`: a saved picture of the model, shown where scripts can't run
