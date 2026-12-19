import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_CLOUDINARY_FOLDERS = new Set([
  'school/banners',
  'school/students',
  'school/teachers',
  'school/notices',
  'school/branding',
  'school/library',
  'school/restored',
]);

function readEnvStr(...names: string[]): string {
  for (const name of names) {
    const val = process.env[name]?.trim();
    if (val) return val;
  }
  return '';
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const publicCloudName = readEnvStr('VITE_CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_CLOUD_NAME');
    const publicUploadPreset = readEnvStr(
      'VITE_CLOUDINARY_UPLOAD_PRESET',
      'CLOUDINARY_UPLOAD_PRESET'
    );
    const firebaseConfigured = Boolean(
      readEnvStr('VITE_FIREBASE_API_KEY') &&
        readEnvStr('VITE_FIREBASE_AUTH_DOMAIN') &&
        readEnvStr('VITE_FIREBASE_PROJECT_ID') &&
        readEnvStr('VITE_FIREBASE_APP_ID')
    );
    res.json({
      ok: true,
      mode: 'firebase',
      firebaseConfigured,
      cloudinaryConfigured: Boolean(publicCloudName && publicUploadPreset),
      publicCloudName,
      publicUploadPreset,
    });
  });

  app.post('/api/cloudinary/sign', (req: Request, res: Response) => {
    const cloudName = readEnvStr('CLOUDINARY_CLOUD_NAME', 'VITE_CLOUDINARY_CLOUD_NAME');
    const apiKey = readEnvStr('CLOUDINARY_API_KEY');
    const apiSecret = readEnvStr('CLOUDINARY_API_SECRET');
    if (!cloudName || !apiKey || !apiSecret) {
      res.json({ signed: false });
      return;
    }

    const folderRaw = String((req.body as { folder?: string })?.folder || '').trim();
    const folder = ALLOWED_CLOUDINARY_FOLDERS.has(folderRaw) ? folderRaw : 'school/branding';
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = crypto
      .createHash('sha1')
      .update(`folder=${folder}&timestamp=${timestamp}${apiSecret}`)
      .digest('hex');

    res.json({
      signed: true,
      cloudName,
      apiKey,
      timestamp,
      folder,
      signature,
    });
  });

  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`School Management System server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
