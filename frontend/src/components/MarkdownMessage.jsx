import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// Shared markdown renderer for agent chat and Nova chats. Replies are shown in
// full: nothing is clamped or truncated, tables scroll sideways inside the card
// instead of squeezing the column, and emoji are stripped so every reply reads
// the same way regardless of which model wrote it.

// Pictographs, dingbats, flags, variation selectors and joiners.
const EMOJI_RE =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{23FF}\u{1F1E6}-\u{1F1FF}\u{FE0E}\u{FE0F}\u{200D}\u{20E3}]/gu;

export function stripEmoji(text) {
  if (!text) return '';
  return String(text)
    .replace(EMOJI_RE, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/(\S) {2,}/g, '$1 ');
}

const components = {
  table: ({ node, ...props }) => (
    <div className="msg-table-wrap">
      <table className="msg-table" {...props} />
    </div>
  ),
  th: ({ node, ...props }) => <th {...props} />,
  td: ({ node, ...props }) => <td {...props} />,
  h1: ({ node, ...props }) => <h1 className="msg-h1" {...props} />,
  h2: ({ node, ...props }) => <h2 className="msg-h2" {...props} />,
  h3: ({ node, ...props }) => <h3 className="msg-h3" {...props} />,
  h4: ({ node, ...props }) => <h4 className="msg-h3" {...props} />,
  p: ({ node, ...props }) => <p className="mb-2.5 last:mb-0 leading-[1.65]" {...props} />,
  ul: ({ node, ...props }) => <ul className="list-disc pl-5 mb-2.5 space-y-1 marker:text-primary" {...props} />,
  ol: ({ node, ...props }) => <ol className="list-decimal pl-5 mb-2.5 space-y-1 marker:text-primary marker:font-semibold" {...props} />,
  blockquote: ({ node, ...props }) => <blockquote className="msg-quote" {...props} />,
  hr: () => <hr className="my-4 border-border" />,
  a: ({ node, ...props }) => <a className="text-primary font-semibold hover:underline" target="_blank" rel="noopener noreferrer" {...props} />,
  code: ({ node, inline, className, ...props }) =>
    inline || !/\n/.test(String(props.children ?? ''))
      ? <code className="bg-surface-muted text-primary px-1.5 py-0.5 rounded-md text-[13px] font-mono border border-border" {...props} />
      : <code className="msg-code" {...props} />,
};

export default function MarkdownMessage({ content }) {
  return (
    <div className="msg-md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {stripEmoji(content)}
      </ReactMarkdown>
    </div>
  );
}
