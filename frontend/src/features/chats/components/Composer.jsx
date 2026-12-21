import React, { useRef, useState, useLayoutEffect, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Send, Paperclip, X, Loader2, AlertTriangle, Plus, Bot, Plug } from 'lucide-react';
import ComposerMenu from '../../../components/ComposerMenu';
import { apiUploadFile } from '../../../services/api';
import { useFileQuota } from '../../../hooks/useFileQuota';
import {
  MAX_FILES_PER_CHAT,
  QUOTA_EXHAUSTED_MESSAGE,
  CHAT_LIMIT_REACHED_MESSAGE,
  formatBatchUploadErrors,
  getUploadErrorMessage,
} from '../../../utils/fileQuotaUtils';

// Controlled auto-growing textarea + send button + file attachment support.
// Enter sends, Shift+Enter adds a newline. Value is owned by the page so
// EmptyState suggestions can prefill it.
export default function Composer({
  value,
  onChange,
  onSend,
  disabled,
  chatId = null,
  existingChatFileCount = 0,
}) {
  const navigate = useNavigate();
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const prevChatIdRef = useRef(chatId);
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const { isDailyQuotaExhausted } = useFileQuota();

  const totalChatFiles = existingChatFileCount + uploadedFiles.length;
  const isChatLimitReached = totalChatFiles >= MAX_FILES_PER_CHAT;
  const isAttachBlocked = isDailyQuotaExhausted || isChatLimitReached;

  useEffect(() => {
    if (prevChatIdRef.current !== chatId) {
      prevChatIdRef.current = chatId;
      setUploadedFiles([]);
      setUploadError(null);
    }
  }, [chatId]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  const handleAttachClick = () => {
    if (disabled || isUploading) return;
    if (isDailyQuotaExhausted) {
      setUploadError(QUOTA_EXHAUSTED_MESSAGE);
      return;
    }
    if (isChatLimitReached) {
      setUploadError(CHAT_LIMIT_REACHED_MESSAGE);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    if (isDailyQuotaExhausted) {
      setUploadError(QUOTA_EXHAUSTED_MESSAGE);
      if (e.target) e.target.value = '';
      return;
    }
    if (isChatLimitReached) {
      setUploadError(CHAT_LIMIT_REACHED_MESSAGE);
      if (e.target) e.target.value = '';
      return;
    }

    setUploadError(null);
    setIsUploading(true);
    try {
      const result = await apiUploadFile(files, { chatId });
      const payload = result?.data && !result?.files ? result.data : result;
      if (Array.isArray(payload?.files) && payload.files.length > 0) {
        setUploadedFiles((prev) => [...prev, ...payload.files]);
      }
      if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
        setUploadError(formatBatchUploadErrors(payload));
      }
    } catch (err) {
      setUploadError(getUploadErrorMessage(err));
    } finally {
      setIsUploading(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleRemoveFile = (index) => {
    setUploadedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const submit = () => {
    const text = value.trim();
    if ((!text && uploadedFiles.length === 0) || disabled || isUploading) return;
    const filesForThisMessage = [...uploadedFiles];
    setUploadedFiles([]);
    setUploadError(null);
    onSend(text, filesForThisMessage);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="shrink-0 px-4 pb-3 pt-1 sm:px-6">
      <div className="max-w-3xl mx-auto flex flex-col gap-2.5">
        {/* Pending attachments */}
        {uploadedFiles.length > 0 && (
          <div className="flex flex-wrap gap-2 px-1">
            {uploadedFiles.map((file, i) => {
              const name = file.filename || (typeof file === 'string' ? file : 'File Attached');
              const sizeStr = file.size_bytes
                ? file.size_bytes > 1024 * 1024
                  ? `${(file.size_bytes / (1024 * 1024)).toFixed(1)} MB`
                  : `${(file.size_bytes / 1024).toFixed(0)} KB`
                : null;
              return (
                <div
                  key={file.file_id || i}
                  className="flex items-center gap-2 bg-surface-subtle border border-border px-3 py-1.5 rounded-lg shadow-xs animate-in slide-in-from-bottom-2 duration-200"
                >
                  <Paperclip size={13} className="text-primary shrink-0" />
                  <span className="text-xs font-semibold text-text-primary truncate max-w-[200px]" title={file.file_id || name}>
                    {name}
                  </span>
                  {sizeStr && (
                    <span className="text-[10px] text-text-secondary font-normal">
                      ({sizeStr})
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveFile(i)}
                    className="text-text-secondary hover:text-red-500 transition-colors cursor-pointer"
                    title="Remove attachment"
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Uploading indicator */}
        {isUploading && (
          <div className="flex items-center gap-2 px-1">
            <div className="flex items-center gap-1.5 bg-surface-subtle border border-border px-3 py-1.5 rounded-lg shadow-xs">
              <Loader2 size={13} className="animate-spin text-primary shrink-0" />
              <span className="text-xs font-medium text-text-secondary">Uploading attachment…</span>
            </div>
          </div>
        )}

        {/* Upload error banner */}
        {uploadError && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg" role="alert">
            <span className="break-words">{uploadError}</span>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              className="text-red-400 hover:text-red-600 shrink-0 cursor-pointer"
              title="Dismiss"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* Quota / per-chat limit warning */}
        {(isDailyQuotaExhausted || isChatLimitReached) && (
          <div className="flex items-center gap-2 px-3 py-1.5 text-xs text-amber-600 bg-amber-500/10 border border-amber-500/30 rounded-lg">
            <AlertTriangle size={13} className="shrink-0 text-amber-500" />
            <span>
              {isDailyQuotaExhausted ? QUOTA_EXHAUSTED_MESSAGE : CHAT_LIMIT_REACHED_MESSAGE}
            </span>
          </div>
        )}

        {/* Disclaimer */}
        <p className="text-center text-[11px] text-text-muted font-normal px-2 select-none">
          Enter to send · Shift+Enter for a new line · Meridian – Nova can make mistakes. Verify important information.
        </p>

        <div className="composer flex items-end gap-2 p-2">
          <ComposerMenu
            items={[
              {
                label: 'Upload file',
                icon: Paperclip,
                hint: 'Ctrl+U',
                shortcut: true,
                title: isDailyQuotaExhausted ? QUOTA_EXHAUSTED_MESSAGE : isChatLimitReached ? CHAT_LIMIT_REACHED_MESSAGE : 'Attach file',
                onClick: handleAttachClick,
                disabled: disabled || isUploading || isAttachBlocked,
              },
              { label: 'My agents', icon: Bot, onClick: () => navigate('/catalog'), divider: true },
              { label: 'New agent', icon: Plus, onClick: () => navigate('/builder') },
              { label: 'Integrations', icon: Plug, onClick: () => navigate('/integrations') },
            ]}
          />
          <input
            type="file"
            multiple
            ref={fileInputRef}
            onChange={handleFileChange}
            className="hidden"
          />
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Send a message…"
            aria-label="Message"
            className="min-w-0 flex-1 resize-none max-h-[200px] border-none bg-transparent py-3 text-sm text-text-primary placeholder:text-text-muted outline-none custom-scrollbar"
          />
          <button
            onClick={submit}
            disabled={disabled || isUploading || (!value.trim() && uploadedFiles.length === 0)}
            className="send-orb"
            aria-label="Send"
            title="Send"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
