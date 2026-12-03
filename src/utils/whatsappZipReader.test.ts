import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isZipFile, loadWhatsAppZip } from './whatsappZipReader';

// Minimal 1x1 PNG bytes for realistic media attachment testing
const SAMPLE_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

describe('loadWhatsAppZip (JSZip integration)', () => {
  let createdUrlCounter = 0;
  const revokedUrls: string[] = [];

  beforeEach(() => {
    createdUrlCounter = 0;
    revokedUrls.length = 0;

    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      createdUrlCounter += 1;
      return `blob:mock-media-${createdUrlCounter}`;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
      revokedUrls.push(url);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates ZIP file extension and MIME types', () => {
    expect(isZipFile({ name: 'WhatsApp Chat with Budi.zip', type: 'application/zip' })).toBe(true);
    expect(isZipFile({ name: 'export.ZIP', type: '' })).toBe(true);
    expect(isZipFile({ name: 'chat.txt', type: 'text/plain' })).toBe(false);
    expect(isZipFile({ name: 'photo.jpg', type: 'image/jpeg' })).toBe(false);
  });

  it('reads an Android WhatsApp Export ZIP, prioritizes main chat TXT over other TXTs, and matches media', async () => {
    const zip = new JSZip();

    const androidChatTxt = [
      '12/05/23, 09.10 - Pesan dan panggilan terenkripsi secara end-to-end.',
      '12/05/23, 09.11 - Budi: Halo, ini foto acaranya!',
      '12/05/23, 09.12 - Budi: IMG-20230512-WA0001.png (file terlampir)',
      'Foto bersama di aula',
      '12/05/23, 09.15 - Siti: Keren! Ini dokumen catatan rapatnya ya:',
      '12/05/23, 09.16 - Siti: catatan-rapat.txt (file terlampir)',
      '12/05/23, 09.18 - Budi: <Media tidak disertakan>',
    ].join('\n');

    // Main Android chat file
    zip.file('WhatsApp Chat with Budi.txt', androidChatTxt);
    // Decoy attached .txt file inside the same ZIP
    zip.file('catatan-rapat.txt', 'Daftar hadir rapat bulanan\n1. Budi\n2. Siti\n');
    // Decoy readme.txt
    zip.file('notes/readme.txt', 'File catatan tambahan.');
    // Embedded media file
    zip.file('IMG-20230512-WA0001.png', SAMPLE_PNG_BYTES);

    const zipBuffer = await zip.generateAsync({ type: 'uint8array' });
    const result = await loadWhatsAppZip(zipBuffer, 'WhatsApp Chat with Budi.zip');

    expect(result.chatTxtName).toBe('WhatsApp Chat with Budi.txt');
    expect(result.parsedChat.format).toBe('android');
    expect(result.parsedChat.messages).toHaveLength(6);
    expect(result.matchedMediaCount).toBe(2);

    // Image attachment matched & original caption preserved verbatim
    const imgMsg = result.parsedChat.messages[2];
    expect(imgMsg.type).toBe('media');
    expect(imgMsg.content).toBe('IMG-20230512-WA0001.png (file terlampir)\nFoto bersama di aula');
    expect(imgMsg.mediaAttachment).toEqual({
      fileName: 'IMG-20230512-WA0001.png',
      url: 'blob:mock-media-1',
      mimeType: 'image/png',
      kind: 'image',
    });

    // Attached .txt document matched as document attachment (not mistaken for main chat!)
    const docMsg = result.parsedChat.messages[4];
    expect(docMsg.type).toBe('media');
    expect(docMsg.mediaAttachment).toMatchObject({
      fileName: 'catatan-rapat.txt',
      kind: 'document',
    });

    // Omitted media stays placeholder without mediaAttachment
    const omittedMsg = result.parsedChat.messages[5];
    expect(omittedMsg.type).toBe('media');
    expect(omittedMsg.mediaAttachment).toBeUndefined();

    // Cleanup revokes object URLs
    result.revokeObjectUrls();
    expect(revokedUrls).toEqual(['blob:mock-media-1', 'blob:mock-media-2']);
  });

  it('reads an iOS WhatsApp Export ZIP with _chat.txt, __MACOSX metadata, and <attached: ...> media', async () => {
    const zip = new JSZip();

    const iosChatTxt = [
      '\ufeff[15/06/24, 14.20.01] \u200ePesan dan panggilan terenkripsi secara end-to-end.',
      '[15/06/24, 14.21.10] Andi: \u200e<attached: 00000001-PHOTO-2024-06-15-14-21-10.jpg>',
      '[15/06/24, 14.22.00] Andi: \u200e<attached: 00000002-AUDIO-2024-06-15-14-22-00.opus>',
      '[15/06/24, 14.23.45] Rina: Makasih sudah dikirim!',
    ].join('\n');

    zip.file('_chat.txt', iosChatTxt);
    // macOS junk metadata that must be ignored
    zip.file('__MACOSX/._chat.txt', 'binary-appledouble-junk');
    zip.file('00000001-PHOTO-2024-06-15-14-21-10.jpg', SAMPLE_PNG_BYTES);
    zip.file('00000002-AUDIO-2024-06-15-14-22-00.opus', new Uint8Array([1, 2, 3, 4]));

    const zipBuffer = await zip.generateAsync({ type: 'uint8array' });
    const result = await loadWhatsAppZip(zipBuffer, 'WhatsApp Chat - Andi.zip');

    expect(result.chatTxtName).toBe('_chat.txt');
    expect(result.parsedChat.format).toBe('ios');
    expect(result.parsedChat.messages).toHaveLength(4);
    expect(result.matchedMediaCount).toBe(2);

    expect(result.parsedChat.messages[1].mediaAttachment).toMatchObject({
      fileName: '00000001-PHOTO-2024-06-15-14-21-10.jpg',
      mimeType: 'image/jpeg',
      kind: 'image',
    });
    expect(result.parsedChat.messages[2].mediaAttachment).toMatchObject({
      fileName: '00000002-AUDIO-2024-06-15-14-22-00.opus',
      kind: 'audio',
    });
  });

  it('rejects non-ZIP files', async () => {
    const fakeTxtFile = new File(['12/05/23, 09.10 - Budi: Halo'], 'chat.txt', {
      type: 'text/plain',
    });

    await expect(loadWhatsAppZip(fakeTxtFile, fakeTxtFile.name)).rejects.toThrow(
      /berformat \.zip/i
    );
  });

  it('rejects corrupt/invalid ZIP archives with a clear error', async () => {
    const corruptBytes = new Uint8Array([0x00, 0x11, 0x22, 0x33, 0x44]);

    await expect(loadWhatsAppZip(corruptBytes, 'rusak.zip')).rejects.toThrow(
      /tidak valid atau rusak/i
    );
  });

  it('rejects ZIP archives that do not contain any .txt conversation file', async () => {
    const zip = new JSZip();
    zip.file('IMG-0001.png', SAMPLE_PNG_BYTES);
    const zipBuffer = await zip.generateAsync({ type: 'uint8array' });

    await expect(loadWhatsAppZip(zipBuffer, 'no-txt.zip')).rejects.toThrow(
      /File percakapan \(\.txt\) tidak ditemukan/i
    );
  });
});
