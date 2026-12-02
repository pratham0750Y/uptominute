// Tiny .env loader (no dependency). Real environment variables win over the file.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function decodeEnv(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString("utf16le");
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf.subarray(2)).swap16().toString("utf16le");
  return buf.toString("utf8").replace(/^\uFEFF/, "");
}

export function parseEnv(text) {
  const out = {};
  for (const raw of String(text ?? "").replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/i);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.includes('"', 1)) || (v.startsWith("'") && v.includes("'", 1))) {
      const q = v[0], end = v.indexOf(q, 1);
      const rest = v.slice(end + 1).trim();
      if (!rest || rest.startsWith("#")) v = v.slice(1, end);
    } else {
      v = v.replace(/\s+#.*$/, "").trim();
    }
    out[m[1]] = v;
  }
  return out;
}

export function loadEnv() {
  const rootEnv = join(fileURLToPath(new URL(".", import.meta.url)), "..", ".env");
  const cwdEnv = resolve(".env");
  for (const file of new Set([rootEnv, cwdEnv])) {
    let buf;
    try { buf = readFileSync(file); } catch { continue; }
    for (const [k, v] of Object.entries(parseEnv(decodeEnv(buf)))) {
      if (process.env[k] === undefined || process.env[k].trim() === "") process.env[k] = v;
    }
  }
}
