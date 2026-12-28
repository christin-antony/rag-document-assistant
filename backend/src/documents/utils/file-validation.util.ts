import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

export type SupportedFileType = 'pdf' | 'docx' | 'txt';

interface AllowedFileSpec {
  fileType: SupportedFileType;
  extensions: string[];
  mimeTypes: string[];
}

export const ALLOWED_FILE_SPECS: AllowedFileSpec[] = [
  {
    fileType: 'pdf',
    extensions: ['.pdf'],
    mimeTypes: ['application/pdf'],
  },
  {
    fileType: 'docx',
    extensions: ['.docx'],
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/octet-stream', // Some browsers/CLI clients send octet-stream for .docx
    ],
  },
  {
    fileType: 'txt',
    extensions: ['.txt'],
    mimeTypes: ['text/plain'],
  },
];

export function resolveSupportedFile(
  originalName: string,
  mimeType: string,
): { fileType: SupportedFileType; extension: string } {
  const ext = path.extname(originalName).toLowerCase();
  const normalizedMime = mimeType.toLowerCase().trim();

  const spec = ALLOWED_FILE_SPECS.find(
    (item) => item.extensions.includes(ext) && item.mimeTypes.includes(normalizedMime),
  );

  if (!spec) {
    throw new BadRequestException(
      'Unsupported file type. Only PDF (.pdf), DOCX (.docx), and TXT (.txt) files are allowed.',
    );
  }

  return { fileType: spec.fileType, extension: ext };
}

/**
 * Strips directory segments and control characters from client-supplied filenames.
 */
export function sanitizeOriginalFilename(rawName: string): string {
  const base = path.basename(rawName).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const safe = base.replace(/[<>:"/\\|?*]/g, '_');
  return safe.slice(0, 255) || 'document';
}

/**
 * Verifies file contents match the declared extension (magic-bytes check)
 * to block renamed binaries or spoofed MIME types.
 */
export async function verifyFileSignature(
  filePath: string,
  fileType: SupportedFileType,
): Promise<void> {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(512);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);

    if (bytesRead === 0) {
      throw new BadRequestException('Uploaded file is empty.');
    }

    const slice = buffer.subarray(0, bytesRead);

    if (fileType === 'pdf') {
      const header = slice.subarray(0, 5).toString('ascii');
      if (header !== '%PDF-') {
        throw new BadRequestException('Invalid PDF file signature.');
      }
      return;
    }

    if (fileType === 'docx') {
      // DOCX is a ZIP archive starting with PK\x03\x04 (or empty/spanned PK header)
      const isZip =
        slice.length >= 4 &&
        slice[0] === 0x50 &&
        slice[1] === 0x4b &&
        (slice[2] === 0x03 || slice[2] === 0x05 || slice[2] === 0x07);
      if (!isZip) {
        throw new BadRequestException('Invalid DOCX file signature.');
      }
      return;
    }

    if (fileType === 'txt') {
      // Reject binary content containing null bytes in the leading sample
      if (slice.includes(0x00)) {
        throw new BadRequestException('TXT file appears to contain binary data.');
      }
    }
  } finally {
    await handle.close();
  }
}

export async function safeUnlink(filePath: string, allowedBaseDir?: string): Promise<void> {
  try {
    const resolvedTarget = path.resolve(filePath);
    if (allowedBaseDir) {
      const resolvedBase = path.resolve(allowedBaseDir);
      if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
        return;
      }
    }
    await fs.promises.unlink(resolvedTarget);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== 'ENOENT') {
      throw err;
    }
  }
}
