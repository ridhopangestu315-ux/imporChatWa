export type MessageType = 'text' | 'system' | 'media';

export type MediaKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'sticker'
  | 'gif'
  | 'document'
  | 'contact'
  | 'location'
  | 'generic';

export interface MediaAttachment {
  /** Original filename matched inside the ZIP archive */
  fileName: string;
  /** Object URL created from the ZIP entry Blob */
  url: string;
  /** Detected MIME type */
  mimeType: string;
  /** Media category for rendering */
  kind: MediaKind;
}

export interface ChatMessage {
  id: number;
  /** Exact date string as written in the exported .txt file */
  rawDate: string;
  /** Exact time string as written in the exported .txt file */
  rawTime: string;
  /** Sender display name, or null for system messages */
  sender: string | null;
  /** Exact original message text (multiline preserved, never modified) */
  content: string;
  /** Classification for rendering */
  type: MessageType;
  /** Media kind when type === 'media' */
  mediaKind?: MediaKind;
  /** Referenced attachment filename extracted from message text, if any */
  attachmentFileName?: string;
  /** Resolved media attachment from the WhatsApp ZIP archive, if found */
  mediaAttachment?: MediaAttachment;
}

export interface DateGroup {
  rawDate: string;
  messages: ChatMessage[];
}

export interface ParsedChat {
  messages: ChatMessage[];
  senders: string[];
  format: 'android' | 'ios' | 'mixed' | 'unknown';
}
