import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const dataFiles = [
  'pokemon.json',
  'runtime/puzzle-archive-index.json',
  'runtime/pokemon-last-usable.json',
  'runtime/today-puzzle.json',
];

async function main() {
  const downloads = await Promise.all(dataFiles.map(async (file) => {
    const response = await fetch(`https://www.pokedoku-helper.com/data/${file}`);
    if (!response.ok) throw new Error(`Failed to download ${file}: ${response.status}`);
    const data: unknown = await response.json();
    return { file, data };
  }));

  for (const { file, data } of downloads) {
    const destination = new URL(`../public/data/${file}`, import.meta.url);
    await mkdir(new URL('.', destination), { recursive: true });
    await writeFile(destination, JSON.stringify(data), 'utf8');
    console.log(`Updated ${fileURLToPath(destination)}`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
