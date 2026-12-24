import React, { useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { TextInputProps } from 'react-native';
import { PostSheet, Submit, useSubmission } from './PostForms';
import { colors } from './theme';
import { sendCode, verifyCode } from './accountApi';
import type { Challenge } from './accountApi';

export type Task = ReturnType<typeof useSubmission>;
export const documents = {
  'Terms & Conditions': 'termsAndConditions',
  Privacy: 'privacyPolicy',
  Help: 'userGuide',
  'Platform rules': 'platformRules',
  Cookies: 'cookiePolicy',
  'About us': 'aboutUs',
};
export type DocumentName = keyof typeof documents;
export async function openDocument(name: DocumentName) {
  // The public site serves these pages independently of the API host.
  const uri = 'https://thinkersocial.com/assets/' + documents[name] + '.html';
  try {
    await Linking.openURL(uri);
  } catch {
    Alert.alert(
      'Could not open ' + name,
      'Check your browser and connection, then try again.',
    );
  }
}
export function Action({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      style={s.action}
      onPress={onPress}
    >
      <Text style={s.link}>{label}</Text>
    </Pressable>
  );
}
export function ErrorNote({ message }: { message: string }) {
  return message ? (
    <Text accessibilityRole="alert" style={s.error}>
      {message}
    </Text>
  ) : null;
}
export function Input({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={s.inputGroup}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCorrect={false}
        autoCapitalize="none"
        placeholder={label}
        placeholderTextColor={colors.muted}
        style={s.input}
        {...props}
      />
    </View>
  );
}
type Choice = { id: string; label: string };
export function Picker({
  label,
  value,
  options,
  change,
  disabled,
}: {
  label: string;
  value: string;
  options: Choice[];
  change: (id: string) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find(item => item.id === value)?.label;
  return (
    <View style={s.inputGroup}>
      <Text style={s.label}>{label}</Text>
      <Pressable
        disabled={disabled}
        style={[s.input, s.row]}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: current || 'Optional' }}
        onPress={() => setOpen(true)}
      >
        <Text style={[s.body, s.grow]}>{current || 'Select (optional)'}</Text>
        <Text style={s.link}>⌄</Text>
      </Pressable>
      {open && (
        <PostSheet
          title={label}
          closeLabel={'Close ' + label}
          onClose={() => setOpen(false)}
        >
          {[{ id: '', label: 'None' }, ...options].map(option => (
            <Pressable
              key={option.id}
              accessibilityRole="button"
              accessibilityLabel={option.label}
              accessibilityState={{ selected: option.id === value }}
              style={[s.row, s.choice]}
              onPress={() => {
                setOpen(false);
                change(option.id);
              }}
            >
              <Text style={[s.body, s.grow]}>{option.label}</Text>
              {option.id === value && <Text style={s.link}>✓</Text>}
            </Pressable>
          ))}
        </PostSheet>
      )}
    </View>
  );
}

export function PhoneFields({
  countryCode,
  phone,
  onCode,
  onNumber,
  busy,
}: {
  countryCode: string;
  phone: string;
  onCode: (v: string) => void;
  onNumber: (v: string) => void;
  busy: boolean;
}) {
  return (
    <View style={s.row}>
      <View style={s.code}>
        <Input
          label="Dial code"
          value={countryCode}
          keyboardType="phone-pad"
          maxLength={5}
          onChangeText={onCode}
          editable={!busy}
        />
      </View>
      <View style={s.grow}>
        <Input
          label="Phone number"
          value={phone}
          keyboardType="phone-pad"
          maxLength={22}
          onChangeText={onNumber}
          editable={!busy}
        />
      </View>
    </View>
  );
}

export function CodeStep({
  task,
  challenge,
  explanation,
  submitLabel,
  complete,
  editLabel,
  onEdit,
}: {
  task: Task;
  challenge: Challenge;
  explanation: string;
  submitLabel: string;
  complete: () => Promise<void>;
  editLabel: string;
  onEdit: () => void;
}) {
  const [code, setCode] = useState('');
  const [resent, setResent] = useState(false);
  const { busy, run, clear, error } = task;
  return (
    <>
      <Text style={s.heading}>Check your email</Text>
      <Text style={s.note}>{explanation}</Text>
      <Text style={s.note}>
        The six-digit code is valid for 10 minutes. Use the most recent email.
      </Text>
      {resent && (
        <Text accessibilityLiveRegion="polite" style={s.success}>
          A new code was sent.
        </Text>
      )}
      <Input
        label="Verification code"
        keyboardType="number-pad"
        autoComplete="one-time-code"
        value={code}
        maxLength={6}
        editable={!busy}
        onChangeText={text => {
          clear();
          setResent(false);
          setCode(text.replace(/\D/g, ''));
        }}
      />
      <ErrorNote message={error} />
      <Submit
        label={submitLabel}
        busy={busy}
        onPress={() =>
          run(async () => {
            await verifyCode(challenge, code);
            await complete();
          })
        }
      />
      <Action
        label="Resend code"
        disabled={busy}
        onPress={() =>
          run(async () => {
            setResent(false);
            await sendCode(challenge);
            setCode('');
            setResent(true);
          })
        }
      />
      <Action
        label={editLabel}
        disabled={busy}
        onPress={() => {
          clear();
          onEdit();
        }}
      />
    </>
  );
}

export const s = StyleSheet.create({
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  footerText: { fontSize: 13, color: colors.primaryDark, fontWeight: '600' },
  photo: { width: 64, height: 64, borderRadius: 32 },
  box: {
    width: 24,
    height: 24,
    borderWidth: 1,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: colors.primaryDark,
  },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  code: { width: 90 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  screen: { padding: 16, paddingBottom: 36 },
  title: {
    fontSize: 25,
    fontWeight: '800',
    color: colors.navy,
    marginBottom: 14,
  },
  heading: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.navy,
    marginBottom: 8,
  },
  body: { fontSize: 15, lineHeight: 22, color: colors.text },
  note: { color: colors.muted, fontSize: 14, lineHeight: 20, marginBottom: 12 },
  label: {
    color: colors.navy,
    fontWeight: '600',
    marginBottom: 6,
    fontSize: 14,
  },
  inputGroup: { marginBottom: 13 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    color: colors.text,
    backgroundColor: colors.surface,
    minHeight: 48,
    fontSize: 15,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  error: {
    color: '#AC2323',
    marginVertical: 10,
    lineHeight: 20,
    fontWeight: '600',
  },
  success: {
    color: '#146539',
    fontWeight: '600',
    lineHeight: 20,
    marginBottom: 12,
  },
  action: { justifyContent: 'center', alignItems: 'center', minHeight: 46 },
  link: {
    color: colors.primaryDark,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  choice: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 14,
    minHeight: 50,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 12 },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    borderRadius: 14,
  },
  selected: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  selectedText: { color: colors.surface, fontWeight: '700' },
  multiline: { minHeight: 135, textAlignVertical: 'top' },
});
