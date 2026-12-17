import Markdown from 'react-markdown'
import { Check, Copy } from 'lucide-react'
import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
export function CopyButton({ read, label = '复制' }: { read: () => string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(read())
      clearTimeout(timer.current)
      setCopied(true)
      timer.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }
  return (
    <button aria-label={label} title={label} onClick={copy}>
      {copied ? <Check /> : <Copy />}
    </button>
  )
}
function CodeBlock({ children }: { children?: ReactNode }) {
  const block = useRef<HTMLPreElement>(null)
  return (
    <div className="codeBlock">
      <CopyButton
        label="复制代码"
        read={() => block.current?.textContent?.replace(/\n$/, '') ?? ''}
      />
      <pre ref={block}>{children}</pre>
    </div>
  )
}
export const Answer = memo(function Answer({ text }: { text: string }) {
  if (!/(^|\n)(?:#{1,6} | *[-*+] | *\d+\. |>|\x60{3})|\*\*|\x60|\]\(/u.test(text))
    return <div>{text}</div>
  return (
    <div className="markdown">
      <Markdown
        skipHtml
        components={{
          pre: CodeBlock,
          img: ({ alt }) => <span>{alt || '图片'}</span>,
          a: ({ children, href }) => (
            <span>
              {children}
              {href ? ' (' + href + ')' : ''}
            </span>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
})
