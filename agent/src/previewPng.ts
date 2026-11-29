import { crc32, deflateSync } from "node:zlib";
import type { BlueprintSpec } from "@pips/shared";

const WIDTH = 640;
const HEIGHT = 480;
const PAD = 36;

type Rgb = [number, number, number];
type Pt = { x: number; y: number };
type Box = { position: [number, number, number]; size: [number, number, number]; colour: string };

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const name = Buffer.from(type);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(Buffer.concat([name, data])) >>> 0);
  return Buffer.concat([length, name, data, sum]);
}

function encodePng(rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y += 1) {
    const row = y * (WIDTH * 3 + 1);
    raw[row] = 0;
    raw.set(rgb.subarray(y * WIDTH * 3, (y + 1) * WIDTH * 3), row + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(WIDTH, 0);
  ihdr.writeUInt32BE(HEIGHT, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function colourOf(value: string, factor: number): Rgb {
  const match = /^#([0-9a-fA-F]{6})$/.exec(value.trim());
  const packed = match ? Number.parseInt(match[1] ?? "8d8680", 16) : 0x8d8680;
  const scale = (channel: number) => Math.max(0, Math.min(255, Math.round(channel * factor)));
  return [scale((packed >> 16) & 255), scale((packed >> 8) & 255), scale(packed & 255)];
}

function fill(pixels: Uint8Array, colour: Rgb): void {
  for (let i = 0; i < pixels.length; i += 3) {
    pixels[i] = colour[0];
    pixels[i + 1] = colour[1];
    pixels[i + 2] = colour[2];
  }
}

function fillPoly(pixels: Uint8Array, points: Pt[], colour: Rgb): void {
  if (points.length < 3) return;
  let minY = HEIGHT;
  let maxY = 0;
  for (const point of points) {
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(HEIGHT - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y += 1) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if (!a || !b) continue;
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        const t = (y - a.y) / (b.y - a.y);
        xs.push(a.x + t * (b.x - a.x));
      }
    }
    xs.sort((left, right) => left - right);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const start = xs[i];
      const end = xs[i + 1];
      if (start === undefined || end === undefined) continue;
      const x0 = Math.max(0, Math.ceil(start));
      const x1 = Math.min(WIDTH - 1, Math.floor(end));
      for (let x = x0; x <= x1; x += 1) {
        const offset = (y * WIDTH + x) * 3;
        pixels[offset] = colour[0];
        pixels[offset + 1] = colour[1];
        pixels[offset + 2] = colour[2];
      }
    }
  }
}

function project(x: number, y: number, z: number): Pt {
  return {
    x: (x - z) * Math.cos(Math.PI / 6),
    y: -((x + z) * Math.sin(Math.PI / 6) - y),
  };
}

function boxesOf(spec: BlueprintSpec): Box[] {
  const building = spec.building;
  if (building) {
    const height = building.floors === 2 ? 3.1 : 2.05;
    return [
      {
        position: [0, height / 2, 0],
        size: [building.footprint.width, height, building.footprint.depth],
        colour: building.wall.colour,
      },
      {
        position: [0, height + 0.35, 0],
        size: [building.footprint.width * 1.08, 0.7, building.footprint.depth * 1.08],
        colour: building.roof.colour,
      },
    ];
  }
  const boxes = spec.primitives.map((primitive) => ({
    position: primitive.position,
    size: primitive.size,
    colour: primitive.colour,
  }));
  return boxes.length > 0 ? boxes : [{ position: [0, 0.4, 0], size: [1, 0.8, 1], colour: "#8d8680" }];
}

export function renderBlueprintPng(spec: BlueprintSpec): Buffer {
  const boxes = boxesOf(spec);
  const faces: { depth: number; points: Pt[]; colour: Rgb }[] = [];
  for (const box of boxes) {
    const [px, py, pz] = box.position;
    const [w, h, d] = box.size;
    const x0 = px - w / 2;
    const x1 = px + w / 2;
    const y0 = py - h / 2;
    const y1 = py + h / 2;
    const z0 = pz - d / 2;
    const z1 = pz + d / 2;
    const corners = [
      [
        [x1, y0, z0],
        [x1, y0, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ],
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      [
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
    ] as const;
    const shades = [0.72, 0.86, 1];
    corners.forEach((face, index) => {
      faces.push({
        depth: px + pz + (index === 2 ? 0.01 : 0),
        points: face.map(([x, y, z]) => project(x, y, z)),
        colour: colourOf(box.colour, shades[index] ?? 1),
      });
    });
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const face of faces) {
    for (const point of face.points) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
  }
  const spanX = Math.max(maxX - minX, 0.01);
  const spanY = Math.max(maxY - minY, 0.01);
  const scale = Math.min((WIDTH - PAD * 2) / spanX, (HEIGHT - PAD * 2) / spanY);
  const usedW = spanX * scale;
  const usedH = spanY * scale;
  const ox = (WIDTH - usedW) / 2;
  const oy = (HEIGHT - usedH) / 2;
  const map = (point: Pt): Pt => ({
    x: ox + (point.x - minX) * scale,
    y: oy + (maxY - point.y) * scale,
  });
  const pixels = new Uint8Array(WIDTH * HEIGHT * 3);
  fill(pixels, colourOf("#d7e4c8", 1));
  faces.sort((left, right) => left.depth - right.depth);
  for (const face of faces) fillPoly(pixels, face.points.map(map), face.colour);
  return encodePng(pixels);
}
