import React, { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { areas } from './searchAreas';
import { colors, roleCopy, Role } from './theme';
import { choosePhoto } from './profileAssets';
import { Submit, PostSheet } from './PostForms';
import {
  sendCode,
  register,
  signupDetails,
  recover,
  validEmail,
  validName,
} from './accountApi';
import type { Photo, Challenge, Signup } from './accountApi';
import {
  s,
  Action,
  ErrorNote,
  Input,
  PhoneFields,
  Picker,
  CodeStep,
  openDocument,
} from './AccountControls';
import type { Task } from './AccountControls';

type Flow = { task: Task; done: (name: string, notice: string) => void };
const initial: Signup = {
  role: 'Socializer',
  fullName: '',
  username: '',
  email: '',
  countryCode: '+91',
  country: 'India',
  phone: '',
  terms: false,
  password: '',
  confirmPassword: '',
  researchArea: '',
  researchSubField: '',
  other_researchArea: '',
  other_researchSubField: '',
  investmentAmount: '',
};
const other = { id: 'other', label: 'Other' };
const ranges = [
  { id: 'below-10lakh', label: 'Below ₹10 Lakh' },
  { id: '10-25lakh', label: '₹10 Lakh – ₹25 Lakh' },
  { id: '25-50lakh', label: '₹25 Lakh – ₹50 Lakh' },
  { id: '50lakh-1crore', label: '₹50 Lakh – ₹1 Crore' },
  { id: '1-5crore', label: '₹1 Crore – ₹5 Crore' },
  { id: '5crore-plus', label: 'Above ₹5 Crore' },
];
export function Registration({ task, done }: Flow) {
  const { run, busy, clear, error } = task;
  const [draft, setDraft] = useState(initial);
  const [photo, setPhoto] = useState<Photo>();
  const [challenge, setChallenge] = useState<Challenge>();
  const { role, terms } = draft;
  const area = areas.find(item => item.id === draft.researchArea);
  function update(fields: Partial<Signup>) {
    clear();
    setDraft(old => ({ ...old, ...fields }));
  }
  function field(key: keyof Omit<Signup, 'role' | 'terms'>) {
    return {
      value: draft[key],
      onChangeText: (value: string) => update({ [key]: value }),
      editable: !busy,
    };
  }
  function request() {
    run(async () => {
      const normalized = signupDetails(draft);
      const { email, phone, username } = normalized;
      const next: Challenge = {
        type: 'new',
        otpType: 'registration',
        userQuery: email,
        email,
        phone,
        username,
      };
      await sendCode(next);
      setDraft(normalized);
      setChallenge(next);
    });
  }
  const edit = () => {
    setChallenge(undefined);
    clear();
  };
  return (
    <>
      <Text style={s.title}>Create new account</Text>
      <Text style={s.label}>Account type</Text>
      <View style={s.chips}>
        {(Object.keys(roleCopy) as Role[]).map(item => (
          <Pressable
            key={item}
            accessibilityRole="radio"
            accessibilityState={{ checked: role === item }}
            accessibilityLabel={item}
            disabled={busy}
            style={[
              s.chip,
              role === item && {
                borderColor: colors.roles[item],
                backgroundColor: colors.roles[item] + '20',
              },
            ]}
            onPress={() =>
              update({
                role: item,
                researchSubField: '',
                other_researchSubField: '',
                investmentAmount: '',
              })
            }
          >
            <Text style={s.body}>{item}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.note}>{roleCopy[role].description}</Text>
      <Input
        label="Full name"
        placeholder="Your full name"
        autoCapitalize="words"
        maxLength={80}
        {...field('fullName')}
      />
      <Input
        label="Username"
        placeholder="Choose a username"
        maxLength={30}
        {...field('username')}
      />
      <Input
        label="Email"
        placeholder="you@example.com"
        keyboardType="email-address"
        {...field('email')}
      />
      <Input label="Country" autoCapitalize="words" {...field('country')} />
      <PhoneFields
        countryCode={draft.countryCode}
        phone={draft.phone}
        onCode={field('countryCode').onChangeText}
        onNumber={field('phone').onChangeText}
        busy={busy}
      />
      <Picker
        label="Area of interest"
        value={draft.researchArea}
        options={[...areas, other]}
        disabled={busy}
        change={researchArea =>
          update({
            researchArea,
            researchSubField: '',
            other_researchSubField: '',
            other_researchArea: '',
          })
        }
      />
      {draft.researchArea === 'other' && (
        <Input
          label="Specify area of interest"
          {...field('other_researchArea')}
        />
      )}
      {role === 'Researcher' && !!draft.researchArea && (
        <>
          <Picker
            label="Area of research"
            value={draft.researchSubField}
            options={[...(area?.topics || []), other]}
            disabled={busy}
            change={researchSubField =>
              update({ researchSubField, other_researchSubField: '' })
            }
          />
          {draft.researchSubField === 'other' && (
            <Input
              label="Specify area of research"
              {...field('other_researchSubField')}
            />
          )}
        </>
      )}
      {role === 'Investor' && (
        <Picker
          label="Investment range"
          value={draft.investmentAmount}
          options={ranges}
          disabled={busy}
          change={investmentAmount => update({ investmentAmount })}
        />
      )}
      {photo && (
        <View style={s.row}>
          <Image
            source={{ uri: photo.uri }}
            style={s.photo}
            accessibilityLabel="Selected profile picture"
          />
          <Action
            label="Remove photo"
            disabled={busy}
            onPress={() => {
              setPhoto(undefined);
              clear();
            }}
          />
        </View>
      )}
      <Action
        label={
          photo ? 'Change profile photo' : 'Add a profile photo (optional)'
        }
        disabled={busy}
        onPress={() =>
          run(async () => {
            const file = await choosePhoto('avatar');
            if (!file) return;
            if (!['image/jpeg', 'image/png', 'image/gif'].includes(file.type))
              throw Error('Choose a JPG, PNG or GIF image.');
            setPhoto(file);
          })
        }
      />
      <Text style={s.note}>
        Use 8 or more characters with an uppercase letter, a lowercase letter
        and a number.
      </Text>
      <Input
        label="Password"
        placeholder="Enter password"
        secureTextEntry
        autoComplete="new-password"
        {...field('password')}
      />
      <Input
        label="Confirm password"
        secureTextEntry
        autoComplete="new-password"
        {...field('confirmPassword')}
      />
      <Action
        label="Read Terms & Conditions"
        onPress={() => openDocument('Terms & Conditions')}
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel="I accept the Terms & Conditions"
        accessibilityState={{ checked: terms }}
        style={[s.action, s.row]}
        disabled={busy}
        onPress={() => update({ terms: !terms })}
      >
        <View style={[s.box, terms && s.selected]}>
          {terms && <Text style={s.selectedText}>✓</Text>}
        </View>
        <Text style={[s.body, s.grow]}>
          I accept the Terms &amp; Conditions
        </Text>
      </Pressable>
      {!challenge && <ErrorNote message={error} />}
      <Submit label="Send registration code" busy={busy} onPress={request} />
      {challenge && (
        <PostSheet
          title="Verify registration"
          closeLabel="Close verification"
          busy={busy}
          onClose={edit}
        >
          <CodeStep
            task={task}
            challenge={challenge}
            explanation={
              'Enter the code sent to ' +
              draft.email +
              ' to create your ' +
              role +
              ' account.'
            }
            submitLabel="Verify and register"
            editLabel="Edit registration"
            onEdit={edit}
            complete={async () => {
              await register(draft, photo);
              done(
                draft.username,
                'Account created. Sign in with your new password.',
              );
            }}
          />
        </PostSheet>
      )}
    </>
  );
}

export function Recovery({
  task,
  done,
  initialName,
}: Flow & { initialName: string }) {
  const [name, setName] = useState(initialName);
  const [challenge, setChallenge] = useState<Challenge>();
  if (challenge)
    return (
      <CodeStep
        task={task}
        challenge={challenge}
        explanation="Verifying this code replaces your current password. A temporary password will be sent to your registered email."
        submitLabel="Verify and reset password"
        editLabel="Change email or username"
        onEdit={() => setChallenge(undefined)}
        complete={async () => {
          await recover(challenge.userQuery);
          done(
            challenge.userQuery,
            'Check your email for a temporary password. After signing in, change it in Settings.',
          );
        }}
      />
    );
  return (
    <>
      <Text style={s.title}>Reset password</Text>
      <Text style={s.note}>
        We’ll send a verification code to your registered email.
      </Text>
      <Input
        label="Email or username"
        value={name}
        editable={!task.busy}
        onChangeText={value => {
          setName(value);
          task.clear();
        }}
      />
      <ErrorNote message={task.error} />
      <Submit
        label="Send recovery code"
        busy={task.busy}
        onPress={() =>
          task.run(async () => {
            const userQuery = name.trim();
            if (!validEmail(userQuery) && !validName(userQuery))
              throw Error('Enter a valid email address or username.');
            const next: Challenge = {
              userQuery,
              type: 'old',
              otpType: 'forget_password',
            };
            await sendCode(next);
            setChallenge(next);
          })
        }
      />
    </>
  );
}
