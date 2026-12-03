import React from 'react';
import {
  Image,
  Video,
  Mic,
  Smile,
  Film,
  FileText,
  Contact,
  MapPin,
  Paperclip,
  Download,
} from 'lucide-react';
import type { ChatMessage, MediaAttachment, MediaKind } from '../types/chat';
import { getSenderColor } from '../utils/senderColors';

interface MessageBubbleProps {
  message: ChatMessage;
  isOutgoing: boolean;
  showSenderName: boolean;
  isFirstInGroup: boolean;
  searchQuery: string;
  isActiveSearchMatch: boolean;
}

const MEDIA_LABELS: Record<MediaKind, string> = {
  image: 'Gambar tidak disertakan',
  video: 'Video tidak disertakan',
  audio: 'Audio tidak disertakan',
  sticker: 'Stiker tidak disertakan',
  gif: 'GIF tidak disertakan',
  document: 'Dokumen tidak disertakan',
  contact: 'Kartu kontak tidak disertakan',
  location: 'Lokasi tidak disertakan',
  generic: 'Media tidak disertakan',
};

function MediaIcon({ kind }: { kind: MediaKind }) {
  const props = { size: 18, className: 'wa-media-icon', 'aria-hidden': true as const };
  switch (kind) {
    case 'image':
      return <Image {...props} />;
    case 'video':
      return <Video {...props} />;
    case 'audio':
      return <Mic {...props} />;
    case 'sticker':
      return <Smile {...props} />;
    case 'gif':
      return <Film {...props} />;
    case 'document':
      return <FileText {...props} />;
    case 'contact':
      return <Contact {...props} />;
    case 'location':
      return <MapPin {...props} />;
    default:
      return <Paperclip {...props} />;
  }
}

function MediaAttachmentPreview({ attachment }: { attachment: MediaAttachment }) {
  if (
    attachment.kind === 'image' ||
    attachment.kind === 'gif' ||
    attachment.kind === 'sticker'
  ) {
    return (
      <a
        href={attachment.url}
        target="_blank"
        rel="noopener noreferrer"
        className="wa-media-link"
        title={`Buka ${attachment.fileName}`}
      >
        <img
          src={attachment.url}
          alt={attachment.fileName}
          loading="lazy"
          className={
            attachment.kind === 'sticker' ? 'wa-media-sticker' : 'wa-media-img'
          }
        />
      </a>
    );
  }

  if (attachment.kind === 'video') {
    return (
      <video
        src={attachment.url}
        controls
        preload="metadata"
        className="wa-media-video"
      />
    );
  }

  if (attachment.kind === 'audio') {
    return (
      <audio
        src={attachment.url}
        controls
        preload="metadata"
        className="wa-media-audio"
      />
    );
  }

  return (
    <a
      href={attachment.url}
      download={attachment.fileName}
      className="wa-media-doc-link"
    >
      <MediaIcon kind={attachment.kind} />
      <span className="wa-media-doc-name">{attachment.fileName}</span>
      <Download size={16} className="wa-media-doc-dl" aria-hidden="true" />
    </a>
  );
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Renders message text verbatim, only wrapping matching search terms in <mark>.
 * Never alters original message text.
 */
function HighlightedText({
  text,
  query,
  isActiveMatch,
}: {
  text: string;
  query: string;
  isActiveMatch: boolean;
}) {
  const trimmed = query.trim();
  if (!trimmed) {
    return <>{text}</>;
  }

  const regex = new RegExp(`(${escapeRegExp(trimmed)})`, 'gi');
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark
            key={idx}
            className={isActiveMatch ? 'wa-highlight wa-highlight-active' : 'wa-highlight'}
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

export const MessageBubble: React.FC<MessageBubbleProps> = React.memo(
  ({
    message,
    isOutgoing,
    showSenderName,
    isFirstInGroup,
    searchQuery,
    isActiveSearchMatch,
  }) => {
    if (message.type === 'system') {
      return (
        <div
          className={`wa-system-row ${isActiveSearchMatch ? 'wa-row-active-match' : ''}`}
          data-message-id={message.id}
        >
          <div className="wa-system-pill">
            <span className="wa-system-text">
              <HighlightedText
                text={message.content}
                query={searchQuery}
                isActiveMatch={isActiveSearchMatch}
              />
            </span>
            {message.rawTime && (
              <span className="wa-system-time">{message.rawTime}</span>
            )}
          </div>
        </div>
      );
    }

    const mediaKind: MediaKind = message.mediaKind ?? 'generic';

    return (
      <div
        className={`wa-msg-row ${isOutgoing ? 'wa-msg-out' : 'wa-msg-in'} ${
          isFirstInGroup ? 'wa-msg-first' : 'wa-msg-cont'
        } ${isActiveSearchMatch ? 'wa-row-active-match' : ''}`}
        data-message-id={message.id}
      >
        <div className={`wa-bubble ${isOutgoing ? 'wa-bubble-out' : 'wa-bubble-in'}`}>
          {isFirstInGroup && (
            <span
              className={`wa-tail ${isOutgoing ? 'wa-tail-out' : 'wa-tail-in'}`}
              aria-hidden="true"
            />
          )}

          {showSenderName && message.sender && (
            <div
              className="wa-sender-name"
              style={{ color: getSenderColor(message.sender) }}
            >
              <HighlightedText
                text={message.sender}
                query={searchQuery}
                isActiveMatch={isActiveSearchMatch}
              />
            </div>
          )}

          {message.type === 'media' ? (
            message.mediaAttachment ? (
              <div className="wa-media-attached">
                <MediaAttachmentPreview attachment={message.mediaAttachment} />
                <div className="wa-media-raw">
                  <HighlightedText
                    text={message.content}
                    query={searchQuery}
                    isActiveMatch={isActiveSearchMatch}
                  />
                </div>
              </div>
            ) : (
              <div className="wa-media-placeholder">
                <div className="wa-media-header">
                  <MediaIcon kind={mediaKind} />
                  <span className="wa-media-label">{MEDIA_LABELS[mediaKind]}</span>
                </div>
                <div className="wa-media-raw">
                  <HighlightedText
                    text={message.content}
                    query={searchQuery}
                    isActiveMatch={isActiveSearchMatch}
                  />
                </div>
              </div>
            )
          ) : (
            <div className="wa-msg-text">
              <HighlightedText
                text={message.content}
                query={searchQuery}
                isActiveMatch={isActiveSearchMatch}
              />
            </div>
          )}

          <div className="wa-msg-meta">
            <span className="wa-msg-time">{message.rawTime}</span>
          </div>
        </div>
      </div>
    );
  }
);

MessageBubble.displayName = 'MessageBubble';
