import React from 'react';
import { Text, View } from 'react-native';
import { act, create } from 'react-test-renderer';
import type { ReactTestRenderer } from 'react-test-renderer';
import {
  Viewport,
  WindowRows,
  makeViewport,
  useKeepRow,
  intersects,
  rangeFor,
} from '../src/WindowRows';
import { PostAttachment } from '../src/PostAttachment';
jest.mock('react-native-video', () => 'Video');
jest.mock('../src/mediaAccess', () => ({
  localPath: (uri: string) => uri,
  useMediaAccess: () => ({ uri: 'sample.mp4' }),
}));
function Item({ id, keep }: { id: string; keep: boolean }) {
  useKeepRow(keep);
  return <Text>{id}</Text>;
}

describe('Phase 5 list and playback boundaries', () => {
  let tree: ReactTestRenderer;
  afterEach(async () => {
    await act(async () => {
      tree?.unmount();
    });
  });
  test('a ten-page feed mounts the visible range with overscan and retains an open editor', async () => {
    const rows = Array.from({ length: 100 }, (_, i) => String(i));
    const view = makeViewport(0);
    view.height = 600;
    const list = (open: boolean) => (
      <Viewport.Provider value={view}>
        <WindowRows
          rows={rows}
          rowKey={id => id}
          estimate={200}
          render={id => <Item id={id} keep={open && id === '1'} />}
        />
      </Viewport.Provider>
    );
    await act(async () => {
      tree = create(list(true));
    });
    const mounted = () =>
      tree.root.findAllByType(Item).map(item => item.props.id);
    await act(async () =>
      tree.root
        .findAllByType(View)[0]
        .props.onLayout({ nativeEvent: { layout: { y: 0 } } }),
    );
    expect(mounted()).toEqual(['0', '1', '2', '3', '4', '5']);
    await act(async () => {
      view.offset = 19400;
      view.notify();
    });
    expect(mounted()).toContain('1');
    expect(mounted()).toContain('99');
    expect(mounted()).not.toContain('0');
    expect(mounted().length).toBeLessThan(12);
    await act(async () => {
      tree.update(list(false));
    });
    await act(async () => {
      view.offset = 9300;
      view.notify();
    });
    expect(mounted()).not.toContain('1');
    expect(mounted()).toContain('47');
    await act(async () => {
      view.offset = 0;
      view.notify();
    });
    expect(mounted()[0]).toBe('0');
  });
  test('variable heights and clipped viewport edges are respected', () => {
    expect(rangeFor([40, 150, 220, 470, 530, 900], 300, 90)).toEqual({
      first: 2,
      last: 5,
    });
    expect(intersects(32, 400, -10, 42)).toBe(false);
    expect(intersects(32, 400, 431, 100)).toBe(true);
    expect(intersects(32, 400, 432, 100)).toBe(false);
  });
  test.each(['mp4', 'mp3'])(
    'an offscreen %s decoder is released and never auto-resumes',
    async ext => {
      const view = makeViewport(0);
      view.height = 550;
      view.top = 50;
      let y = 100;
      const measureInWindow = (
        callback: (x: number, top: number, w: number, h: number) => void,
      ) => callback(0, y, 320, 200);
      await act(async () => {
        tree = create(
          <Viewport.Provider value={view}>
            <PostAttachment
              token="temporary"
              file={{ filename: 'sample.' + ext }}
            />
          </Viewport.Provider>,
          { createNodeMock: () => ({ measureInWindow }) },
        );
      });
      const frame = tree.root.findByType(View);
      // The React Native Jest View implements measurement as a no-op.
      frame.props.ref.current = { measureInWindow };
      await act(async () => { frame.props.onLayout(); });
      const players = () =>
        tree.root.findAll(node => !!node.props.onPlaybackStateChanged);
      expect(players()).toHaveLength(1);
      await act(async () => {
        players()[0].props.onPlaybackStateChanged({ isPlaying: true });
        y = -200;
        view.notify();
      });
      expect(players()).toHaveLength(0);
      await act(async () => {
        y = 51;
        view.notify();
      });
      expect(players()[0].props.paused).toBe(true);
    },
  );
});
