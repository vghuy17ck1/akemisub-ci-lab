// A font catalog served from local font files through a fake fetch, for FontManager tests.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { decodeCoverageRanges, type FontIndexFace, rangesContain } from '@akemisub/core';
import { buildFontIndexFromInputs, encodeUrlPath, type FontInputFile } from '@akemisub/font-index';

export const BASE = 'https://fonts.test/';

export interface TestServer {
  readonly fetch: (url: string) => Promise<Response>;
  /** URLs in request order. */
  readonly requests: string[];
  /** Highest number of font file requests in flight at once. */
  maxInFlight: number;
}

/** Index and shard files built with @akemisub/font-index for the given font files. */
export async function buildCatalogFiles(
  paths: readonly string[],
): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  const inputs: FontInputFile[] = paths.map((path) => {
    const file = basename(path);
    const url = encodeUrlPath(`files/${file}`);
    const data = new Uint8Array(readFileSync(path));
    out.set(new URL(url, BASE).href, data);
    return { path: file, url, data };
  });
  const built = await buildFontIndexFromInputs(inputs);
  const encoder = new TextEncoder();
  for (const [shardPath, shard] of built.shards) {
    out.set(BASE + shardPath, encoder.encode(JSON.stringify(shard)));
  }
  out.set(`${BASE}index.json`, encoder.encode(JSON.stringify(built.index)));
  return out;
}

/** Serves `files` after a short delay, counting requests. */
export function testServer(files: Map<string, Uint8Array>, delayMs = 5): TestServer {
  let inFlight = 0;
  const server: TestServer = {
    requests: [],
    maxInFlight: 0,
    fetch: async (url) => {
      server.requests.push(url);
      const isFont = url.includes('/files/');
      if (isFont) inFlight++;
      server.maxInFlight = Math.max(server.maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (isFont) inFlight--;
      const body = files.get(url);
      return body
        ? new Response(body.slice(), { status: 200 })
        : new Response('missing', { status: 404 });
    },
  };
  return server;
}

export interface Face {
  /** The name \fn uses to pick exactly this face. */
  readonly name: string;
  readonly postScriptName: string;
  readonly size: number;
  /** A printable code point the face has. */
  readonly codepoint: number;
}

// libass matches CFF faces by PostScript name and other faces by full name
// (matches_full_or_postscript_name).
export function catalogFaces(files: Map<string, Uint8Array>): Face[] {
  const index = JSON.parse(new TextDecoder().decode(files.get(`${BASE}index.json`)));
  const all: FontIndexFace[] = index.faces;
  const owners = (name: string) =>
    all.filter((f) =>
      [...f.families, ...f.fullNames, f.postScriptName].some(
        (n) => n?.toLowerCase() === name.toLowerCase(),
      ),
    ).length;
  const faces: Face[] = [];
  all.forEach((f, i) => {
    const name = f.isPostScript ? f.postScriptName : f.fullNames[0];
    // Skip names shared with another face, such as a regular face whose full name is the family.
    if (!name || f.postScriptName === null || owners(name) !== 1) return;
    const shard = JSON.parse(
      new TextDecoder().decode(files.get(`${BASE}${index.coverageShards[f.coverage]}`)),
    );
    const ranges = decodeCoverageRanges(shard.faces[i]);
    let codepoint = 0x21;
    while (!rangesContain(ranges, codepoint)) codepoint++;
    faces.push({ name, postScriptName: f.postScriptName, size: f.size, codepoint });
  });
  return faces;
}
