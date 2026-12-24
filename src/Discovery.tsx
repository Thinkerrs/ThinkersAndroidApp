import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PostSheet } from './PostForms';
import { colors } from './theme';
import type { RemotePost } from './api';
import { areas } from './searchAreas';

export const sections = {
  blog: { title: 'Blogs / Articles', tabs: ['Blogs', 'Articles'] },
  video: { title: 'Thinkers Video', tabs: ['Videos', 'Smalls'] },
  media: { title: 'Photos / Audios', tabs: ['Photos', 'Audios'] },
};

const types: Record<string, string> = {
  Blogs: 'blog',
  Videos: 'video',
  Smalls: 'small',
  Photos: 'picture',
  Audios: 'audio',
  Documents: 'document',
};
export function contentKey(label: string) {
  return types[label] || 'all';
}

// Match the server's shortVideoDurationFilter for mixed or legacy results.
// A missing duration leaves classification to the server.
export function matchesContent(post: RemotePost, kind: string) {
  if (kind === 'all') return true;
  if (kind === 'blog') return post.type === 'Blog';
  if (kind === 'video' || kind === 'small') {
    if (post.contentType === 'small') return kind === 'small';
    if (post.contentType !== 'video') return false;
    const duration = post.videoDuration;
    if (typeof duration !== 'number') return true;
    return kind === 'small' ? duration > 0 && duration < 117 : duration >= 117;
  }
  return post.contentType === kind;
}

export function DiscoveryTabs({
  tabs,
  value,
  select,
}: {
  tabs: string[];
  value: string;
  select: (label: string) => void;
}) {
  return (
    <View style={s.tabs}>
      {tabs.map(tab => {
        const active = tab === value;
        const disabled = tab === 'Articles';
        return (
          <Pressable
            key={tab}
            onPress={() => select(tab)}
            disabled={disabled}
            accessibilityRole="tab"
            accessibilityLabel={tab}
            accessibilityState={{ selected: active, disabled }}
            style={[s.tab, active && s.active]}
          >
            <Text
              style={[s.label, active && s.activeText, disabled && s.disabled]}
            >
              {tab}
            </Text>
            {disabled && <Text style={s.soon}>Coming soon</Text>}
          </Pressable>
        );
      })}
    </View>
  );
}

export const initialFilters = { type: 'all', area: '', research: '' };
type Filters = typeof initialFilters;
export function PostFilters({
  filters,
  change,
}: {
  filters: Filters;
  change: (filters: Filters) => void;
}) {
  const [picker, setPicker] = useState<'area' | 'research'>();
  const area = areas.find(item => item.id === filters.area);
  const topic = area?.topics.find(item => item.id === filters.research);
  const options = picker === 'area' ? areas : area?.topics || [];
  const title = picker === 'area' ? 'Area of interest' : 'Area of research';
  const any = picker === 'area' ? 'All areas' : 'All research topics';
  function choose(id: string) {
    change(
      picker === 'area'
        ? { ...filters, area: id, research: '' }
        : { ...filters, research: id },
    );
    setPicker(undefined);
  }
  return (
    <>
      <View style={s.types}>
        {['All types', ...Object.keys(types)].map(label => {
          const type = contentKey(label);
          const active = filters.type === type;
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[s.type, active && s.active]}
              onPress={() => change({ ...filters, type })}
            >
              <Text style={[s.label, active && s.activeText]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        style={s.select}
        accessibilityRole="button"
        accessibilityLabel="Area of interest"
        onPress={() => setPicker('area')}
      >
        <Text style={s.text}>{area?.label || 'Area of interest'}</Text>
        <Text style={s.label}>⌄</Text>
      </Pressable>
      {area && (
        <Pressable
          style={s.select}
          accessibilityRole="button"
          accessibilityLabel="Area of research"
          onPress={() => setPicker('research')}
        >
          <Text style={s.text}>{topic?.label || 'Area of research'}</Text>
          <Text style={s.label}>⌄</Text>
        </Pressable>
      )}
      {topic && (
        <Text style={s.note}>
          Matching either the area or the research topic.
        </Text>
      )}
      {!!picker && (
        <PostSheet
          title={title}
          closeLabel="Close filter"
          onClose={() => setPicker(undefined)}
        >
          {[{ id: '', label: any }, ...options].map(item => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityState={{ selected: item.id === filters[picker] }}
              style={s.select}
              onPress={() => choose(item.id)}
            >
              <Text style={s.text}>{item.label}</Text>
              {item.id === filters[picker] && <Text style={s.label}>✓</Text>}
            </Pressable>
          ))}
        </PostSheet>
      )}
    </>
  );
}
const s = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tab: {
    flex: 1,
    minHeight: 52,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  type: {
    minHeight: 42,
    paddingHorizontal: 12,
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  active: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  activeText: { color: colors.surface },
  label: {
    fontSize: 14,
    color: colors.primaryDark,
    fontWeight: '700',
    textAlign: 'center',
  },
  disabled: { color: colors.text },
  soon: { fontSize: 12, color: colors.navy, textAlign: 'center' },
  note: { fontSize: 13, color: colors.navy, marginBottom: 10 },
  text: { flex: 1, fontSize: 15, color: colors.text },
  select: {
    flexDirection: 'row',
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    backgroundColor: colors.surface,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
