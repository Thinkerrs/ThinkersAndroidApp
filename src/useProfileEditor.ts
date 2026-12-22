import { useEffect, useRef, useState } from 'react';
import { getProfileTab, updateProfile } from './api';

type Fields = Record<string, unknown>;
type Section = {
  initial: Fields;
  draft: Fields;
};
type LoadState = 'loading' | 'error' | Section;

// The owner response includes registration fields. The Overview write schema
// accepts only these two editable fields.
function writableFields(tab: string, data: Fields): Fields {
  if (tab !== 'overview') return data;
  const { aboutUser, testimonials } = data;
  return { aboutUser, testimonials };
}

// An empty object or a collection of blank answers is a delete on the server.
function hasContent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasContent);
  if (typeof value !== 'object') return true;
  const obj = value as Fields;
  if ('query' in obj || 'capitalQuery' in obj) return hasContent(obj.ans);
  return Object.values(obj).some(hasContent);
}

function isDirty(section: LoadState | undefined): section is Section {
  return (
    !!section &&
    typeof section === 'object' &&
    JSON.stringify(section.draft) !== JSON.stringify(section.initial)
  );
}

// The editor is keyed by the authenticated user. Keep each tab's loaded
// snapshot and edits together so the tab name can never outpace its data.
export function useProfileEditor(token: string, userId: string) {
  const [activeTab, setActiveTab] = useState('overview');
  const [sections, setSections] = useState<Record<string, LoadState>>({});
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const current = sections[activeTab];
  const needsLoad = !current || current === 'loading';

  useEffect(() => {
    if (!needsLoad) return;
    let active = true;
    async function load() {
      try {
        const result = await getProfileTab(token, userId, activeTab);
        const fields = result?.data;
        if (
          result?.status !== 'success' ||
          result.tab !== activeTab ||
          result.isOwner !== true ||
          !fields ||
          typeof fields !== 'object' ||
          Array.isArray(fields) ||
          Object.keys(fields).length === 0 ||
          (fields.user_id != null && fields.user_id !== userId)
        ) {
          throw new Error('Invalid profile section');
        }
        if (active) {
          setSections(prev => ({
            ...prev,
            [activeTab]: { initial: fields, draft: fields },
          }));
        }
      } catch {
        if (active) setSections(prev => ({ ...prev, [activeTab]: 'error' }));
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [activeTab, needsLoad, token, userId]);

  function retry() {
    setSections(prev => ({ ...prev, [activeTab]: 'loading' }));
  }

  function edit(data: Fields) {
    if (pending.current) return;
    setSections(prev => {
      const section = prev[activeTab];
      if (!section || typeof section !== 'object') return prev;
      return { ...prev, [activeTab]: { ...section, draft: data } };
    });
  }

  const dirty = isDirty(current);
  const empty = dirty && !hasContent(writableFields(activeTab, current.draft));
  const canSave = dirty && !empty && !saving;

  async function save(): Promise<boolean> {
    if (!canSave || pending.current || !isDirty(current)) return false;
    pending.current = true;
    setSaving(true);
    try {
      const payload = writableFields(activeTab, current.draft);
      const result = await updateProfile(token, userId, activeTab, payload);
      if (result?.status !== 'success') {
        throw new Error(
          result?.message ||
            'Your changes were not confirmed. Please try again.',
        );
      }
      setSections(prev => ({
        ...prev,
        [activeTab]: { initial: current.draft, draft: current.draft },
      }));
      return true;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return {
    activeTab,
    setActiveTab,
    saving,
    save,
    canSave,
    edit,
    retry,
    empty,
    hasEdits: Object.values(sections).some(isDirty),
    loading: needsLoad,
    failed: current === 'error',
    data: typeof current === 'object' ? current.draft : undefined,
  };
}
