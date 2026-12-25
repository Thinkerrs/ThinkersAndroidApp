import { changeSelection, postRuns, marks } from '../src/postFormatting';
import { connectThinkerSocket } from '../src/socket';
import { io } from 'socket.io-client';
jest.mock('socket.io-client', () => ({ io: jest.fn() }));
test('production chat uses the published origin and supports fallback without dropping authentication', () => {
  connectThinkerSocket('session', 'member');
  expect(io).toHaveBeenCalledWith(
    'https://api.thinkersocial.com',
    expect.objectContaining({
      extraHeaders: { Origin: 'https://thinkersocial.com' },
      auth: { token: 'session' },
      query: { userId: 'member' },
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      reconnection: true,
    }),
  );
});
test.each(marks)(
  '%s wraps selected text and toggles off without changing adjacent content',
  (_name, _icon, marker) => {
    const value = 'Hello world!';
    const first = changeSelection(value, { start: 6, end: 11 }, marker);
    expect(first.value).toBe('Hello ' + marker + 'world' + marker + '!');
    expect(changeSelection(first.value, first.range, marker)).toEqual({
      value,
      range: { start: 6, end: 11 },
    });
    expect(postRuns(first.value)[1]).toEqual({
      text: 'world',
      marks: [marker],
    });
  },
);
test('a collapsed caret remains between new markers and emoji replaces only the selection', () => {
  const at = changeSelection('abc', { start: 1, end: 1 }, '**');
  expect(at).toEqual({ value: 'a****bc', range: { start: 3, end: 3 } });
  expect(changeSelection(at.value, at.range, '😊', true)).toEqual({
    value: 'a**😊**bc',
    range: { start: 5, end: 5 },
  });
});
test('nested formatting, unmatched symbols, ordinary underscores and URL paths remain readable', () => {
  const rows = postRuns(
    '**a __word__** in data_set_one and https://example.com/a_b_c. A *literal',
  );
  expect(rows.map(r => r.text).join('')).toBe(
    'a word in data_set_one and https://example.com/a_b_c. A *literal',
  );
  expect(rows.find(r => r.text === 'word')?.marks).toEqual(['**', '__']);
  expect(rows.find(r => r.url)?.url).toBe('https://example.com/a_b_c');
});
test('ending italic inside bold keeps both styles and no visible delimiters', () => {
  const runs = postRuns('**Community garden *walk***');
  expect(runs).toEqual([
    { text: 'Community garden ', marks: ['**'] },
    { text: 'walk', marks: ['**', '*'] },
  ]);
  expect(
    postRuns('*New **idea***')
      .map(r => r.text)
      .join(''),
  ).toBe('New idea');
});
test('pressing the same tool at the end of typed text exits the format', () => {
  const value = '**hello**';
  expect(changeSelection(value, { start: 7, end: 7 }, '**')).toEqual({
    value,
    range: { start: 9, end: 9 },
  });
  expect(changeSelection(value, { start: 7, end: 7 }, '*').value).toBe(
    '**hello****',
  );
});
test('underline preserves underscores within a URL and a following plain link', () => {
  const url = 'https://example.org/cool_street_map';
  expect(
    postRuns('__' + url + '__ and ' + url)
      .filter(r => r.url)
      .map(r => r.url),
  ).toEqual([url, url]);
});
