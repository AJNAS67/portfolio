import busboy from 'busboy';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import type { ApiRequest } from './http';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ParsedMultipartPayload {
  fields: Record<string, string>;
  file?: {
    filename: string;
    mimeType: string;
    buffer: Buffer;
  };
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.md', '.markdown', '.txt']);

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return '';
  return filename.slice(idx).toLowerCase();
}

export function parseMultipartRequest(
  req: ApiRequest,
): Promise<ParsedMultipartPayload> {
  return new Promise((resolve, reject) => {
    const fields: Record<string, string> = {};
    let uploadedFile: ParsedMultipartPayload['file'];
    let fileTruncated = false;
    let settled = false;

    const bb = busboy({
      headers: req.headers,
      limits: {
        files: 1,
        fileSize: MAX_UPLOAD_BYTES,
        fields: 12,
        fieldSize: 512 * 1024,
      },
    });

    bb.on('field', (name, value) => {
      fields[name] = value;
    });

    bb.on('file', (_fieldname, stream, info) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
      });
      stream.on('limit', () => {
        fileTruncated = true;
      });
      stream.on('end', () => {
        uploadedFile = {
          filename: info.filename || 'upload',
          mimeType: info.mimeType || 'application/octet-stream',
          buffer: Buffer.concat(chunks),
        };
      });
    });

    bb.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error('Failed to parse multipart form data.'));
    });

    bb.on('close', () => {
      if (settled) return;
      settled = true;
      if (fileTruncated) {
        reject(new Error('Uploaded file exceeds the 5 MB size limit.'));
        return;
      }
      resolve({ fields, file: uploadedFile });
    });

    req.pipe(bb);
  });
}

export async function extractDocumentText(
  buffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<string> {
  const ext = getFileExtension(filename);
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file extension "${ext || 'unknown'}". Allowed formats: .pdf, .docx, .md, .txt`,
    );
  }

  if (ext === '.txt' || ext === '.md' || ext === '.markdown') {
    return buffer.toString('utf8');
  }

  if (ext === '.docx' || mimeType.includes('wordprocessingml')) {
    const result = await mammoth.extractRawText({ buffer });
    return result.value || '';
  }

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    const result = await extractText(new Uint8Array(buffer), {
      mergePages: false,
    });
    return Array.isArray(result.text) ? result.text.join('\n\n') : String(result.text || '');
  }

  throw new Error('Unsupported document type.');
}
