import {
  apiRequest,
  authenticatedRequest,
  ApiError,
  withSession,
} from './config';
import type { Role } from './theme';

type Reply = { status: string; message?: string };
function confirmed(reply: Reply) {
  if (reply?.status !== 'success')
    throw Error(
      reply?.message ||
        'The server did not confirm this request. Please try again.',
    );
}

export type Challenge = {
  userQuery: string;
} & (
  | {
      type: 'new';
      otpType: 'registration';
      email: string;
      username: string;
      phone: string;
    }
  | { type: 'old'; otpType: 'forget_password' | 'email_change' }
  | { type: 'new'; otpType: 'email_change_new' }
);

async function post(path: string, data: object) {
  const body = data instanceof FormData ? data : JSON.stringify(data);
  confirmed(await apiRequest<Reply>(path, { method: 'POST', body }));
}
export function sendCode(request: Challenge) {
  return post('/api/email-otp/send', request);
}
export function verifyCode(
  { type, userQuery, otpType }: Challenge,
  otp: string,
) {
  if (!/^\d{6}$/.test(otp))
    throw Error('Enter the six-digit code from your email.');
  return post('/api/email-otp/verify', { type, userQuery, otpType, otp });
}
export function recover(userQuery: string) {
  return post('/api/email-otp/password-mail', { userQuery });
}

export function validEmail(email: string) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}
export function validName(name: string) {
  return /^[a-zA-Z0-9_.]{3,30}$/.test(name);
}
export function checkPassword(password: string, confirmPassword: string) {
  if (
    password.length < 8 ||
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/\d/.test(password)
  )
    throw Error(
      'Use 8 or more characters with upper and lower case letters and a number.',
    );
  const bytes = Array.from(password).reduce((total, ch) => {
    const cp = ch.codePointAt(0)!;
    return total + (cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4);
  }, 0);
  if (bytes > 72)
    throw Error('Choose a shorter password. The maximum is 72 UTF-8 bytes.');
  if (password !== confirmPassword) throw Error('Passwords do not match.');
}
export function phoneDetails(code: string, number: string, signup = false) {
  const phone = number.replace(/\D/g, '');
  const countryCode = code.trim();
  const length = phone.length + countryCode.length - 1;
  if (
    !/^\+\d{1,4}$/.test(countryCode) ||
    !/^[-\d\s()]+$/.test(number) ||
    !phone ||
    (signup
      ? phone.length < 7 || phone.length > 15
      : length < 7 || length > 15)
  )
    throw Error('Enter a valid phone number and a country code such as +91.');
  return { countryCode, phone };
}
export type Signup = {
  role: Role;
  fullName: string;
  username: string;
  email: string;
  country: string;
  countryCode: string;
  phone: string;
  password: string;
  confirmPassword: string;
  terms: boolean;
  researchArea: string;
  researchSubField: string;
  other_researchArea: string;
  other_researchSubField: string;
  investmentAmount: string;
};
export function signupDetails(form: Signup): Signup {
  const fullName = form.fullName.trim(),
    username = form.username.trim(),
    email = form.email.trim().toLowerCase(),
    country = form.country.trim();
  if (fullName.length < 2 || fullName.length > 80)
    throw Error('Enter your full name (2–80 characters).');
  if (!validName(username))
    throw Error(
      'Use 3–30 letters, numbers, dots or underscores for your username.',
    );
  if (!validEmail(email)) throw Error('Enter a valid email address.');
  if (country.length < 2 || country.length > 100)
    throw Error('Enter your country.');
  const phone = phoneDetails(form.countryCode, form.phone, true);
  if (form.researchArea === 'other' && !form.other_researchArea.trim())
    throw Error('Specify your area of interest.');
  if (
    form.role === 'Researcher' &&
    form.researchSubField === 'other' &&
    !form.other_researchSubField.trim()
  )
    throw Error('Specify your area of research.');
  checkPassword(form.password, form.confirmPassword);
  if (!form.terms)
    throw Error('Read and accept the Terms & Conditions to continue.');
  return {
    ...form,
    fullName,
    username,
    email,
    country,
    ...phone,
    investmentAmount: form.role === 'Investor' ? form.investmentAmount : '',
    researchSubField: form.role === 'Researcher' ? form.researchSubField : '',
    other_researchArea:
      form.researchArea === 'other' ? form.other_researchArea.trim() : '',
    other_researchSubField:
      form.role === 'Researcher' && form.researchSubField === 'other'
        ? form.other_researchSubField.trim()
        : '',
  };
}
export type Photo = { uri: string; type: string; name: string };
export function register(form: Signup, photo?: Photo) {
  if (!photo) return post('/api/register', form);
  const data = new FormData();
  Object.entries(form).forEach(([key, value]) =>
    data.append(key, String(value)),
  );
  data.append('profileImage', photo as unknown as Blob);
  return post('/api/register', data);
}

type Change =
  | {
      type: 'password';
      currentPassword: string;
      password: string;
      confirmPassword: string;
    }
  | {
      type: 'phone';
      currentPassword: string;
      countryCode: string;
      phone: string;
    }
  | { type: 'email'; email: string };
export async function changeAccount(token: string, change: Change) {
  return withSession(token, async () => {
    try {
      const reply = await apiRequest<Reply>('/api/update/', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body: JSON.stringify(change),
      });
      confirmed(reply);
    } catch (error) {
      // The update route also uses 401 for a wrong current password.
      if (
        error instanceof ApiError &&
        error.status === 401 &&
        change.type !== 'email' &&
        /^current password is incorrect\.?$/i.test(error.message)
      )
        throw Error('Current password is incorrect.');
      throw error;
    }
  });
}
export async function savePrivacy(
  token: string,
  section: string,
  values: Record<string, string>,
) {
  const result = await authenticatedRequest<{
    success: boolean;
    message?: string;
  }>('/api/settings/privacy', token, {
    method: 'POST',
    body: JSON.stringify({ privacyData: { [section]: values } }),
  });
  if (result?.success !== true)
    throw Error(result?.message || 'Privacy changes were not confirmed.');
}
export async function sendFeedback(token: string, value: string) {
  const message = value.trim();
  if (!message || message.length > 2000)
    throw Error('Enter a message of up to 2,000 characters.');
  confirmed(
    await authenticatedRequest<Reply>('/api/feedback', token, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
  );
}
