import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const directory = new URL('../public/images/', import.meta.url);
for (const name of ['flarex', 'info', 'refresh-cw']) {
  const svg = await readFile(new URL(`${name}.svg`, directory));
  await sharp(svg).resize(32, 32).png().toFile(fileURLToPath(new URL(`${name}.png`, directory)));
}
const desktop = await readFile(new URL('flarex.svg', directory), 'utf8');
const sizes = [16, 32, 48, 64, 128, 256];
const pngs = await Promise.all(sizes.map(size => sharp(Buffer.from(desktop)).resize(size, size).png().toBuffer()));
await writeFile(new URL('flarex-desktop.png', directory), pngs.at(-1));
const header = Buffer.alloc(6 + 16 * sizes.length); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
pngs.forEach((png, i) => {
  const at = 6 + 16 * i; header[at] = header[at + 1] = sizes[i] === 256 ? 0 : sizes[i];
  header.writeUInt16LE(1, at + 4); header.writeUInt16LE(32, at + 6); header.writeUInt32LE(png.length, at + 8); header.writeUInt32LE(offset, at + 12); offset += png.length;
});
await writeFile(new URL('flarex.ico', directory), Buffer.concat([header, ...pngs]));
