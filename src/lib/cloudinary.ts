import { enqueueOfflineUpload, type PendingUploadItem } from './offlineSync';

export type CloudinaryFolder =
  | 'school/banners'
  | 'school/students'
  | 'school/teachers'
  | 'school/notices'
  | 'school/branding'
  | 'school/library'
  | 'school/restored';

export interface CloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
  bytes: number;
  originalBytes: number;
  width: number;
  height: number;
  isOfflineQueued?: boolean;
}

export const TARGET_MAX_IMAGE_BYTES = 30 * 1024; // 30 KB

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXT_RE = /\.(jpe?g|png|webp)$/i;
const MAX_RAW_BYTES = 10 * 1024 * 1024; // 10 MB

export interface ClientCloudinaryConfig {
  cloudName: string;
  uploadPreset: string;
}

let inMemoryCloudinaryConfig: ClientCloudinaryConfig | null = null;

export function getClientCloudinaryConfig(): ClientCloudinaryConfig | null {
  return inMemoryCloudinaryConfig;
}

export function saveClientCloudinaryConfig(cfg: Partial<ClientCloudinaryConfig>): ClientCloudinaryConfig {
  const normalized: ClientCloudinaryConfig = {
    cloudName: String(cfg.cloudName || '').trim(),
    uploadPreset: String(cfg.uploadPreset || '').trim(),
  };
  inMemoryCloudinaryConfig =
    normalized.cloudName || normalized.uploadPreset ? normalized : null;
  return normalized;
}

function getBuildEnvCloudinary(): { cloudName?: string; uploadPreset?: string } | null {
  try {
    const g = globalThis as unknown as {
      __ENV_CLOUDINARY_PUBLIC__?: { cloudName?: string; uploadPreset?: string };
    };
    return g.__ENV_CLOUDINARY_PUBLIC__ ?? null;
  } catch {
    return null;
  }
}

export function resolveEffectiveCloudinaryConfig(options?: {
  cloudName?: string;
  uploadPreset?: string;
}): ClientCloudinaryConfig {
  const localCfg = getClientCloudinaryConfig();
  const buildEnvCloud = getBuildEnvCloudinary();
  return {
    cloudName:
      options?.cloudName?.trim() ||
      localCfg?.cloudName?.trim() ||
      import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim() ||
      buildEnvCloud?.cloudName?.trim() ||
      '',
    uploadPreset:
      options?.uploadPreset?.trim() ||
      localCfg?.uploadPreset?.trim() ||
      import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim() ||
      buildEnvCloud?.uploadPreset?.trim() ||
      '',
  };
}

export async function testClientCloudinaryUploadConfig(cfg: {
  cloudName: string;
  uploadPreset: string;
}): Promise<{ ok: boolean; message: string }> {
  const cloudName = cfg.cloudName.trim();
  const uploadPreset = cfg.uploadPreset.trim();
  if (!cloudName || !uploadPreset) {
    return {
      ok: true,
      message: 'Local Preview Mode active (no external Cloudinary keys needed).',
    };
  }
  const tinyPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const binary = window.atob(tinyPngBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'image/png' });

  const fd = new FormData();
  fd.append('file', blob, 'probe.png');
  fd.append('upload_preset', uploadPreset);
  fd.append('folder', 'school/branding');

  const resp = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,
    { method: 'POST', body: fd }
  );
  if (!resp.ok) {
    const errJson = (await resp.json().catch(() => ({}))) as { error?: { message?: string } };
    return {
      ok: false,
      message: errJson.error?.message || `Cloudinary rejected preset (${resp.status})`,
    };
  }
  return {
    ok: true,
    message: `Connected cleanly to Cloudinary (${cloudName})`,
  };
}

export function validateImageFile(file: File): string | null {
  const mime = (file.type || '').toLowerCase();
  const hasAllowedType = ALLOWED_TYPES.has(mime) || (!mime && ALLOWED_EXT_RE.test(file.name));
  if (!hasAllowedType) {
    return 'Only JPG, PNG, and WebP image files are supported.';
  }
  if (file.size > MAX_RAW_BYTES) {
    return 'Image file size must be 10 MB or smaller.';
  }
  return null;
}

function buildCompressedFilename(originalName: string, mimeType: string): string {
  const ext =
    mimeType === 'image/webp' ? '.webp' : mimeType === 'image/png' ? '.png' : '.jpg';
  const base = (originalName || 'image').replace(/\.[^./\\]+$/, '') || 'image';
  return `${base}${ext}`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read local file preview.'));
    reader.readAsDataURL(blob);
  });
}

async function decodeImageSource(
  file: Blob
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        close: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode image file for compression.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      close: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function renderScaledBlob(
  source: { draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void },
  width: number,
  height: number,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for image compression.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }

  source.draw(ctx, width, height);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error('Image compression failed.'));
      },
      mimeType,
      quality
    );
  });

  if (mimeType === 'image/webp' && blob.type !== 'image/webp') {
    return renderScaledBlob(source, width, height, 'image/jpeg', quality);
  }

  return blob;
}

export async function compressImage(
  file: File | Blob,
  maxDimension = 800,
  initialQuality = 0.88,
  targetMaxBytes = TARGET_MAX_IMAGE_BYTES
): Promise<{
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
  qualityUsed: number;
  targetReached: boolean;
}> {
  const source = await decodeImageSource(file);

  try {
    const origMaxDim = Math.max(source.width, source.height);
    const startDim = Math.max(1, Math.min(maxDimension, origMaxDim));

    const srcMime = (file.type || '').toLowerCase();
    if (
      file.size > 0 &&
      file.size <= targetMaxBytes &&
      origMaxDim <= maxDimension &&
      ALLOWED_TYPES.has(srcMime)
    ) {
      return {
        blob: file,
        width: source.width,
        height: source.height,
        mimeType: srcMime,
        qualityUsed: 1,
        targetReached: true,
      };
    }

    const baseLadder = [startDim, 1100, 960, 800, 640, 512, 420, 340, 260, 200, 150, 112];
    const dimensionSteps = Array.from(
      new Set(baseLadder.filter((d) => d > 0 && d <= startDim))
    ).sort((a, b) => b - a);
    if (dimensionSteps.length === 0) dimensionSteps.push(startDim);

    const maxQ = Math.min(0.92, Math.max(0.5, initialQuality));
    const minComfortQ = 0.46;

    type CompressedCandidate = {
      blob: Blob;
      width: number;
      height: number;
      mimeType: string;
      qualityUsed: number;
    };

    const smallestHolder: { current: CompressedCandidate | null } = { current: null };

    const recordCandidate = (
      blob: Blob,
      width: number,
      height: number,
      qualityUsed: number
    ) => {
      if (!smallestHolder.current || blob.size < smallestHolder.current.blob.size) {
        smallestHolder.current = {
          blob,
          width,
          height,
          mimeType: blob.type || 'image/webp',
          qualityUsed,
        };
      }
    };

    const encodeAt = async (
      dim: number,
      quality: number,
      mime: 'image/webp' | 'image/jpeg' = 'image/webp'
    ) => {
      const scale = Math.min(1, dim / Math.max(source.width, source.height));
      const w = Math.max(1, Math.round(source.width * scale));
      const h = Math.max(1, Math.round(source.height * scale));
      const blob = await renderScaledBlob(source, w, h, mime, quality);
      recordCandidate(blob, w, h, quality);
      return { blob, width: w, height: h };
    };

    for (const dim of dimensionSteps) {
      const highTry = await encodeAt(dim, maxQ);
      if (highTry.blob.size <= targetMaxBytes) {
        return {
          blob: highTry.blob,
          width: highTry.width,
          height: highTry.height,
          mimeType: highTry.blob.type || 'image/webp',
          qualityUsed: maxQ,
          targetReached: true,
        };
      }

      const lowTry = await encodeAt(dim, minComfortQ);
      if (lowTry.blob.size <= targetMaxBytes) {
        let low = minComfortQ;
        let high = maxQ;
        let best = { ...lowTry, qualityUsed: minComfortQ };

        for (let iter = 0; iter < 5; iter += 1) {
          const mid = Number(((low + high) / 2).toFixed(2));
          if (mid <= low || mid >= high) break;
          const midTry = await encodeAt(dim, mid);
          if (midTry.blob.size <= targetMaxBytes) {
            best = { ...midTry, qualityUsed: mid };
            low = mid;
          } else {
            high = mid;
          }
        }

        return {
          blob: best.blob,
          width: best.width,
          height: best.height,
          mimeType: best.blob.type || 'image/webp',
          qualityUsed: best.qualityUsed,
          targetReached: true,
        };
      }
    }

    const fallbackDims = Array.from(
      new Set([150, 112, 84].filter((d) => d <= startDim))
    );
    const fallbackQualities = [0.38, 0.28, 0.2, 0.12];
    for (const dim of fallbackDims) {
      for (const q of fallbackQualities) {
        const res = await encodeAt(dim, q, 'image/webp');
        if (res.blob.size <= targetMaxBytes) {
          return {
            blob: res.blob,
            width: res.width,
            height: res.height,
            mimeType: res.blob.type || 'image/webp',
            qualityUsed: q,
            targetReached: true,
          };
        }
      }
    }

    if (smallestHolder.current) {
      return {
        ...smallestHolder.current,
        targetReached: smallestHolder.current.blob.size <= targetMaxBytes,
      };
    }

    throw new Error('Image compression failed.');
  } finally {
    source.close();
  }
}

export async function uploadToCloudinary(options: {
  file: File;
  folder: CloudinaryFolder;
  cloudName?: string;
  uploadPreset?: string;
  onProgress?: (percent: number) => void;
}): Promise<CloudinaryUploadResult> {
  const validationError = validateImageFile(options.file);
  if (validationError) {
    throw new Error(validationError);
  }

  const originalBytes = options.file.size;
  const initialMaxDim =
    options.folder === 'school/banners'
      ? 1100
      : options.folder === 'school/branding'
        ? 512
        : 800;

  options.onProgress?.(10);
  const compressed = await compressImage(
    options.file,
    initialMaxDim,
    0.88,
    TARGET_MAX_IMAGE_BYTES
  );
  const uploadFileName = buildCompressedFilename(options.file.name, compressed.mimeType);
  options.onProgress?.(35);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const uploadId = `upl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const queueItem: Omit<PendingUploadItem, 'status' | 'createdAtIso'> = {
      uploadId,
      folder: options.folder,
      fileName: uploadFileName,
      mimeType: compressed.blob.type || compressed.mimeType || 'image/webp',
      resourceType: 'image',
      blob: compressed.blob,
    };
    await enqueueOfflineUpload(queueItem);
    const localPreviewUrl = URL.createObjectURL(compressed.blob);
    options.onProgress?.(100);
    return {
      secureUrl: localPreviewUrl,
      publicId: `offline-queued://${uploadId}`,
      bytes: compressed.blob.size,
      originalBytes,
      width: compressed.width,
      height: compressed.height,
      isOfflineQueued: true,
    };
  }

  const resolvedClient = resolveEffectiveCloudinaryConfig({
    cloudName: options.cloudName,
    uploadPreset: options.uploadPreset,
  });

  // In local demo mode without external Cloudinary credentials, return a compressed Data URL preview
  if (!resolvedClient.cloudName || !resolvedClient.uploadPreset) {
    const dataUrl = await blobToDataUrl(compressed.blob);
    options.onProgress?.(100);
    return {
      secureUrl: dataUrl,
      publicId: `local_preview_${Date.now()}`,
      bytes: compressed.blob.size,
      originalBytes,
      width: compressed.width,
      height: compressed.height,
    };
  }

  const formData = new FormData();
  formData.append('file', compressed.blob, uploadFileName);
  formData.append('upload_preset', resolvedClient.uploadPreset);
  formData.append('folder', options.folder);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(resolvedClient.cloudName)}/image/upload`;

  const response = await new Promise<{ secure_url: string; public_id: string; bytes: number }>(
    (resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', endpoint);

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && options.onProgress) {
          options.onProgress(35 + Math.round((evt.loaded / evt.total) * 65));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch {
            reject(new Error('Invalid JSON response from Cloudinary.'));
          }
        } else {
          let errMsg = `Cloudinary upload failed (${xhr.status})`;
          try {
            const parsed = JSON.parse(xhr.responseText) as { error?: { message?: string } };
            if (parsed.error?.message) errMsg = parsed.error.message;
          } catch {
            // ignore
          }
          reject(new Error(errMsg));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading to Cloudinary.'));
      xhr.send(formData);
    }
  );

  return {
    secureUrl: response.secure_url,
    publicId: response.public_id,
    bytes: response.bytes ?? compressed.blob.size,
    originalBytes,
    width: compressed.width,
    height: compressed.height,
  };
}

const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB

export async function uploadPdfToCloudinary(options: {
  file: File;
  folder?: CloudinaryFolder;
  cloudName?: string;
  uploadPreset?: string;
  onProgress?: (percent: number) => void;
}): Promise<{
  secureUrl: string;
  publicId: string;
  bytes: number;
  originalBytes: number;
  isOfflineQueued?: boolean;
}> {
  const { file, folder = 'school/library' } = options;
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    throw new Error('Only PDF files are supported.');
  }
  if (file.size > MAX_PDF_BYTES) {
    throw new Error('PDF file size must be 20 MB or smaller.');
  }

  const resolvedClient = resolveEffectiveCloudinaryConfig({
    cloudName: options.cloudName,
    uploadPreset: options.uploadPreset,
  });

  if (!resolvedClient.cloudName || !resolvedClient.uploadPreset) {
    const localUrl = URL.createObjectURL(file);
    options.onProgress?.(100);
    return {
      secureUrl: localUrl,
      publicId: `local_pdf_preview_${Date.now()}`,
      bytes: file.size,
      originalBytes: file.size,
    };
  }

  const formData = new FormData();
  formData.append('file', file, file.name);
  formData.append('upload_preset', resolvedClient.uploadPreset);
  formData.append('folder', folder);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(resolvedClient.cloudName)}/raw/upload`;

  const response = await new Promise<{ secure_url: string; public_id: string; bytes: number }>(
    (resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', endpoint);

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && options.onProgress) {
          options.onProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch {
            reject(new Error('Invalid JSON response from Cloudinary.'));
          }
        } else {
          let errMsg = `Cloudinary PDF upload failed (${xhr.status})`;
          try {
            const parsed = JSON.parse(xhr.responseText) as { error?: { message?: string } };
            if (parsed.error?.message) errMsg = parsed.error.message;
          } catch {
            // ignore
          }
          reject(new Error(errMsg));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading PDF to Cloudinary.'));
      xhr.send(formData);
    }
  );

  return {
    secureUrl: response.secure_url,
    publicId: response.public_id,
    bytes: response.bytes ?? file.size,
    originalBytes: file.size,
  };
}
