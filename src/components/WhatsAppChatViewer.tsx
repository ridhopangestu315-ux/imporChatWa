import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Search,
  X,
  ChevronUp,
  ChevronDown,
  ArrowUpToLine,
  ArrowDownToLine,
  MessageSquareText,
  FileArchive,
  ShieldCheck,
  User,
} from 'lucide-react';
import { groupMessagesByDate } from '../utils/whatsappParser';
import { isZipFile, loadWhatsAppZip } from '../utils/whatsappZipReader';
import type { ParsedChat } from '../types/chat';
import { MessageBubble } from './MessageBubble';

const INITIAL_WINDOW_SIZE = 400;
const CHUNK_STEP = 300;
const DIRECT_RENDER_THRESHOLD = 1000;

function pickDefaultOutgoingSender(senders: string[]): string {
  if (senders.length === 0) return '';
  const selfCandidate = senders.find((s) =>
    /^(you|anda|saya|me)$/i.test(s.trim())
  );
  if (selfCandidate) return selfCandidate;
  // In a 2-person chat, pick the second sender by default so both incoming & outgoing are visible
  if (senders.length >= 2) return senders[1];
  return '';
}

function formatChatTitle(fileName: string): string {
  return fileName
    .replace(/\.(zip|txt)$/i, '')
    .replace(/^WhatsApp Chat with\s+/i, '')
    .replace(/^Chat WhatsApp dengan\s+/i, '')
    .trim() || fileName;
}

export const WhatsAppChatViewer: React.FC = () => {
  const [parsedChat, setParsedChat] = useState<ParsedChat | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [matchedMediaCount, setMatchedMediaCount] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // Which sender appears as outgoing (green bubble, right side)
  const [outgoingSender, setOutgoingSender] = useState<string>('');

  // Search state
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(0);

  // Windowing state for large exports (> DIRECT_RENDER_THRESHOLD messages)
  const [windowRange, setWindowRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: INITIAL_WINDOW_SIZE,
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const pendingScrollTargetRef = useRef<'top' | 'bottom' | number | null>(null);
  const revokeMediaUrlsRef = useRef<(() => void) | null>(null);

  const totalMessages = parsedChat?.messages.length ?? 0;

  // Revoke any Blob URLs on unmount
  useEffect(() => {
    return () => {
      revokeMediaUrlsRef.current?.();
    };
  }, []);

  // Read .zip archive locally using JSZip.loadAsync(file)
  const loadFile = useCallback(async (file: File) => {
    setErrorMessage('');

    if (!isZipFile(file)) {
      setErrorMessage(
        'Format file tidak didukung. Mohon pilih file arsip WhatsApp berformat .zip.'
      );
      return;
    }

    setIsLoading(true);
    try {
      const result = await loadWhatsAppZip(file, file.name);

      // Release previous Blob object URLs before replacing state
      revokeMediaUrlsRef.current?.();
      revokeMediaUrlsRef.current = result.revokeObjectUrls;

      setParsedChat(result.parsedChat);
      // Prefer the conversation name from ZIP filename, or chat .txt filename if ZIP is generic
      const displayTitleSource =
        /^_chat\.txt$/i.test(result.chatTxtName) ? file.name : result.chatTxtName;
      setFileName(displayTitleSource);
      setMatchedMediaCount(result.matchedMediaCount);
      setOutgoingSender(pickDefaultOutgoingSender(result.parsedChat.senders));
      setSearchQuery('');
      setActiveMatchIdx(0);
      setIsSearchOpen(false);

      if (result.parsedChat.messages.length <= DIRECT_RENDER_THRESHOLD) {
        setWindowRange({ start: 0, end: result.parsedChat.messages.length });
      } else {
        setWindowRange({ start: 0, end: INITIAL_WINDOW_SIZE });
      }

      pendingScrollTargetRef.current = 'top';
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Gagal membaca file ZIP. Pastikan file merupakan arsip ZIP hasil Export Chat WhatsApp.';
      setErrorMessage(message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      loadFile(file);
    }
    // Allow re-importing the same file
    e.target.value = '';
  };

  const triggerImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.currentTarget === e.target) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      loadFile(file);
    }
  };

  // Search matches across ALL messages (preserves exact order)
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !parsedChat) return [];

    const indices: number[] = [];
    for (let i = 0; i < parsedChat.messages.length; i++) {
      const msg = parsedChat.messages[i];
      if (
        msg.content.toLowerCase().includes(q) ||
        (msg.sender && msg.sender.toLowerCase().includes(q))
      ) {
        indices.push(i);
      }
    }
    return indices;
  }, [parsedChat, searchQuery]);

  // Reset active match index when query changes
  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery]);

  const activeMessageId = useMemo(() => {
    if (!parsedChat || searchMatches.length === 0) return null;
    const msgIdx = searchMatches[activeMatchIdx];
    return parsedChat.messages[msgIdx]?.id ?? null;
  }, [parsedChat, searchMatches, activeMatchIdx]);

  // Ensure the active search match is inside the rendered window and scroll to it
  const jumpToMessageIndex = useCallback(
    (msgIndex: number) => {
      if (!parsedChat) return;
      const msg = parsedChat.messages[msgIndex];
      if (!msg) return;

      if (parsedChat.messages.length > DIRECT_RENDER_THRESHOLD) {
        if (msgIndex < windowRange.start || msgIndex >= windowRange.end) {
          const half = Math.floor(INITIAL_WINDOW_SIZE / 2);
          const start = Math.max(0, msgIndex - half);
          const end = Math.min(parsedChat.messages.length, start + INITIAL_WINDOW_SIZE);
          setWindowRange({ start, end });
        }
      }
      pendingScrollTargetRef.current = msg.id;
    },
    [parsedChat, windowRange.end, windowRange.start]
  );

  // Jump to active match whenever user navigates search results
  useEffect(() => {
    if (searchMatches.length > 0 && activeMatchIdx < searchMatches.length) {
      jumpToMessageIndex(searchMatches[activeMatchIdx]);
    }
  }, [activeMatchIdx, searchMatches, jumpToMessageIndex]);

  // Execute pending scroll after render
  useEffect(() => {
    const target = pendingScrollTargetRef.current;
    if (target === null) return;

    const container = chatScrollRef.current;
    if (!container) return;

    const rafId = requestAnimationFrame(() => {
      if (target === 'top') {
        container.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (target === 'bottom') {
        container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
      } else if (typeof target === 'number') {
        const el = container.querySelector(`[data-message-id="${target}"]`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
      pendingScrollTargetRef.current = null;
    });

    return () => cancelAnimationFrame(rafId);
  }, [parsedChat, windowRange, activeMessageId]);

  const scrollToEarliest = () => {
    if (!parsedChat || parsedChat.messages.length === 0) return;
    if (parsedChat.messages.length > DIRECT_RENDER_THRESHOLD && windowRange.start > 0) {
      setWindowRange({
        start: 0,
        end: Math.min(parsedChat.messages.length, INITIAL_WINDOW_SIZE),
      });
      pendingScrollTargetRef.current = 'top';
    } else {
      chatScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const scrollToLatest = () => {
    if (!parsedChat || parsedChat.messages.length === 0) return;
    if (
      parsedChat.messages.length > DIRECT_RENDER_THRESHOLD &&
      windowRange.end < parsedChat.messages.length
    ) {
      const end = parsedChat.messages.length;
      const start = Math.max(0, end - INITIAL_WINDOW_SIZE);
      setWindowRange({ start, end });
      pendingScrollTargetRef.current = 'bottom';
    } else {
      const container = chatScrollRef.current;
      if (container) {
        container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
      }
    }
  };

  const loadEarlierChunk = () => {
    const container = chatScrollRef.current;
    const prevScrollHeight = container?.scrollHeight ?? 0;

    setWindowRange((prev) => ({
      start: Math.max(0, prev.start - CHUNK_STEP),
      end: prev.end,
    }));

    // Keep visual scroll position steady after prepending messages
    requestAnimationFrame(() => {
      if (container) {
        const newScrollHeight = container.scrollHeight;
        container.scrollTop += newScrollHeight - prevScrollHeight;
      }
    });
  };

  const loadLaterChunk = () => {
    setWindowRange((prev) => ({
      start: prev.start,
      end: Math.min(totalMessages, prev.end + CHUNK_STEP),
    }));
  };

  const handleToggleSearch = () => {
    setIsSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => searchInputRef.current?.focus(), 40);
      } else {
        setSearchQuery('');
      }
      return next;
    });
  };

  const goToPrevMatch = () => {
    if (searchMatches.length === 0) return;
    setActiveMatchIdx((prev) => (prev - 1 + searchMatches.length) % searchMatches.length);
  };

  const goToNextMatch = () => {
    if (searchMatches.length === 0) return;
    setActiveMatchIdx((prev) => (prev + 1) % searchMatches.length);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) {
        goToPrevMatch();
      } else {
        goToNextMatch();
      }
    } else if (e.key === 'Escape') {
      setIsSearchOpen(false);
      setSearchQuery('');
    }
  };

  // Visible messages slice & date grouping
  const visibleMessages = useMemo(() => {
    if (!parsedChat) return [];
    if (parsedChat.messages.length <= DIRECT_RENDER_THRESHOLD) {
      return parsedChat.messages;
    }
    return parsedChat.messages.slice(windowRange.start, windowRange.end);
  }, [parsedChat, windowRange]);

  const dateGroups = useMemo(
    () => groupMessagesByDate(visibleMessages),
    [visibleMessages]
  );

  const hasEarlierMessages =
    totalMessages > DIRECT_RENDER_THRESHOLD && windowRange.start > 0;
  const hasLaterMessages =
    totalMessages > DIRECT_RENDER_THRESHOLD && windowRange.end < totalMessages;

  return (
    <div
      className={`wa-app ${isDragging ? 'wa-dragging' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden file input for local WhatsApp ZIP selection */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        onChange={handleFileChange}
        className="wa-file-input"
        aria-label="Pilih file arsip Export Chat WhatsApp (.zip)"
      />

      {/* Main WhatsApp Header */}
      <header className="wa-header">
        <div className="wa-header-left">
          <div className="wa-avatar" aria-hidden="true">
            <MessageSquareText size={22} />
          </div>
          <div className="wa-header-info">
            <h1 className="wa-chat-title">
              {fileName ? formatChatTitle(fileName) : 'WhatsApp Chat Viewer'}
            </h1>
            <p className="wa-chat-subtitle">
              {parsedChat ? (
                <>
                  <span>{totalMessages.toLocaleString('id-ID')} pesan terbaca</span>
                  {parsedChat.senders.length > 0 && (
                    <span> · {parsedChat.senders.length} pengirim</span>
                  )}
                  {matchedMediaCount > 0 && (
                    <span> · {matchedMediaCount.toLocaleString('id-ID')} media</span>
                  )}
                </>
              ) : (
                'Impor file .zip hasil Export Chat WhatsApp secara lokal'
              )}
            </p>
          </div>
        </div>

        <div className="wa-header-actions">
          {parsedChat && (
            <button
              type="button"
              className={`wa-icon-btn ${isSearchOpen ? 'wa-icon-btn-active' : ''}`}
              onClick={handleToggleSearch}
              title="Cari pesan"
              aria-label="Cari pesan"
            >
              <Search size={20} />
            </button>
          )}

          <button
            type="button"
            className="wa-import-btn"
            onClick={triggerImportClick}
            disabled={isLoading}
          >
            <Upload size={16} />
            <span>{isLoading ? 'Memproses...' : 'Import WhatsApp ZIP'}</span>
          </button>
        </div>
      </header>

      {/* Search Bar (Collapsible) */}
      {parsedChat && isSearchOpen && (
        <div className="wa-search-bar" role="search">
          <div className="wa-search-input-wrap">
            <Search size={16} className="wa-search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              className="wa-search-input"
              placeholder="Cari kata kunci atau nama pengirim..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              aria-label="Kata kunci pencarian pesan"
            />
            {searchQuery && (
              <button
                type="button"
                className="wa-search-clear"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Hapus pencarian"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="wa-search-controls">
            {searchQuery.trim() && (
              <span className="wa-search-count">
                {searchMatches.length > 0
                  ? `${activeMatchIdx + 1} / ${searchMatches.length}`
                  : '0 hasil'}
              </span>
            )}
            <button
              type="button"
              className="wa-search-nav-btn"
              onClick={goToPrevMatch}
              disabled={searchMatches.length === 0}
              title="Hasil sebelumnya (Shift+Enter)"
              aria-label="Hasil sebelumnya"
            >
              <ChevronUp size={18} />
            </button>
            <button
              type="button"
              className="wa-search-nav-btn"
              onClick={goToNextMatch}
              disabled={searchMatches.length === 0}
              title="Hasil berikutnya (Enter)"
              aria-label="Hasil berikutnya"
            >
              <ChevronDown size={18} />
            </button>
            <button
              type="button"
              className="wa-search-nav-btn"
              onClick={handleToggleSearch}
              title="Tutup pencarian"
              aria-label="Tutup pencarian"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      )}

      {/* Sub-toolbar: Outgoing sender switcher & quick jump controls */}
      {parsedChat && (
        <div className="wa-subbar">
          <div className="wa-subbar-left">
            {parsedChat.senders.length > 0 && (
              <label className="wa-sender-picker">
                <User size={14} aria-hidden="true" />
                <span className="wa-sender-picker-label">Pesan keluar:</span>
                <select
                  className="wa-sender-select"
                  value={outgoingSender}
                  onChange={(e) => setOutgoingSender(e.target.value)}
                  aria-label="Pilih pengirim untuk pesan keluar (bubble hijau kanan)"
                >
                  <option value="">Semua pesan masuk (kiri)</option>
                  {parsedChat.senders.map((sender) => (
                    <option key={sender} value={sender}>
                      {sender}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="wa-subbar-right">
            <button
              type="button"
              className="wa-jump-btn"
              onClick={scrollToEarliest}
              title="Ke pesan paling awal"
            >
              <ArrowUpToLine size={14} />
              <span>Awal</span>
            </button>
            <button
              type="button"
              className="wa-jump-btn"
              onClick={scrollToLatest}
              title="Ke pesan terbaru"
            >
              <ArrowDownToLine size={14} />
              <span>Terbaru</span>
            </button>
          </div>
        </div>
      )}

      {/* Error banner */}
      {errorMessage && (
        <div className="wa-error-banner" role="alert">
          <span>{errorMessage}</span>
          <button
            type="button"
            className="wa-error-close"
            onClick={() => setErrorMessage('')}
            aria-label="Tutup pesan kesalahan"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Chat Viewport with WhatsApp Wallpaper */}
      <main className="wa-chat-viewport" ref={chatScrollRef}>
        {!parsedChat ? (
          <div className="wa-empty-state">
            <div className="wa-empty-card">
              <div className="wa-empty-icon">
                <FileArchive size={36} />
              </div>
              <h2 className="wa-empty-title">Lihat Percakapan WhatsApp Anda</h2>
              <p className="wa-empty-desc">
                Pilih satu file <code>.zip</code> hasil Export Chat WhatsApp dari Android atau
                iOS. File percakapan dan media di dalamnya akan dibaca otomatis.
              </p>

              <button
                type="button"
                className="wa-primary-import-btn"
                onClick={triggerImportClick}
                disabled={isLoading}
              >
                <Upload size={18} />
                <span>{isLoading ? 'Membaca arsip ZIP...' : 'Import WhatsApp ZIP'}</span>
              </button>

              <p className="wa-drop-hint">
                atau seret &amp; lepas file <code>.zip</code> ke halaman ini
              </p>

              <div className="wa-privacy-note">
                <ShieldCheck size={16} aria-hidden="true" />
                <span>
                  Arsip ZIP dibuka 100% lokal di browser. File tidak pernah dikirim ke server
                  atau database.
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="wa-chat-container">
            {hasEarlierMessages && (
              <div className="wa-chunk-bar">
                <button
                  type="button"
                  className="wa-chunk-btn"
                  onClick={loadEarlierChunk}
                >
                  Muat pesan sebelumnya ({windowRange.start.toLocaleString('id-ID')} tersisa)
                </button>
              </div>
            )}

            {dateGroups.map((group, groupIdx) => (
              <section
                key={`${group.rawDate}-${groupIdx}`}
                className="wa-date-group"
                aria-label={group.rawDate || 'Pesan'}
              >
                {group.rawDate && (
                  <div className="wa-date-divider">
                    <span className="wa-date-pill">{group.rawDate}</span>
                  </div>
                )}

                {group.messages.map((msg, msgIdx) => {
                  const prevMsg = msgIdx > 0 ? group.messages[msgIdx - 1] : null;
                  const isOutgoing =
                    msg.sender !== null &&
                    outgoingSender !== '' &&
                    msg.sender === outgoingSender;

                  const isFirstInGroup =
                    !prevMsg ||
                    prevMsg.type === 'system' ||
                    prevMsg.sender !== msg.sender;

                  // Show sender name on incoming messages (first in consecutive run)
                  // Also show on outgoing only if user wants? In WhatsApp, incoming shows sender name.
                  const showSenderName =
                    msg.type !== 'system' && !isOutgoing && isFirstInGroup;

                  return (
                    <MessageBubble
                      key={msg.id}
                      message={msg}
                      isOutgoing={isOutgoing}
                      showSenderName={showSenderName}
                      isFirstInGroup={isFirstInGroup}
                      searchQuery={searchQuery}
                      isActiveSearchMatch={activeMessageId === msg.id}
                    />
                  );
                })}
              </section>
            ))}

            {hasLaterMessages && (
              <div className="wa-chunk-bar">
                <button
                  type="button"
                  className="wa-chunk-btn"
                  onClick={loadLaterChunk}
                >
                  Muat pesan berikutnya (
                  {(totalMessages - windowRange.end).toLocaleString('id-ID')} tersisa)
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Floating Scroll Buttons for quick navigation on mobile & desktop */}
      {parsedChat && (
        <div className="wa-fab-group" aria-label="Navigasi gulir percakapan">
          <button
            type="button"
            className="wa-fab"
            onClick={scrollToEarliest}
            title="Scroll ke pesan paling awal"
            aria-label="Scroll ke pesan paling awal"
          >
            <ArrowUpToLine size={18} />
          </button>
          <button
            type="button"
            className="wa-fab"
            onClick={scrollToLatest}
            title="Scroll ke pesan terbaru"
            aria-label="Scroll ke pesan terbaru"
          >
            <ArrowDownToLine size={18} />
          </button>
        </div>
      )}

      {/* Drag & drop overlay */}
      {isDragging && (
        <div className="wa-drop-overlay" aria-hidden="true">
          <div className="wa-drop-overlay-box">
            <Upload size={40} />
            <p>Lepaskan file arsip Export Chat WhatsApp (.zip) di sini</p>
          </div>
        </div>
      )}
    </div>
  );
};
