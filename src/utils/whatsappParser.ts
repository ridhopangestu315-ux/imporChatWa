import type { ChatMessage, DateGroup, MediaKind, ParsedChat } from '../types/chat';

/**
 * Strip invisible Unicode directional/BOM control characters at the start/end
 * ONLY for matching headers or detecting media markers (never mutates original content).
 */
const BIDI_EDGE_RE = /^[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]+|[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]+$/g;
const LEADING_BIDI_RE = /^[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/;

/**
 * Date pattern:
 * - DD/MM/YY, DD/MM/YYYY, M/D/YY, MM/DD/YYYY
 * - DD.MM.YY, DD.MM.YYYY
 * - YYYY-MM-DD, DD-MM-YYYY, DD-MM-YY
 */
const DATE_PART = String.raw`(?:\d{1,4}[/.\-]\d{1,2}[/.\-]\d{2,4})`;

/**
 * Time pattern:
 * - HH:MM, H:MM, HH.MM, H.MM
 * - Optional seconds: :SS or .SS
 * - Optional 12-hour AM/PM (supports regular space, NBSP \u00a0, narrow NBSP \u202f, or dot variants like a.m./p.m.)
 */
const TIME_PART = String.raw`(?:\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:[\s\u00a0\u202f]*(?:[AaPp]\.?[Mm]\.?))?)`;

/**
 * iOS format:
 * [12/05/23, 09:41:05] Sender: Message
 * [12/05/2023, 09.41.05] Sender: Message
 * [5/12/23, 9:41:05 AM] Sender: Message
 * [12/05/23 09:41:05] Sender: Message
 */
const IOS_LINE_RE = new RegExp(
  `^\\[(${DATE_PART}),?[\\s\\u00a0\\u202f]+(${TIME_PART})\\][\\s\\u00a0\\u202f]+(.*)$`
);

/**
 * Android format:
 * 12/05/2023, 09:41 - Sender: Message
 * 12/05/23, 09.41 - Sender: Message
 * 5/12/23, 9:41 PM - Sender: Message
 * 12/05/2023 09:41 - Sender: Message
 */
const ANDROID_LINE_RE = new RegExp(
  `^(${DATE_PART}),?[\\s\\u00a0\\u202f]+(${TIME_PART})[\\s\\u00a0\\u202f]+[-–—][\\s\\u00a0\\u202f]+(.*)$`
);

/**
 * Extract an attached filename from WhatsApp Android/iOS attachment markers
 * without mutating the original message content.
 * Examples:
 * - "IMG-20240501-WA0001.jpg (file attached)"
 * - "DOC-20240501-WA0002.pdf (file terlampir)"
 * - "‎<attached: 00000012-PHOTO-2024-05-01-09-41-05.jpg>"
 * - "‎<terlampir: 00000012-VIDEO-2024-05-01-09-41-05.mp4>"
 */
export function extractAttachmentFileName(rawContent: string): string | null {
  const firstLine = rawContent.split('\n')[0] ?? '';
  const cleaned = firstLine.replace(BIDI_EDGE_RE, '').trim();
  if (!cleaned) return null;

  // iOS format: <attached: filename.ext> or <terlampir: filename.ext>
  const iosAttached = /^<(?:attached|terlampir|lampiran):\s*(.+?)>$/i.exec(cleaned);
  if (iosAttached && iosAttached[1]) {
    return iosAttached[1].replace(BIDI_EDGE_RE, '').trim();
  }

  // Android format: filename.ext (file attached) / (file terlampir) / (berkas terlampir)
  const androidAttached = /^(.+?)\s+\((?:file attached|file terlampir|berkas terlampir)\)$/i.exec(
    cleaned
  );
  if (androidAttached && androidAttached[1]) {
    return androidAttached[1].replace(BIDI_EDGE_RE, '').trim();
  }

  return null;
}

/**
 * Infer MediaKind from a filename extension or WhatsApp naming convention.
 */
export function inferMediaKindFromFileName(fileName: string): MediaKind {
  if (/\.(jpe?g|png|heic|bmp)$/i.test(fileName) || /IMG-|PHOTO-/i.test(fileName)) {
    return 'image';
  }
  if (/\.webp$/i.test(fileName)) {
    return /STK-|STICKER-/i.test(fileName) ? 'sticker' : 'image';
  }
  if (/\.gif$/i.test(fileName) || /GIF-/i.test(fileName)) {
    return 'gif';
  }
  if (/\.(mp4|mov|mkv|avi|3gp|webm)$/i.test(fileName) || /VID-|VIDEO-/i.test(fileName)) {
    return 'video';
  }
  if (/\.(opus|mp3|m4a|aac|ogg|wav)$/i.test(fileName) || /PTT-|AUD-|AUDIO-/i.test(fileName)) {
    return 'audio';
  }
  if (/STK-|STICKER-/i.test(fileName)) {
    return 'sticker';
  }
  if (/\.vcf$/i.test(fileName)) {
    return 'contact';
  }
  if (/\.(pdf|docx?|xlsx?|pptx?|txt|csv|zip|rar|7z)$/i.test(fileName) || /DOC-/i.test(fileName)) {
    return 'document';
  }
  return 'generic';
}

/**
 * Detect if a message body represents an omitted or attached media placeholder.
 */
export function detectMediaKind(rawContent: string): MediaKind | null {
  const attachmentName = extractAttachmentFileName(rawContent);
  if (attachmentName) {
    return inferMediaKindFromFileName(attachmentName);
  }

  const cleaned = rawContent.replace(BIDI_EDGE_RE, '').trim();
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();

  // Standard omitted media placeholders (Android & iOS, English & Indonesian)
  if (
    lower === '<media omitted>' ||
    lower === '<media tidak disertakan>' ||
    lower === 'media omitted' ||
    lower === 'media tidak disertakan'
  ) {
    return 'generic';
  }

  if (
    lower === 'image omitted' ||
    lower === 'gambar tidak disertakan' ||
    lower === 'foto tidak disertakan' ||
    lower === '<image omitted>'
  ) {
    return 'image';
  }

  if (
    lower === 'video omitted' ||
    lower === 'video tidak disertakan' ||
    lower === '<video omitted>'
  ) {
    return 'video';
  }

  if (
    lower === 'audio omitted' ||
    lower === 'audio tidak disertakan' ||
    lower === 'pesan suara tidak disertakan' ||
    lower === 'voice note omitted' ||
    lower === '<audio omitted>'
  ) {
    return 'audio';
  }

  if (
    lower === 'sticker omitted' ||
    lower === 'stiker tidak disertakan' ||
    lower === '<sticker omitted>'
  ) {
    return 'sticker';
  }

  if (
    lower === 'gif omitted' ||
    lower === 'gif tidak disertakan' ||
    lower === '<gif omitted>'
  ) {
    return 'gif';
  }

  if (
    lower === 'document omitted' ||
    lower === 'dokumen tidak disertakan' ||
    lower === '<document omitted>' ||
    /•\s*\d+\s*(page|pages|halaman)\s*document omitted$/i.test(cleaned)
  ) {
    return 'document';
  }

  if (
    lower === 'contact card omitted' ||
    lower === 'kartu kontak tidak disertakan' ||
    lower === 'kontak tidak disertakan'
  ) {
    return 'contact';
  }

  if (
    lower === 'location omitted' ||
    lower === 'lokasi tidak disertakan'
  ) {
    return 'location';
  }

  // Android / iOS "(file attached)" or "(file terlampir)" or "<attached: ...>"
  const attachedMatch =
    /\((file attached|file terlampir|berkas terlampir)\)\s*$/i.test(cleaned) ||
    /^<attached:\s*.+>$/i.test(cleaned);

  if (attachedMatch) {
    if (/\.(jpe?g|png|webp|heic|bmp)/i.test(cleaned) || /IMG-/i.test(cleaned)) {
      return 'image';
    }
    if (/\.(mp4|mov|mkv|avi|3gp)/i.test(cleaned) || /VID-/i.test(cleaned)) {
      return 'video';
    }
    if (/\.(opus|mp3|m4a|aac|ogg|wav)/i.test(cleaned) || /(PTT|AUD)-/i.test(cleaned)) {
      return 'audio';
    }
    if (/STK-/i.test(cleaned)) {
      return 'sticker';
    }
    if (/\.(gif)/i.test(cleaned)) {
      return 'gif';
    }
    if (/\.(vcf)/i.test(cleaned)) {
      return 'contact';
    }
    if (/\.(pdf|docx?|xlsx?|pptx?|txt|zip|rar)/i.test(cleaned) || /DOC-/i.test(cleaned)) {
      return 'document';
    }
    return 'generic';
  }

  return null;
}

/**
 * Known system message patterns that might accidentally contain ": "
 * (for example group subject/description changes or encryption notices).
 */
const SYSTEM_WITH_COLON_PATTERNS: RegExp[] = [
  /end-to-end/i,
  /enkripsi/i,
  /mengubah subjek/i,
  /changed the subject/i,
  /mengubah deskripsi/i,
  /changed the group description/i,
  /kode keamanan/i,
  /security code/i,
];

function splitSenderAndContent(rest: string): { sender: string | null; content: string } {
  const colonIdx = rest.indexOf(': ');

  if (colonIdx === -1) {
    // Check edge case: "Sender:" with empty content at end of line
    if (rest.endsWith(':') && rest.length > 1) {
      const candidateSender = rest.slice(0, -1).replace(BIDI_EDGE_RE, '').trim();
      if (candidateSender.length > 0 && candidateSender.length <= 80) {
        return { sender: candidateSender, content: '' };
      }
    }
    return { sender: null, content: rest };
  }

  const rawSender = rest.slice(0, colonIdx);
  const cleanedSender = rawSender.replace(BIDI_EDGE_RE, '').trim();
  const content = rest.slice(colonIdx + 2);

  // If sender portion is empty or clearly looks like a system sentence rather than a name
  if (!cleanedSender) {
    return { sender: null, content: rest };
  }

  if (SYSTEM_WITH_COLON_PATTERNS.some((re) => re.test(cleanedSender))) {
    return { sender: null, content: rest };
  }

  return { sender: cleanedSender, content };
}

/**
 * Parse a WhatsApp exported .txt file into structured messages
 * while preserving exact dates, timestamps, order, and original message text.
 */
export function parseWhatsAppChat(rawText: string): ParsedChat {
  if (!rawText) {
    return { messages: [], senders: [], format: 'unknown' };
  }

  // Normalize line endings only for line splitting
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');

  const messages: ChatMessage[] = [];
  const senderSet = new Set<string>();
  let androidCount = 0;
  let iosCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    // Strip leading BOM / bidi marks on a copy ONLY for header detection
    const probeLine = rawLine.replace(LEADING_BIDI_RE, '');

    const iosMatch = IOS_LINE_RE.exec(probeLine);
    const androidMatch = iosMatch ? null : ANDROID_LINE_RE.exec(probeLine);
    const match = iosMatch || androidMatch;

    if (match) {
      if (iosMatch) iosCount++;
      if (androidMatch) androidCount++;

      const rawDate = match[1];
      const rawTime = match[2];
      const rest = match[3];

      const { sender, content } = splitSenderAndContent(rest);

      if (sender === null) {
        messages.push({
          id: messages.length + 1,
          rawDate,
          rawTime,
          sender: null,
          content,
          type: 'system',
        });
      } else {
        senderSet.add(sender);
        const attachmentFileName = extractAttachmentFileName(content);
        const mediaKind = detectMediaKind(content);
        messages.push({
          id: messages.length + 1,
          rawDate,
          rawTime,
          sender,
          content,
          type: mediaKind ? 'media' : 'text',
          ...(mediaKind ? { mediaKind } : {}),
          ...(attachmentFileName ? { attachmentFileName } : {}),
        });
      }
    } else if (messages.length > 0) {
      // Multiline continuation: append exact line with newline, without altering content
      const prev = messages[messages.length - 1];
      prev.content = `${prev.content}\n${rawLine}`;

      // If previous message was initially classified as media (e.g. attached file with caption),
      // keep mediaKind only if it's still an attached-file style message; if it has caption lines,
      // keep type 'media' so both placeholder and exact caption text are displayed.
    } else if (probeLine.trim().length > 0) {
      // Non-empty leading text before any timestamped message (rare edge case)
      messages.push({
        id: messages.length + 1,
        rawDate: '',
        rawTime: '',
        sender: null,
        content: rawLine.replace(/^\ufeff/, ''),
        type: 'system',
      });
    }
  }

  // Trim a single trailing empty line if the file ended with a trailing newline
  // and that trailing newline got appended to the last message.
  if (messages.length > 0 && rawText.endsWith('\n')) {
    const last = messages[messages.length - 1];
    if (last.content.endsWith('\n')) {
      last.content = last.content.slice(0, -1);
    }
  }

  let format: ParsedChat['format'] = 'unknown';
  if (androidCount > 0 && iosCount === 0) format = 'android';
  else if (iosCount > 0 && androidCount === 0) format = 'ios';
  else if (androidCount > 0 && iosCount > 0) format = 'mixed';

  return {
    messages,
    senders: Array.from(senderSet),
    format,
  };
}

/**
 * Group messages by their exact rawDate string while preserving original order.
 */
export function groupMessagesByDate(messages: ChatMessage[]): DateGroup[] {
  const groups: DateGroup[] = [];

  for (const msg of messages) {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.rawDate === msg.rawDate) {
      lastGroup.messages.push(msg);
    } else {
      groups.push({
        rawDate: msg.rawDate,
        messages: [msg],
      });
    }
  }

  return groups;
}
