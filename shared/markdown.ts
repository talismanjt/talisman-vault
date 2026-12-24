/** Remove non-prose blocks before deriving previews or reading body tag declarations. */
export function markdownProse(body: string, keepLines = false) {
  return body.replace(
    /%%[\s\S]*?(?:%%|(?![\s\S]))|<!--[\s\S]*?(?:-->|(?![\s\S]))|^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[ \t]*\r?$|(?![\s\S]))/gm,
    match => keepLines ? match.replace(/[^\r\n]/g, ' ') : '',
  )
}
