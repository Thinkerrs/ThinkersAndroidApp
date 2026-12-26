export const marks = [
  ['Bold', 'B', '**'],
  ['Italic', 'I', '*'],
  ['Underline', 'U', '__'],
  ['Superscript', 'x²', '^'],
  ['Subscript', 'x₂', '~'],
] as const;
export type Range = { start: number; end: number };

export function changeSelection(
  value: string,
  selection: Range,
  token: string,
  emoji = false,
) {
  const start = Math.max(0, Math.min(selection.start, value.length));
  const end = Math.min(value.length, Math.max(start, selection.end));
  const left = value.slice(0, start);
  const selected = value.slice(start, end);
  const right = value.slice(end);
  const n = token.length;
  if (emoji) {
    const at = start + n;
    return { value: left + token + right, range: { start: at, end: at } };
  }
  // Accept either the selected phrase or the entire marked token for undo.
  if (
    left.endsWith(token) &&
    right.startsWith(token) &&
    !(token === '*' && left.endsWith('**') && !left.endsWith('***'))
  ) {
    return {
      value: left.slice(0, -n) + selected + right.slice(n),
      range: { start: start - n, end: end - n },
    };
  }
  // Press the active format again after typing to leave its closing marker.
  if (start === end && right.startsWith(token) && !left.endsWith(token)) {
    const opener = left.lastIndexOf(token);
    const singleStar =
      token === '*' && left[opener - 1] === '*' && left[opener - 2] !== '*';
    if (opener >= 0 && !singleStar) {
      return { value, range: { start: start + n, end: end + n } };
    }
  }
  if (
    selected.length >= 2 * n &&
    selected.startsWith(token) &&
    selected.endsWith(token) &&
    !(token === '*' && selected.startsWith('**') && !selected.startsWith('***'))
  ) {
    return {
      value: left + selected.slice(n, -n) + right,
      range: { start, end: end - 2 * n },
    };
  }
  return {
    value: left + token + selected + token + right,
    range: { start: start + n, end: end + n },
  };
}

export type Run = { text: string; marks: string[]; url?: string };

// Parse the site's paired markers as native text. A URL is atomic, including
// underscores or tildes in paths. Never interpret a post as HTML.
export type StyleSpan = Range & { marker: string };
export function postRuns(source: string, onStyle?: (span: StyleSpan) => void) {
  const result: Run[] = [];
  function read(input: string, styles: string[], offset: number) {
    const pattern =
      /(?:https?:\/\/|www\.)[^\s<>"']+|\b(?:[a-z0-9-]{1,63}\.)+[a-z]{2,24}\b(?:\/[^\s<>"']*)?|\*\*\*[^*]+\*\*\*|\*\*[^*]+(?:\*[^*]+\*[^*]*)*\*\*|__(?:(?!__)[\s\S])+__|\*[^*]+(?:\*\*[^*]+\*\*[^*]*)*\*|\^[^^]+\^|~[^~]+~|_[^_]+_/gi;
    let cursor = 0;
    let match: RegExpExecArray | null;
    function raw(text: string) {
      if (text) result.push({ text, marks: styles });
    }
    while ((match = pattern.exec(input))) {
      const token = match[0];
      const i = match.index;
      const marker = token.startsWith('***')
        ? '***'
        : token.startsWith('**')
        ? '**'
        : token.startsWith('__')
        ? '__'
        : '*^~_'.includes(token[0])
        ? token[0]
        : '';
      if (marker) {
        if (
          marker === '_' &&
          (/[a-z0-9_]/i.test(input[i - 1] || '') ||
            /[a-z0-9_]/i.test(input[i + token.length] || ''))
        ) {
          pattern.lastIndex = i + marker.length;
          continue;
        }
        raw(input.slice(cursor, i));
        const inner = token.slice(marker.length, -marker.length);
        const start = offset + i + marker.length;
        onStyle?.({ marker, start, end: start + inner.length });
        if (styles.length < 5) read(inner, [...styles, marker], start);
        else raw(token);
        cursor = i + token.length;
      } else {
        if (i && /[@\w]/.test(input[i - 1])) continue;
        let url = token.replace(/[.,;:!?]+$/, '');
        if (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1);
        raw(input.slice(cursor, i));
        result.push({ text: url, url, marks: styles });
        cursor = i + url.length;
      }
    }
    raw(input.slice(cursor));
  }
  read(source, [], 0);
  return result;
}
