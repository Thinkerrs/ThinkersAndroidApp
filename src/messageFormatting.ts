import { changeSelection, postRuns } from './postFormatting';
import type { Range, StyleSpan } from './postFormatting';

export function activeFormats(text: string, range: Range) {
  const active: Record<string, StyleSpan> = {};
  postRuns(text, span => {
    if (range.start < span.start || range.end > span.end) return;
    if (span.marker === '***') {
      active['*'] = span;
      active['**'] = span;
    } else active[span.marker === '_' ? '*' : span.marker] = span;
  });
  return active;
}

// Keep selections inside their delimiters so that applying a second style
// or undoing the first one never affects the rest of a message.
export function applyStyle(
  text: string,
  range: Range,
  token: string,
  span?: StyleSpan,
) {
  if (!span) return changeSelection(text, range, token);
  const { start, end, marker } = span;
  if (range.start === range.end && range.end === end) {
    const after = end + marker.length;
    return { value: text, range: { start: after, end: after } };
  }
  if (
    range.start !== range.end &&
    (range.start > start || range.end < end) &&
    marker !== '***'
  ) {
    const left = text.slice(start, range.start),
      right = text.slice(range.end, end);
    const prefix =
      text.slice(0, start - marker.length) +
      (left ? marker + left + marker : '');
    const suffix =
      (right ? marker + right + marker : '') + text.slice(end + marker.length);
    const middle = text.slice(range.start, range.end);
    return {
      value: prefix + middle + suffix,
      range: { start: prefix.length, end: prefix.length + middle.length },
    };
  }
  const width = marker === '***' ? token.length : marker.length;
  return {
    value:
      text.slice(0, start - width) +
      text.slice(start, end) +
      text.slice(end + width),
    range: { start: range.start - width, end: range.end - width },
  };
}

export type PendingStyle = { at: number; markers: string[] };

// With no selection, wait for actual input before adding delimiters.
// Sending, moving the caret or switching recipients cannot send empty marks.
export function styleInsertion(
  previous: string,
  next: string,
  pending: PendingStyle,
  alreadyStarted = false,
) {
  const { at, markers } = pending;
  const end = at + next.length - previous.length;
  if (
    end <= at ||
    !next.startsWith(previous.slice(0, at)) ||
    !next.endsWith(previous.slice(at))
  )
    return;
  const open = markers.join('');
  const close = [...markers].reverse().join('');
  if (
    alreadyStarted &&
    next.startsWith(open, at) &&
    next.indexOf(close, at + open.length) >= 0
  )
    return;
  const cursor = end + open.length;
  return {
    value:
      next.slice(0, at) + open + next.slice(at, end) + close + next.slice(end),
    range: { start: cursor, end: cursor },
  };
}
