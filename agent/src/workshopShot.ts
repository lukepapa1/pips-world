import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { isMechanicName, type MechanicMarker } from "@pips/shared";
import { dataDir } from "./env.js";

const WIDTH = 320;
const HEIGHT = 200;

function crc32(buf: Buffer): number {
  let crc = ~0;
  for (const byte of buf) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}

function plot(raw: Buffer, x: number, z: number, colour: [number, number, number], radius: number): void {
  const px = Math.round(((x + 8) / 16) * (WIDTH - 24) + 12);
  const py = Math.round(((z + 8) / 16) * (HEIGHT - 24) + 12);
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const xx = px + dx;
      const yy = py + dy;
      if (xx < 0 || yy < 0 || xx >= WIDTH || yy >= HEIGHT) continue;
      const index = yy * (WIDTH * 3 + 1) + 1 + xx * 3;
      raw[index] = colour[0];
      raw[index + 1] = colour[1];
      raw[index + 2] = colour[2];
    }
  }
}

export function shotPath(name: string, version: number): string {
  return path.join(dataDir(), "workshop", `${name}-v${version}.png`);
}

export function writeWorkshopShot(name: string, version: number, markers: MechanicMarker[]): string {
  const raw = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y += 1) {
    const row = y * (WIDTH * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < WIDTH; x += 1) {
      const index = row + 1 + x * 3;
      raw[index] = 196;
      raw[index + 1] = 214;
      raw[index + 2] = 168;
    }
  }
  for (const marker of markers) {
    const colour: [number, number, number] =
      marker.kind === "station" ? [176, 122, 74] : marker.kind === "creature" ? [74, 122, 74] : [212, 176, 74];
    plot(raw, marker.x, marker.z, colour, marker.kind === "station" ? 8 : 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(WIDTH, 0);
  ihdr.writeUInt32BE(HEIGHT, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  const file = shotPath(name, version);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, png);
  return file;
}

export function workshopShotFile(name: string, version: number): string | null {
  if (!isMechanicName(name) || !Number.isInteger(version) || version < 1) return null;
  const file = shotPath(name, version);
  if (!fs.existsSync(file)) return null;
  return file;
}
