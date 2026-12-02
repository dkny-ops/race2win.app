import { cp, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../public/", import.meta.url));
const destination = fileURLToPath(new URL("../public/", import.meta.url));
await mkdir(destination, { recursive: true });
for (const directory of ["images", "icons"]) {
  await cp(`${root}/${directory}`, `${destination}/${directory}`, { recursive: true });
}
await cp(`${root}/Music 1.mp3`, `${destination}/Music 1.mp3`);
