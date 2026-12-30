// Affichage des réponses de l'assistant : petit sous-ensemble de Markdown
// (paragraphes, listes, tableaux, **gras**, _italique_, `code`), sans HTML injecté.
import React from 'react'

function inline(text, keyBase) {
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`|(?<![\w])_[^_]+_(?![\w]))/g)
  return parts.filter(Boolean).map((p, i) => {
    const key = `${keyBase}-${i}`
    if (p.startsWith('**') && p.endsWith('**')) return <strong key={key} className="font-bold text-foreground">{p.slice(2, -2)}</strong>
    if (p.startsWith('`') && p.endsWith('`')) return <code key={key} className="px-1 rounded bg-[hsl(var(--muted))] text-[0.85em]">{p.slice(1, -1)}</code>
    if (p.length > 2 && p.startsWith('_') && p.endsWith('_')) return <em key={key} className="text-muted-foreground">{p.slice(1, -1)}</em>
    return <React.Fragment key={key}>{p}</React.Fragment>
  })
}

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
const isSeparator = (line) => /^\s*\|?\s*:?-{2,}/.test(line)

export default function RichText({ text }) {
  const lines = String(text || '').replace(/\r/g, '').split('\n')
  const blocks = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    if (line.trim().startsWith('|')) {
      const rows = []
      while (i < lines.length && lines[i].trim().startsWith('|')) { if (!isSeparator(lines[i])) rows.push(cells(lines[i])); i++ }
      const [head, ...body] = rows
      blocks.push(
        <div key={blocks.length} className="overflow-x-auto -mx-1 px-1">
          <table className="w-full text-xs border-collapse my-1">
            <thead><tr>{head.map((c, k) => <th key={k} className="text-left font-bold px-2 py-1.5 border-b border-border whitespace-nowrap">{inline(c, `h${k}`)}</th>)}</tr></thead>
            <tbody>{body.map((r, n) => <tr key={n} className="border-b border-[hsl(var(--border)/0.5)]">{r.map((c, k) => <td key={k} className="px-2 py-1.5 align-top">{inline(c, `c${n}-${k}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      )
      continue
    }
    const bullet = /^\s*([-*•]|\d+[.)])\s+/
    if (bullet.test(line)) {
      const ordered = /^\s*\d/.test(line)
      const items = []
      while (i < lines.length && bullet.test(lines[i])) { items.push(lines[i].replace(bullet, '')); i++ }
      const List = ordered ? 'ol' : 'ul'
      blocks.push(
        <List key={blocks.length} className={`${ordered ? 'list-decimal' : 'list-disc'} pl-5 space-y-0.5 my-1`}>
          {items.map((it, k) => <li key={k}>{inline(it, `l${blocks.length}-${k}`)}</li>)}
        </List>,
      )
      continue
    }
    if (/^#{1,6}\s/.test(line)) {
      blocks.push(<p key={blocks.length} className="font-bold text-foreground mt-2">{inline(line.replace(/^#+\s/, ''), `t${i}`)}</p>)
      i++
      continue
    }
    const para = []
    while (i < lines.length && lines[i].trim() && !lines[i].trim().startsWith('|') && !bullet.test(lines[i]) && !/^#{1,6}\s/.test(lines[i])) { para.push(lines[i]); i++ }
    blocks.push(
      <p key={blocks.length} className="my-1">
        {para.map((l, k) => <React.Fragment key={k}>{k > 0 && <br />}{inline(l, `p${blocks.length}-${k}`)}</React.Fragment>)}
      </p>,
    )
  }
  return <div className="text-sm leading-relaxed break-words">{blocks}</div>
}
