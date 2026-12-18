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

interface FirebaseWebConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

function readEnvStr(...names: string[]): string {
  for (const name of names) {
    const val = process.env[name]?.trim();
    if (val) return val;
  }
  return '';
}

function parseFirebaseConfigFromEnv(): FirebaseWebConfig | null {
  const rawJson = readEnvStr('FIREBASE_CONFIG', 'FIREBASE_CONFIG_JSON', 'VITE_FIREBASE_CONFIG');
  if (rawJson) {
    try {
      const p = JSON.parse(rawJson) as Record<string, unknown>;
      const projectId = String(p.projectId || '').trim();
      const apiKey = String(p.apiKey || '').trim();
      const appId = String(p.appId || '').trim();
      const authDomain = String(
        p.authDomain || (projectId ? `${projectId}.firebaseapp.com` : '')
      ).trim();
      if (projectId && apiKey && appId && authDomain) {
        return {
          projectId,
          apiKey,
          appId,
          authDomain,
          firestoreDatabaseId:
            readEnvStr('FIREBASE_FIRESTORE_DATABASE_ID', 'VITE_FIREBASE_FIRESTORE_DATABASE_ID') ||
            String(p.firestoreDatabaseId || '(default)').trim() ||
            '(default)',
          storageBucket:
            readEnvStr('FIREBASE_STORAGE_BUCKET', 'VITE_FIREBASE_STORAGE_BUCKET') ||
            String(p.storageBucket || '').trim(),
          messagingSenderId:
            readEnvStr('FIREBASE_MESSAGING_SENDER_ID', 'VITE_FIREBASE_MESSAGING_SENDER_ID') ||
            String(p.messagingSenderId || '').trim(),
          measurementId:
            readEnvStr('FIREBASE_MEASUREMENT_ID', 'VITE_FIREBASE_MEASUREMENT_ID') ||
            String(p.measurementId || '').trim(),
        };
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  const projectId = readEnvStr('FIREBASE_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID');
  const apiKey = readEnvStr('FIREBASE_API_KEY', 'VITE_FIREBASE_API_KEY');
  const appId = readEnvStr('FIREBASE_APP_ID', 'VITE_FIREBASE_APP_ID');
  const authDomain =
    readEnvStr('FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_AUTH_DOMAIN') ||
    (projectId ? `${projectId}.firebaseapp.com` : '');

  if (projectId && apiKey && appId && authDomain) {
    return {
      projectId,
      apiKey,
      appId,
      authDomain,
      firestoreDatabaseId:
        readEnvStr('FIREBASE_FIRESTORE_DATABASE_ID', 'VITE_FIREBASE_FIRESTORE_DATABASE_ID') ||
        '(default)',
      storageBucket: readEnvStr('FIREBASE_STORAGE_BUCKET', 'VITE_FIREBASE_STORAGE_BUCKET'),
      messagingSenderId: readEnvStr(
        'FIREBASE_MESSAGING_SENDER_ID',
        'VITE_FIREBASE_MESSAGING_SENDER_ID'
      ),
      measurementId: readEnvStr('FIREBASE_MEASUREMENT_ID', 'VITE_FIREBASE_MEASUREMENT_ID'),
    };
  }
  return null;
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
    const fb = parseFirebaseConfigFromEnv();
    res.json({
      ok: true,
      mode: 'static-firebase',
      firebaseConfigured: Boolean(fb),
      cloudinaryConfigured: Boolean(publicCloudName && publicUploadPreset),
      publicCloudName,
      publicUploadPreset,
      superAdminEmailConfigured: Boolean(readEnvStr('SUPER_ADMIN_EMAIL', 'VITE_SUPER_ADMIN_EMAIL')),
    });
  });

  app.get('/api/firebase-config', (_req: Request, res: Response) => {
    const config = parseFirebaseConfigFromEnv();
    res.json({
      configured: Boolean(config),
      config,
      isCustom: false,
      source: config ? 'env' : 'setup_required',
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
