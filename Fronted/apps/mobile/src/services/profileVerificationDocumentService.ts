import { uploadStorageFiles } from '@beeapp/api-client';
import type { AuthCredentials, StorageFile } from '@beeapp/shared-types';

export const MAX_PROFILE_VERIFICATION_FILE_SIZE_BYTES = 10 * 1024 * 1024;

export interface UploadableProfileVerificationFile {
  uri: string;
  name: string | null;
  mimeType: string | null;
  size: number | null;
}

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png'];

function resolveMimeType(file: UploadableProfileVerificationFile): string {
  const mime = String(file.mimeType || '').trim().toLowerCase();
  if (mime === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_MIME_TYPES.has(mime)) return mime;

  const lowerName = String(file.name || '').trim().toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}

export function validateProfileVerificationFile(
  file: UploadableProfileVerificationFile,
): string {
  const normalizedUri = String(file.uri || '').trim();
  const normalizedName = String(file.name || '').trim().toLowerCase();

  if (!normalizedUri) {
    throw new Error('No fue posible leer el archivo seleccionado.');
  }

  const resolvedMime = resolveMimeType(file);
  const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => normalizedName.endsWith(ext));

  if (!resolvedMime && !hasAllowedExt) {
    throw new Error('Solo se permiten archivos PDF o imágenes JPG/PNG.');
  }

  if (
    typeof file.size === 'number'
    && file.size > MAX_PROFILE_VERIFICATION_FILE_SIZE_BYTES
  ) {
    throw new Error('Cada archivo no puede superar 10 MB.');
  }

  return resolvedMime || 'application/pdf';
}

export async function uploadProfileVerificationFile(
  auth: AuthCredentials,
  file: UploadableProfileVerificationFile,
): Promise<StorageFile> {
  const mimeType = validateProfileVerificationFile(file);
  const fallbackExt = mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'pdf';
  const fileName = String(file.name || `documento-verificacion.${fallbackExt}`).trim()
    || `documento-verificacion.${fallbackExt}`;

  const formData = new FormData();
  formData.append(
    'files',
    {
      uri: file.uri,
      name: fileName,
      type: mimeType,
    } as unknown as Blob,
  );

  const response = await uploadStorageFiles(auth, formData);
  const uploadedFile = response.files[0];

  if (uploadedFile?.id) {
    return uploadedFile;
  }

  throw new Error(
    response.failed_files[0]?.detail
    || 'No fue posible subir el documento de verificación.',
  );
}
