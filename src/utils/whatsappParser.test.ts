import { describe, expect, it } from 'vitest';
import { groupMessagesByDate, parseWhatsAppChat } from './whatsappParser';

describe('parseWhatsAppChat', () => {
  it('parses Android Indonesian 24h dot-time export with system, text, multiline, and media', () => {
    const sample = [
      '12/05/23, 08.15 - Pesan dan panggilan terenkripsi secara end-to-end. Tidak seorang pun di luar chat ini, termasuk WhatsApp, yang dapat membaca atau mendengarkannya.',
      '12/05/23, 08.16 - Budi: Pagi semua!',
      'Ini daftar belanja hari ini:',
      '- Kopi 2 bungkus',
      '- Gula 1 kg',
      '',
      'Jangan lupa jam 10:30 ya: kita kumpul.',
      '12/05/23, 08.18 - Siti: <Media tidak disertakan>',
      '12/05/23, 08.20 - Budi menambahkan Andi',
      '13/05/23, 09.05 - Andi: Siap mas Budi! 🙏🔥',
    ].join('\n');

    const result = parseWhatsAppChat(sample);

    expect(result.format).toBe('android');
    expect(result.messages).toHaveLength(5);
    expect(result.senders).toEqual(['Budi', 'Siti', 'Andi']);

    // System message 1
    expect(result.messages[0]).toMatchObject({
      rawDate: '12/05/23',
      rawTime: '08.15',
      sender: null,
      type: 'system',
    });

    // Multiline message preserved verbatim (including blank line and colons)
    expect(result.messages[1]).toMatchObject({
      rawDate: '12/05/23',
      rawTime: '08.16',
      sender: 'Budi',
      type: 'text',
      content:
        'Pagi semua!\nIni daftar belanja hari ini:\n- Kopi 2 bungkus\n- Gula 1 kg\n\nJangan lupa jam 10:30 ya: kita kumpul.',
    });

    // Media placeholder preserves exact raw text
    expect(result.messages[2]).toMatchObject({
      rawDate: '12/05/23',
      rawTime: '08.18',
      sender: 'Siti',
      type: 'media',
      mediaKind: 'generic',
      content: '<Media tidak disertakan>',
    });

    // System message 2 (group member added)
    expect(result.messages[3]).toMatchObject({
      rawDate: '12/05/23',
      rawTime: '08.20',
      sender: null,
      type: 'system',
      content: 'Budi menambahkan Andi',
    });

    // Emoji preserved verbatim
    expect(result.messages[4]).toMatchObject({
      rawDate: '13/05/23',
      rawTime: '09.05',
      sender: 'Andi',
      type: 'text',
      content: 'Siap mas Budi! 🙏🔥',
    });

    // Date grouping preserves exact rawDate and order
    const groups = groupMessagesByDate(result.messages);
    expect(groups).toHaveLength(2);
    expect(groups[0].rawDate).toBe('12/05/23');
    expect(groups[0].messages).toHaveLength(4);
    expect(groups[1].rawDate).toBe('13/05/23');
    expect(groups[1].messages).toHaveLength(1);
  });

  it('parses Android US 12-hour AM/PM format including narrow no-break space (\\u202f)', () => {
    const sample = [
      '5/12/23, 9:41\u202fAM - Alice: Hey! Link: https://example.com:8080/test',
      '5/12/23, 9:42 PM - Bob: <Media omitted>',
      '5/12/23, 10:05\u202fPM - Alice: IMG-20230512-WA0001.jpg (file attached)',
    ].join('\r\n');

    const result = parseWhatsAppChat(sample);

    expect(result.format).toBe('android');
    expect(result.messages).toHaveLength(3);
    expect(result.messages[0]).toMatchObject({
      rawDate: '5/12/23',
      rawTime: '9:41\u202fAM',
      sender: 'Alice',
      type: 'text',
      content: 'Hey! Link: https://example.com:8080/test',
    });
    expect(result.messages[1]).toMatchObject({
      rawDate: '5/12/23',
      rawTime: '9:42 PM',
      sender: 'Bob',
      type: 'media',
      mediaKind: 'generic',
      content: '<Media omitted>',
    });
    expect(result.messages[2]).toMatchObject({
      rawDate: '5/12/23',
      rawTime: '10:05\u202fPM',
      sender: 'Alice',
      type: 'media',
      mediaKind: 'image',
      content: 'IMG-20230512-WA0001.jpg (file attached)',
    });
  });

  it('parses iOS export format with brackets, seconds, and invisible LRM (\\u200e) marks', () => {
    const sample = [
      '\ufeff[12/05/23, 09.41.05] \u200ePesan dan panggilan terenkripsi secara end-to-end.',
      '[12/05/23, 09.42.10] \u200e+62 812-3456-7890: Halo, ini dari iOS!',
      '[12/05/23, 09.42.30] Rina: \u200egambar tidak disertakan',
      '[12/05/23, 09.43.00] Rina: \u200evideo tidak disertakan',
      '[12/05/23, 09.43.15] Rina: \u200estiker tidak disertakan',
      '[12/05/23, 09.44.00] Rina: Baris pertama\n  Baris kedua dengan spasi awal',
    ].join('\n') + '\n';

    const result = parseWhatsAppChat(sample);

    expect(result.format).toBe('ios');
    expect(result.messages).toHaveLength(6);
    expect(result.messages[0]).toMatchObject({
      rawDate: '12/05/23',
      rawTime: '09.41.05',
      sender: null,
      type: 'system',
    });
    expect(result.messages[1]).toMatchObject({
      sender: '+62 812-3456-7890',
      type: 'text',
      content: 'Halo, ini dari iOS!',
    });
    expect(result.messages[2]).toMatchObject({
      sender: 'Rina',
      type: 'media',
      mediaKind: 'image',
    });
    expect(result.messages[3]).toMatchObject({
      sender: 'Rina',
      type: 'media',
      mediaKind: 'video',
    });
    expect(result.messages[4]).toMatchObject({
      sender: 'Rina',
      type: 'media',
      mediaKind: 'sticker',
    });
    expect(result.messages[5]).toMatchObject({
      sender: 'Rina',
      type: 'text',
      content: 'Baris pertama\n  Baris kedua dengan spasi awal',
    });
  });

  it('parses iOS 12-hour AM/PM, ISO dates, and no-comma timestamps', () => {
    const sample = [
      '[2024-01-15, 8:05:12 AM] John: Good morning',
      '[15.01.2024 08:10:00] Jane: document omitted',
      '15/01/2024 08:15 - John: Contact card omitted',
    ].join('\n');

    const result = parseWhatsAppChat(sample);

    expect(result.format).toBe('mixed');
    expect(result.messages).toHaveLength(3);
    expect(result.messages[0]).toMatchObject({
      rawDate: '2024-01-15',
      rawTime: '8:05:12 AM',
      sender: 'John',
      type: 'text',
      content: 'Good morning',
    });
    expect(result.messages[1]).toMatchObject({
      rawDate: '15.01.2024',
      rawTime: '08:10:00',
      sender: 'Jane',
      type: 'media',
      mediaKind: 'document',
      content: 'document omitted',
    });
    expect(result.messages[2]).toMatchObject({
      rawDate: '15/01/2024',
      rawTime: '08:15',
      sender: 'John',
      type: 'media',
      mediaKind: 'contact',
      content: 'Contact card omitted',
    });
  });

  it('handles empty input gracefully', () => {
    const result = parseWhatsAppChat('');
    expect(result.messages).toEqual([]);
    expect(result.senders).toEqual([]);
    expect(result.format).toBe('unknown');
  });
});
