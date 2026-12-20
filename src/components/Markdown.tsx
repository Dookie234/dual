import { memo, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy } from 'lucide-react';
import { IconSwap } from './ui';
import { isLocalFile, fileUrl, openFile } from './FileViewer';
import { useStore } from '../store';

function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object' && 'props' in node) return textOf((node as { props: { children?: ReactNode } }).props.children);
  return '';
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="icon-btn press" aria-label={label} title={label}
      onClick={() => { navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400); }}
    >
      <IconSwap k={done ? 'ok' : 'copy'}>{done ? <Check /> : <Copy />}</IconSwap>
    </button>
  );
}

function Pre({ children }: { children?: ReactNode }) {
  const child = Array.isArray(children) ? children[0] : children;
  const cls: string = (child as { props?: { className?: string } })?.props?.className || '';
  const lang = /language-([\w-]+)/.exec(cls)?.[1] || '';
  return (
    <div className="codeblock">
      <div className="codeblock-head"><span>{lang || 'code'}</span><CopyButton text={textOf(children).replace(/\n$/, '')} label="Copy code" /></div>
      <pre>{children}</pre>
    </div>
  );
}

// Model output is untrusted: raw HTML is not rendered (react-markdown escapes it by default).
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  // links to files on the PC open in Dual's file viewer (null in a friend's chat: their files aren't here)
  const sid = useStore((s) => (s.friendActive ? null : s.activeId));
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }], [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          pre: Pre,
          a: ({ href, children }) => isLocalFile(href)
            ? <a href="#" className="file-link" onClick={(e) => { e.preventDefault(); openFile(sid, href!); }}>{children}</a>
            : <a href={href} target="_blank" rel="noreferrer">{children}</a>,
          img: ({ src, alt }) => typeof src === 'string' && isLocalFile(src) && sid
            ? <img src={fileUrl(sid, src)} alt={alt || ''} className="md-img" onClick={() => openFile(sid, src)} />
            : <img src={typeof src === 'string' ? src : undefined} alt={alt || ''} className="md-img" />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
