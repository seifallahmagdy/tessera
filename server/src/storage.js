import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ImageKit, { toFile } from '@imagekit/nodejs';
import express from 'express';

// Uploaded event images: how they are checked, where they are kept, and the address each one gets.

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
// The names the upload route creates (random hex + extension), as accepted by events.js.
export const UPLOAD_NAME = /^[\w-]+\.(png|jpg|webp)$/;
// ImageKit folder for event images. Names are random and never reused, so an image's address never changes.
export const IMAGEKIT_FOLDER = '/tessera/events';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Trust the file's bytes, not its declared type.
export function sniffImage(buf) {
  if (buf.subarray(0, 8).equals(PNG)) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// On this computer's disk (development, tests and one-process mode), as before: served at /uploads/<name>.
export function diskStorage(dir) {
  return {
    async save(name, buf) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), buf);
      return `/uploads/${name}`;
    },
    serve: express.static(dir, { maxAge: '7d', fallthrough: false }),
  };
}

// In ImageKit (production), because the host's disk is wiped on every restart. Images are served by
// ImageKit's CDN at the address save() returns, which the event then stores. The `images` collection keeps
// each upload's ImageKit file id and address under its name, so /uploads/<name> (an address saved before
// the move) redirects to the same image. The private key is used only here, on the server.
// clientOptions is for tests (a fake fetch), so they never reach ImageKit.
export function imagekitStorage({ privateKey, urlEndpoint }, db, clientOptions = {}) {
  const client = new ImageKit({ privateKey, ...clientOptions });
  const images = db.collection('images');
  return {
    async save(name, buf) {
      let file;
      try {
        file = await client.files.upload({ file: await toFile(buf, name), fileName: name, folder: IMAGEKIT_FOLDER, useUniqueFileName: false });
      } catch (err) {
        // A plain error, so the API answers a generic 500 and the SDK's request details are never logged.
        // eslint-disable-next-line preserve-caught-error -- deliberately no `cause`: the SDK error stays out of the logs
        throw new Error(`Uploading ${name} to ImageKit failed (${err?.status ? `HTTP ${err.status}` : (err?.name ?? 'error')})`);
      }
      if (!file?.fileId || !file.filePath) throw new Error(`ImageKit's answer for ${name} has no file id or path`);
      const url = urlEndpoint + file.filePath;
      await images.updateOne({ _id: name }, { $set: { fileId: file.fileId, url }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
      return url;
    },
    async serve(req, res) {
      const name = req.path.slice(1);
      const image = (req.method === 'GET' || req.method === 'HEAD') && UPLOAD_NAME.test(name) ? await images.findOne({ _id: name }) : null;
      if (!image) return res.status(404).json({ error: 'Not found' });
      res.redirect(301, image.url);
    },
  };
}
