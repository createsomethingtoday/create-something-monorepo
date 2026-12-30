import { copyFileSync, cpSync, mkdirSync } from 'node:fs';

// Keep Canon's relative font URLs and SIL license intact on the scheduler origin.
const stylesheet = new URL(import.meta.resolve('@create-something/canon/styles/openmono.css'));
const assets = new URL('../public/assets/', import.meta.url);
mkdirSync(assets, { recursive: true });
copyFileSync(stylesheet, new URL('openmono.css', assets));
cpSync(new URL('fonts/openmono/', stylesheet), new URL('fonts/openmono/', assets), {
  recursive: true,
  filter: path => !path.endsWith('.md')
});
