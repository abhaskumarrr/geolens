import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [0x4f, 0x80, 0xee]; // #4f80ee
const FG = [0xff, 0xff, 0xff]; // #ffffff
const SIZES = [16, 32, 48, 128];

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBytes = Buffer.alloc(4);
  crcBytes.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([length, typeBytes, data, crcBytes]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const idat = deflateSync(raw);
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function inRoundedSquare(u, v, radius) {
  const dx = Math.max(Math.abs(u - 0.5) - (0.5 - radius), 0);
  const dy = Math.max(Math.abs(v - 0.5) - (0.5 - radius), 0);
  return dx * dx + dy * dy <= radius * radius;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

function renderIcon(size) {
  const padding = size === 128 ? 16 : 0;
  const boxSize = size - padding * 2;
  const cornerRadius = 0.22;

  const cx = 0.44;
  const cy = 0.43;
  const rOuter = 0.255;
  const rInner = 0.17;
  const rMid = (rOuter + rInner) / 2;
  const handleStartX = cx + rMid * Math.SQRT1_2;
  const handleStartY = cy + rMid * Math.SQRT1_2;
  const handleEndX = 0.76;
  const handleEndY = 0.75;
  const handleHalfWidth = 0.052;

  const samples = 4;
  const totalSamples = samples * samples;
  const rgba = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let premulR = 0;
      let premulG = 0;
      let premulB = 0;
      let alphaSum = 0;

      for (let sy = 0; sy < samples; sy += 1) {
        const py = y + (sy + 0.5) / samples;
        const v = (py - padding) / boxSize;
        for (let sx = 0; sx < samples; sx += 1) {
          const px = x + (sx + 0.5) / samples;
          const u = (px - padding) / boxSize;

          if (u < 0 || u > 1 || v < 0 || v > 1) {
            continue;
          }
          if (!inRoundedSquare(u, v, cornerRadius)) {
            continue;
          }

          const dCenter = Math.hypot(u - cx, v - cy);
          const inRing = dCenter >= rInner && dCenter <= rOuter;
          const dHandle = distToSegment(u, v, handleStartX, handleStartY, handleEndX, handleEndY);
          const inHandle = dHandle <= handleHalfWidth && dCenter >= rInner;

          const color = inRing || inHandle ? FG : BG;
          premulR += color[0];
          premulG += color[1];
          premulB += color[2];
          alphaSum += 1;
        }
      }

      const idx = (y * size + x) * 4;
      if (alphaSum === 0) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      } else {
        rgba[idx] = Math.round(premulR / alphaSum);
        rgba[idx + 1] = Math.round(premulG / alphaSum);
        rgba[idx + 2] = Math.round(premulB / alphaSum);
        rgba[idx + 3] = Math.round((alphaSum / totalSamples) * 255);
      }
    }
  }

  return encodePng(size, size, rgba);
}

mkdirSync('public/icon', { recursive: true });
for (const size of SIZES) {
  writeFileSync(`public/icon/${size}.png`, renderIcon(size));
}
