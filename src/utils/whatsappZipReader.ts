import JSZip from 'jszip';
import type { MediaAttachment, ParsedChat } from '../types/chat';
import {
  inferMediaKindFromFileName,
  parseWhatsAppChat,
} from './whatsappParser';

export interface LoadedWhatsAppZip {
  parsedChat: ParsedChat;
  /** Basename of the primary conversation .txt file found inside the ZIP */
  chatTxtName: string;
  /** Number of media files matched to messages in the chat */
  matchedMediaCount: number;
  /** Total non-chat files available inside the ZIP */
  totalMediaInZip: number;
  /** Call this when replacing or unmounting to release Blob object URLs */
  revokeObjectUrls: () => void;
}

const VALID_ZIP_MIME_TYPES = new Set([
  'application/zip',
  'application/x-zip-compressed',
  'multipart/x-zip',
  'application/x-zip',
]);

/**
 * Validate that the selected File is a ZIP archive before reading.
 */
export function isZipFile(file: Pick<File, 'name' | 'type'>): boolean {
  const lowerName = file.name.toLowerCase().trim();
  if (lowerName.endsWith('.zip')) return true;
  if (file.type && VALID_ZIP_MIME_TYPES.has(file.type.toLowerCase())) return true;
  return false;
}

/**
 * Ignore macOS archive metadata entries (__MACOSX/..., ._filename) and directories.
 */
function isIgnoredZipEntry(entry: JSZip.JSZipObject): boolean {
  if (entry.dir) return true;
  const normalized = entry.name.replace(/\\/g, '/');
  if (normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) {
    return true;
  }
  const baseName = getBaseName(normalized);
  if (baseName.startsWith('._')) {
    return true;
  }
  return false;
}

function getBaseName(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

function getDepth(path: string): number {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!normalized) return 0;
  return normalized.split('/').length - 1;
}

/**
 * Heuristic priority score for identifying the main WhatsApp chat .txt file
 * when a ZIP archive contains multiple .txt files (e.g., attached text documents).
 */
function scoreChatTxtCandidate(
  entryPath: string,
  parsed: ParsedChat
): number {
  if (parsed.messages.length === 0) return -1;

  const baseName = getBaseName(entryPath);
  const lowerBase = baseName.toLowerCase();
  const depth = getDepth(entryPath);

  let score = 0;

  // Standard iOS WhatsApp export filename
  if (lowerBase === '_chat.txt') {
    score += 10_000;
  }

  // Standard Android WhatsApp export filenames (EN, ID, ES, DE, FR, PT, etc.)
  if (
    /^whatsapp chat with /i.test(baseName) ||
    /^chat whatsapp dengan /i.test(baseName) ||
    /^chat de whatsapp con /i.test(baseName) ||
    /^whatsapp-chat mit /i.test(baseName) ||
    /^discussion whatsapp avec /i.test(baseName) ||
    /^conversa do whatsapp com /i.test(baseName)
  ) {
    score += 9_000;
  }

  // Generic chat keyword boost
  if (/whatsapp|chat/i.test(lowerBase)) {
    score += 1_000;
  }

  // Prefer shallower files (root of ZIP over nested folders)
  score += Math.max(0, 500 - depth * 150);

  // Strongly reward recognized Android/iOS timestamp format and message count
  if (parsed.format === 'android' || parsed.format === 'ios') {
    score += 2_000;
  } else if (parsed.format === 'mixed') {
    score += 1_000;
  }

  // Add message count contribution (capped so filename priority stays meaningful,
  // while still preferring a 500-message chat over a 1-line accidental match)
  score += Math.min(parsed.messages.length * 10, 5_000);

  return score;
}

function guessMimeType(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'bmp':
      return 'image/bmp';
    case 'heic':
      return 'image/heic';
    case 'mp4':
      return 'video/mp4';
    case 'mov':
      return 'video/quicktime';
    case 'webm':
      return 'video/webm';
    case '3gp':
      return 'video/3gpp';
    case 'mkv':
      return 'video/x-matroska';
    case 'opus':
      return 'audio/ogg; codecs=opus';
    case 'ogg':
      return 'audio/ogg';
    case 'mp3':
      return 'audio/mpeg';
    case 'm4a':
      return 'audio/mp4';
    case 'aac':
      return 'audio/aac';
    case 'wav':
      return 'audio/wav';
    case 'pdf':
      return 'application/pdf';
    case 'vcf':
      return 'text/vcard';
    case 'txt':
      return 'text/plain; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

/**
 * Load a WhatsApp Export ZIP archive using JSZip:
 * 1. Validate ZIP format & load archive via JSZip.loadAsync
 * 2. Find all .txt files & select the primary WhatsApp conversation file
 * 3. Read the primary .txt via file.async("text") & parse messages
 * 4. Locate media files in the ZIP & match them to message attachments
 */
export async function loadWhatsAppZip(
  file: File | Blob | ArrayBuffer | Uint8Array,
  fileNameHint?: string
): Promise<LoadedWhatsAppZip> {
  if (file instanceof File && !isZipFile(file)) {
    throw new Error(
      'Format file tidak didukung. Mohon pilih file arsip WhatsApp berformat .zip.'
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new Error(
      `File ZIP${fileNameHint ? ` "${fileNameHint}"` : ''} tidak valid atau rusak. Pastikan Anda memilih file ZIP asli hasil Export Chat WhatsApp.`
    );
  }

  const allEntries = Object.values(zip.files).filter((entry) => !isIgnoredZipEntry(entry));

  // Step 3: Find all .txt files in the ZIP
  const txtEntries = allEntries.filter((entry) =>
    entry.name.toLowerCase().endsWith('.txt')
  );

  if (txtEntries.length === 0) {
    throw new Error(
      'File percakapan (.txt) tidak ditemukan di dalam arsip ZIP. Pastikan Anda memilih file ZIP hasil Export Chat WhatsApp.'
    );
  }

  // Step 4 & 5: Read candidate .txt files and pick the primary conversation file
  let bestEntry: JSZip.JSZipObject | null = null;
  let bestParsed: ParsedChat | null = null;
  let bestScore = -1;

  for (const entry of txtEntries) {
    const content = await entry.async('text');
    const parsed = parseWhatsAppChat(content);
    const score = scoreChatTxtCandidate(entry.name, parsed);
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
      bestParsed = parsed;
    }
  }

  if (!bestEntry || !bestParsed || bestParsed.messages.length === 0) {
    throw new Error(
      'File percakapan WhatsApp yang valid tidak ditemukan di dalam arsip ZIP.'
    );
  }

  // Step 7: Index all other files in the ZIP as potential media attachments
  const mediaByLowerBase = new Map<string, JSZip.JSZipObject>();
  const mediaByLowerPath = new Map<string, JSZip.JSZipObject>();
  let totalMediaInZip = 0;

  for (const entry of allEntries) {
    if (entry.name === bestEntry.name) continue;
    totalMediaInZip++;
    const normalizedPath = entry.name.replace(/\\/g, '/').toLowerCase();
    const lowerBase = getBaseName(entry.name).toLowerCase();
    mediaByLowerPath.set(normalizedPath, entry);
    if (!mediaByLowerBase.has(lowerBase)) {
      mediaByLowerBase.set(lowerBase, entry);
    }
  }

  // Step 8: Match media files from ZIP to parsed chat messages
  const createdUrls: string[] = [];
  const resolvedCache = new Map<string, MediaAttachment>();
  let matchedMediaCount = 0;

  for (const msg of bestParsed.messages) {
    if (msg.type === 'system') continue;

    let candidateName = msg.attachmentFileName ?? null;

    // Fallback: if message text itself (first line, trimmed of bidi marks) is an exact filename in ZIP
    if (!candidateName) {
      const firstLine = (msg.content.split('\n')[0] ?? '')
        .replace(/^[\u200e\u200f\ufeff]+|[\u200e\u200f\ufeff]+$/g, '')
        .trim();
      if (firstLine && mediaByLowerBase.has(firstLine.toLowerCase())) {
        candidateName = firstLine;
      }
    }

    if (!candidateName) continue;

    const lookupKey = candidateName.replace(/\\/g, '/').toLowerCase();
    const baseKey = getBaseName(candidateName).toLowerCase();
    const zipEntry = mediaByLowerPath.get(lookupKey) ?? mediaByLowerBase.get(baseKey);

    if (!zipEntry) continue;

    let attachment = resolvedCache.get(zipEntry.name);
    if (!attachment) {
      const rawBlob = await zipEntry.async('blob');
      const baseName = getBaseName(zipEntry.name);
      const mimeType = guessMimeType(baseName);
      const typedBlob =
        rawBlob.type && rawBlob.type !== 'application/octet-stream'
          ? rawBlob
          : new Blob([rawBlob], { type: mimeType });
      const url = URL.createObjectURL(typedBlob);
      createdUrls.push(url);

      attachment = {
        fileName: baseName,
        url,
        mimeType,
        kind: inferMediaKindFromFileName(baseName),
      };
      resolvedCache.set(zipEntry.name, attachment);
    }

    msg.type = 'media';
    msg.mediaKind = attachment.kind;
    msg.attachmentFileName = attachment.fileName;
    msg.mediaAttachment = attachment;
    matchedMediaCount++;
  }

  const revokeObjectUrls = () => {
    for (const url of createdUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore revoke errors
      }
    }
    createdUrls.length = 0;
  };

  return {
    parsedChat: bestParsed,
    chatTxtName: getBaseName(bestEntry.name),
    matchedMediaCount,
    totalMediaInZip,
    revokeObjectUrls,
  };
}
