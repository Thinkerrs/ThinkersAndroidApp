import { DeletionRequest } from './DeletionRequest';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { alertsEnabled, setAlerts } from './inboxAlerts';
import { useInboxState } from './LiveInbox';
import React, { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { PostSheet, Submit, useSubmission } from './PostForms';
import { RouteScroll, useExitGuard, useRouteState } from './navigation';
import { RequestState, useResource } from './RequestState';
import type { Session } from './auth';
import { getPrivacy, getUserDetail } from './api';
import {
  savePrivacy,
  sendCode,
  sendFeedback,
  changeAccount,
  checkPassword,
  validEmail,
  phoneDetails,
} from './accountApi';
import type { Challenge } from './accountApi';
import {
  audiences,
  sectionsFor,
  privacyValues,
  titles,
  availableFields,
  disabledFields,
} from './privacy';
import {
  CodeStep,
  Input,
  ErrorNote,
  PhoneFields,
  Action,
  openDocument,
  documents,
  s,
} from './AccountControls';
import type { Task, DocumentName } from './AccountControls';

type Edit = { session: Session; task: Task; done: (message: string) => void };
type Contact = { email?: string; phone?: string; countryCode?: string };
const choices = {
  password: 'Change password',
  email: 'Change email',
  phone: 'Change phone number',
};
type Panel = { section: string } | { change: keyof typeof choices };

function PrivacyRules({
  session,
  task,
  done,
  section,
  values,
}: Edit & { section: string; values: Record<string, string> }) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  const changed = Object.keys(edits).filter(key => values[key] !== edits[key]);
  const save = () =>
    task.run(async () => {
      // The API replaces one complete section. Retain hidden settings and newer
      // changes from other devices, and never submit metadata or another section.
      const current = await getPrivacy(session.token, session.userId);
      const fresh = privacyValues(current, section);
      for (const key of changed) {
        if (fresh[key] !== values[key] && fresh[key] !== edits[key])
          throw Error(
            'This rule changed on another device. Reopen settings to review it.',
          );
        fresh[key] = edits[key];
      }
      await savePrivacy(session.token, section, fresh);
      done('Privacy settings saved.');
    });
  return (
    <>
      <Text style={s.note}>
        Public means everyone. Friends/Followers limits access to your network.
        Lock keeps the information private.
      </Text>
      {availableFields(section, session.role).map(key => {
        const label = key === 'User Id' ? 'Username' : key;
        const value = edits[key] || values[key];
        return (
          <View key={key} style={s.inputGroup}>
            <Text style={s.label}>{label}</Text>
            {disabledFields.includes(key) ? (
              <Text style={s.note}>{value} · Coming soon</Text>
            ) : (
              <View style={s.chips}>
                {audiences.map(option => {
                  const active = value === option;
                  return (
                    <Pressable
                      key={option}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      disabled={task.busy}
                      accessibilityLabel={label + ' · ' + option}
                      style={[s.chip, active && s.selected]}
                      onPress={() => {
                        task.clear();
                        setEdits(previous => ({ ...previous, [key]: option }));
                      }}
                    >
                      <Text style={active ? s.selectedText : s.body}>
                        {option}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
      <ErrorNote message={task.error} />
      <Submit
        label="Save privacy"
        disabled={!changed.length}
        busy={task.busy}
        onPress={save}
      />
    </>
  );
}

function Credentials({
  task,
  session,
  done,
  kind,
  current,
}: Edit & { kind: 'phone' | 'password'; current: Contact }) {
  const [currentPassword, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, confirm] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState(current.countryCode || '+91');
  const changingPassword = kind === 'password';
  const save = () =>
    task.run(async () => {
      if (!currentPassword.trim()) throw Error('Enter your current password.');
      if (changingPassword) {
        checkPassword(password, confirmation);
        if (password === currentPassword)
          throw Error('New password must differ from your current password.');
        await changeAccount(session.token, {
          type: 'password',
          currentPassword,
          password,
          confirmPassword: confirmation,
        });
        done('Password updated.');
      } else {
        const number = phoneDetails(code, phone);
        if (
          number.phone === current.phone &&
          number.countryCode === current.countryCode
        )
          throw Error('Enter a different phone number.');
        await changeAccount(session.token, {
          type: 'phone',
          currentPassword,
          ...number,
        });
        done('Phone number updated.');
      }
    });
  return (
    <>
      <Input
        label="Current password"
        value={currentPassword}
        onChangeText={setCurrent}
        editable={!task.busy}
        autoComplete="current-password"
        secureTextEntry
      />
      {changingPassword ? (
        <>
          <Text style={s.note}>
            Use at least 8 characters, including uppercase, lowercase and a
            number.
          </Text>
          <Input
            label="New password"
            value={password}
            onChangeText={setPassword}
            editable={!task.busy}
            autoComplete="new-password"
            secureTextEntry
          />
          <Input
            label="Confirm new password"
            value={confirmation}
            onChangeText={confirm}
            editable={!task.busy}
            autoComplete="new-password"
            secureTextEntry
          />
        </>
      ) : (
        <PhoneFields
          countryCode={code}
          phone={phone}
          onCode={setCode}
          onNumber={setPhone}
          busy={task.busy}
        />
      )}
      <ErrorNote message={task.error} />
      <Submit
        label={changingPassword ? 'Save password' : 'Save phone number'}
        busy={task.busy}
        onPress={save}
      />
    </>
  );
}

function EmailChange({
  session,
  current,
  task,
  done,
}: Edit & { current: Contact }) {
  const [requested, setRequested] = useState('');
  const [verified, setVerified] = useState(false);
  const [challenge, setChallenge] = useState<Challenge>();
  const email = requested.trim().toLowerCase();
  const reset = () => {
    setChallenge(undefined);
    setVerified(false);
    task.clear();
  };
  if (challenge)
    return (
      <CodeStep
        key={challenge.otpType}
        task={task}
        challenge={challenge}
        explanation={
          verified
            ? 'Enter the code sent to ' + email + ' to save this new email.'
            : 'Use the code sent to your current email address.'
        }
        submitLabel={
          verified ? 'Verify and save email' : 'Verify current email'
        }
        complete={async () => {
          if (!verified) {
            setVerified(true);
            setChallenge(undefined);
            return;
          }
          await changeAccount(session.token, { type: 'email', email });
          done('Email address updated.');
        }}
        editLabel="Start again"
        onEdit={reset}
      />
    );
  const send = () =>
    task.run(async () => {
      if (!validEmail(email)) throw Error('Enter a valid email address.');
      if (email === current.email?.trim().toLowerCase())
        throw Error('Enter a different email address.');
      const next: Challenge = verified
        ? { type: 'new', otpType: 'email_change_new', userQuery: email }
        : { type: 'old', otpType: 'email_change', userQuery: session.username };
      await sendCode(next);
      setChallenge(next);
    });
  return (
    <>
      <Text style={s.note}>
        {verified
          ? 'Current email verified. We’ll send a second code to the new address.'
          : 'Verify your current email first, then verify the new address.'}
      </Text>
      <Input
        label="New email"
        value={requested}
        editable={!verified && !task.busy}
        onChangeText={value => {
          task.clear();
          setRequested(value);
        }}
        keyboardType="email-address"
      />
      <ErrorNote message={task.error} />
      <Submit
        label={
          verified ? 'Send code to new email' : 'Send code to current email'
        }
        busy={task.busy}
        onPress={send}
      />
      {verified && (
        <Action label="Start again" disabled={task.busy} onPress={reset} />
      )}
    </>
  );
}

function Row({
  label,
  onPress,
  detail,
  disabled,
}: {
  label: string;
  onPress: () => void;
  detail?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={[s.row, s.choice]}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
    >
      <View style={s.grow}>
        <Text style={s.body}>{label}</Text>
        {!!detail && <Text style={s.note}>{detail}</Text>}
      </View>
      <Text style={s.link}>›</Text>
    </Pressable>
  );
}

export function SettingsScreen({ session }: { session: Session }) {
  const { token, userId } = session;
  const privacy = useResource(userId, async () => {
    const data = await getPrivacy(token, userId);
    return Object.fromEntries(
      sectionsFor(session.role).map(key => [key, privacyValues(data, key)]),
    );
  });
  const account = useResource(userId, async () => {
    const result = await getUserDetail(token, userId, userId);
    if (!result?.user) throw Error('Missing account');
    const { email, phone, countryCode } = result.user;
    return { email, phone, countryCode };
  });
  const task = useSubmission();
  const [panel, setPanel] = useState<Panel>();
  const [notice, setNotice] = useState('');
  function open(next: Panel) {
    task.clear();
    setNotice('');
    setPanel(next);
  }
  function close() {
    setPanel(undefined);
    task.clear();
  }
  function cancel() {
    if (panel && 'section' in panel && task.error) privacy.retry();
    close();
  }
  function done(message: string) {
    if (panel && 'section' in panel) privacy.retry();
    if (panel && 'change' in panel && panel.change !== 'password')
      account.retry();
    setNotice(message);
    close();
  }
  const values: Contact = account.data || {};
  const details = {
    phone: values.phone
      ? [values.countryCode, values.phone].filter(Boolean).join(' ')
      : '',
    email: values.email,
    password: undefined,
  };
  const edit = { task, session, done };
  return (
    <RouteScroll
      contentContainerStyle={s.screen}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={s.title}>Settings</Text>
      {!!notice && (
        <Text style={s.success} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      )}
      <View style={s.card}>
        <Text style={s.heading}>Account and security</Text>
        <RequestState state={account} subject="account details" />
        {(Object.keys(choices) as Array<keyof typeof choices>).map(change => (
          <Row
            key={change}
            label={choices[change]}
            detail={details[change]}
            disabled={account.loading}
            onPress={() => open({ change })}
          />
        ))}
        <DeletionRequest />
      </View>
      <BackgroundAlerts userId={userId} />
      <View style={s.card}>
        <Text style={s.heading}>Privacy settings</Text>
        <Text style={s.note}>
          Choose who can see each part of your profile.
        </Text>
        <RequestState state={privacy} subject="privacy settings" />
        {!privacy.problem &&
          !privacy.loading &&
          privacy.data &&
          sectionsFor(session.role).map(section => (
            <Row
              key={section}
              label={titles[section] + ' privacy'}
              onPress={() => open({ section })}
            />
          ))}
      </View>
      <DiagnosticsPanel />
      {panel && (
        <PostSheet
          title={
            'section' in panel
              ? titles[panel.section] + ' privacy'
              : choices[panel.change]
          }
          closeLabel="Close settings editor"
          onClose={cancel}
          busy={task.busy}
        >
          {'section' in panel ? (
            privacy.data && (
              <PrivacyRules
                {...edit}
                section={panel.section}
                values={privacy.data[panel.section]}
              />
            )
          ) : panel.change === 'email' ? (
            <EmailChange {...edit} current={values} />
          ) : (
            <Credentials {...edit} current={values} kind={panel.change} />
          )}
        </PostSheet>
      )}
    </RouteScroll>
  );
}

export function HelpScreen({ token }: { token: string }) {
  const [message, setMessage] = useRouteState('feedback', '');
  const [sent, setSent] = useState(false);
  const { busy, run, error, clear } = useSubmission();
  useExitGuard(go => {
    if (busy) return;
    if (!message.trim()) {
      go();
      return;
    }
    Alert.alert('Discard feedback?', 'Your feedback has not been sent.', [
      { text: 'Keep writing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          setMessage('');
          go();
        },
      },
    ]);
  });
  return (
    <RouteScroll
      contentContainerStyle={s.screen}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={s.title}>Help and feedback</Text>
      <View style={s.card}>
        <Text style={s.heading}>Send feedback</Text>
        <Text style={s.note}>
          Describe a problem or suggest an improvement. Keep passwords and
          verification codes out of your message.
        </Text>
        <TextInput
          accessibilityLabel="Feedback"
          value={message}
          editable={!busy}
          multiline
          maxLength={2000}
          placeholder="How can we help?"
          style={[s.input, s.multiline]}
          onChangeText={value => {
            setSent(false);
            clear();
            setMessage(value);
          }}
        />
        <Text style={s.note}>{message.length} / 2,000</Text>
        <ErrorNote message={error} />
        {sent && (
          <Text style={s.success} accessibilityLiveRegion="polite">
            Thank you. Your feedback was received.
          </Text>
        )}
        <Submit
          label={error ? 'Retry feedback' : 'Submit feedback'}
          busy={busy}
          disabled={!message.trim()}
          onPress={() =>
            run(async () => {
              await sendFeedback(token, message);
              setMessage('');
              setSent(true);
            })
          }
        />
      </View>
      <View style={s.card}>
        <Text style={s.heading}>Guides and policies</Text>
        {(
          [
            'Help',
            'Terms & Conditions',
            'Privacy',
            'Platform rules',
            'Cookies',
            'About us',
          ] as DocumentName[]
        ).map(key => (
          <Row
            key={documents[key]}
            label={
              key === 'Help'
                ? 'User guide'
                : key === 'Privacy'
                ? 'Privacy policy'
                : key
            }
            onPress={() => openDocument(key)}
          />
        ))}
      </View>
    </RouteScroll>
  );
}

function BackgroundAlerts({ userId }: { userId: string }) {
  const live = useInboxState();
  const [revision, refresh] = useState(0);
  const status = useResource(
    userId,
    () => alertsEnabled(userId),
    revision + live.sync,
  );
  const task = useSubmission();
  const enabled = !!status.data;
  function toggle() {
    task.run(async () => {
      const next = await setAlerts(userId, !enabled);
      refresh(n => n + 1);
      if (next) {
        live.refreshChats();
        live.refreshAlerts();
      }
    });
  }
  return (
    <View style={s.card}>
      <Text style={s.heading}>Background alerts</Text>
      <Text style={s.note}>
        Check for new messages and notifications periodically. Android may delay
        checks. Alerts hide message content.
      </Text>
      <RequestState state={status} subject="background alerts" />
      {!!task.error && (
        <Text accessibilityRole="alert" style={s.note}>
          {task.error}
        </Text>
      )}
      <Action
        disabled={task.busy || status.loading || status.data === undefined}
        label={
          enabled ? 'Disable background alerts' : 'Enable background alerts'
        }
        onPress={toggle}
      />
    </View>
  );
}
