import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AwsClient } from 'aws4fetch';
import express from 'express';

// Uploaded event images: how they are checked, where they are kept, and how /uploads/<name> serves them.

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
// The names the upload route creates (random hex + extension), as accepted by events.js.
export const UPLOAD_NAME = /^[\w-]+\.(png|jpg|webp)$/;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const typeOf = (name) => TYPES[name.slice(name.lastIndexOf('.') + 1)];

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Trust the file's bytes, not its declared type.
export function sniffImage(buf) {
  if (buf.subarray(0, 8).equals(PNG)) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// On this computer's disk (development, tests and one-process mode), as before.
export function diskStorage(dir) {
  return {
    async save(name, buf) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), buf);
    },
    serve: express.static(dir, { maxAge: '7d', fallthrough: false }),
  };
}

// In a private Cloudflare R2 bucket, through its S3-compatible API with request signing. Used in
// production, because the host's disk is wiped on every restart. The API still serves each image at
// /uploads/<name>, so stored addresses don't change and the bucket never needs public access.
// fetchFn is replaceable so tests never reach R2.
export function r2Storage({ accountId, bucket, accessKeyId, secretAccessKey }, fetchFn = fetch) {
  const aws = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
  const send = async (method, name, init) =>
    fetchFn(await aws.sign(`https://${accountId}.r2.cloudflarestorage.com/${bucket}/${name}`, { method, ...init }));

  return {
    async save(name, buf) {
      const res = await send('PUT', name, { body: buf, headers: { 'content-type': typeOf(name) } });
      await res.body?.cancel();
      if (!res.ok) throw new Error(`Saving ${name} to R2 failed (HTTP ${res.status})`);
    },
    async has(name) {
      const res = await send('HEAD', name);
      if (res.status === 404) return false;
      if (!res.ok) throw new Error(`Checking ${name} in R2 failed (HTTP ${res.status})`);
      return true;
    },
    async serve(req, res) {
      const name = req.path.slice(1);
      if ((req.method !== 'GET' && req.method !== 'HEAD') || !UPLOAD_NAME.test(name)) return res.status(404).json({ error: 'Not found' });
      const object = await send('GET', name);
      if (object.status === 404) return res.status(404).json({ error: 'Not found' });
      if (!object.ok) throw new Error(`Reading ${name} from R2 failed (HTTP ${object.status})`);
      // Names are random and never reused, so a browser may keep an image as long as it likes.
      res.set({ 'Content-Type': typeOf(name), 'Cache-Control': 'public, max-age=604800, immutable' });
      res.send(Buffer.from(await object.arrayBuffer()));
    },
  };
}
