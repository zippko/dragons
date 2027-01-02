// Packs the viewer, Three.js and the pictures into one self-contained index.html.
import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const result = await build({
  entryPoints: ['src/viewer.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  write: false,
});

// The pictures go straight into the HTML, so they show even where scripts do not run.
const picture = async (file, type) => `data:${type};base64,${(await readFile(file)).toString('base64')}`;
const template = (await readFile('src/template.html', 'utf8'))
  .replace('__STILL__', await picture('out/still.webp', 'image/webp'))
  .replace('__DRAWING__', await picture('out/drawing.jpg', 'image/jpeg'))
  .replace('__MOTH_DRAWING__', await picture('out/moth-drawing.jpg', 'image/jpeg'))
  .replace('__DRAGON_THUMB__', await picture('out/dragon-thumb.webp', 'image/webp'))
  .replace('__MOTH_THUMB__', await picture('out/moth-thumb.webp', 'image/webp'));
const script = result.outputFiles[0].text.replaceAll('</script', '<\\/script');
await writeFile('index.html', template.replace('/*__BUNDLE__*/', () => script));
console.log(`index.html ${(Buffer.byteLength(script) / 1024).toFixed(0)} KB of script`);
