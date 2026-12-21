import React from 'react';
import { Paperclip } from 'lucide-react';
import MarkdownMessage from '../../../components/MarkdownMessage';
import CopyButton from '../../../components/CopyButton';
import { normalizeMessageAttachments } from '../../../utils/attachmentUtils';

// A single message. User text is shown verbatim (whitespace preserved); assistant
// replies render through the shared MarkdownMessage. Styling mirrors the agent
// chat bubbles (pages/Chat.jsx) so the two chat surfaces feel like one product.
export default function MessageBubble({ message }) {
  const isUser = message.role === 'user';
  const rawAttachments = message.attachments || message.files || message.metadata?.attachments || null;
  const { cleanText, attachments: normalizedAttachments } = isUser
    ? normalizeMessageAttachments(message.content, rawAttachments)
    : { cleanText: message.content, attachments: rawAttachments };
  const attachments = normalizedAttachments || [];

  return (
    <div className={`group flex animate-in fade-in duration-300 ${isUser ? 'justify-end' : ''}`}>
      <div
        className={`min-w-0 text-[15px] leading-relaxed
          ${isUser ? 'msg-user max-w-[85%] whitespace-pre-wrap' : 'msg-ai w-full'}`}
      >
        {isUser && Array.isArray(attachments) && attachments.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {attachments.map((att, attIdx) => {
              const name = att.filename || (typeof att === 'string' ? att : 'Attachment');
              const sizeStr = att.size_bytes
                ? att.size_bytes > 1024 * 1024
                  ? `${(att.size_bytes / (1024 * 1024)).toFixed(1)} MB`
                  : `${(att.size_bytes / 1024).toFixed(0)} KB`
                : null;
              return (
                <div
                  key={att.file_id || attIdx}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-3 py-1.5 text-xs font-medium text-text-primary border border-border backdrop-blur-xs"
                  title={att.file_id || name}
                >
                  <Paperclip size={13} className="shrink-0 text-text-muted" />
                  <span className="truncate max-w-[220px]">{name}</span>
                  {sizeStr && (
                    <span className="text-[10px] text-text-muted font-normal">({sizeStr})</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {cleanText ? (isUser ? cleanText : <MarkdownMessage content={cleanText} />) : null}
        {!isUser && cleanText && (
          <div className="msg-meta mt-1 -ml-1.5">
            <CopyButton text={cleanText} />
          </div>
        )}
      </div>
    </div>
  );
}
