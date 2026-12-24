import type { Role } from './theme';
// Section identifiers and field names must match the web settings service exactly.
export const defaults: Record<string, Record<string, string>> = {
  profile: {
    'User Id': 'Lock',
    Post: 'Public',
    Message: 'Public',
    Following: 'Public',
    Followers: 'Public',
    Friends: 'Public',
    Request: 'Public',
    Trigger: 'Lock',
    Blogs: 'Public',
    Articles: 'Lock',
    Photos: 'Public',
    Audios: 'Public',
    Videos: 'Public',
    'Enable Tags': 'Public',
    'Access Tags': 'Public',
    Saved: 'Lock',
  },
  personal: {
    Phone: 'Public',
    'Email Id': 'Public',
    'Current Address': 'Public',
    'Permanent Address': 'Public',
    Education: 'Public',
  },
  professional: {
    'Area of Interest': 'Public',
    'Content Creator': 'Public',
    'Work Experience': 'Public',
    'Current Company': 'Public',
    'Previous Company': 'Public',
    'Social Links': 'Public',
  },
  entrepreneur: {
    'Mobile No./Phone No.': 'Public',
    'Professional Email ID': 'Public',
    'DIN (Director Identification No.)': 'Lock',
    'Name of the Company': 'Public',
    'Company Logo': 'Public',
    'DPIIT Recognition Number': 'Public',
    'CIN (Corporate Identification number)': 'Lock',
    'Incorporation/Registration date': 'Public',
    'Company PAN Number': 'Lock',
    'Company Address': 'Public',
    'Company Website': 'Public',
  },
  product: {
    'Product and Process Information': 'Public',
    'Pitch Deck': 'Public',
    Projection: 'Public',
    'Capital Raise Overview': 'Public',
  },
  investment: {
    'Mobile Number': 'Lock',
    'Professional Email ID': 'Lock',
    'DIN (Director Identification number)': 'Lock',
    'CIN (Corporate Identification number)': 'Lock',
    'Incorporation/Registration Date': 'Lock',
    'Company PAN': 'Lock',
    'Company Address': 'Public',
    'Investment Overview': 'Public',
  },
  'researcher-info': {
    'Researcher IDs': 'Public',
    'Research Focus & Interest': 'Public',
    'Research Motivation': 'Public',
    'Patent Information': 'Public',
    'Copyright Information': 'Public',
    'Trademark Information': 'Public',
  },
};
export const titles: Record<string, string> = {
  profile: 'Profile',
  personal: 'Personal information',
  professional: 'Professional information',
  entrepreneur: 'Entrepreneur / startup',
  product: 'Product and process',
  investment: 'Investor information',
  'researcher-info': 'Researcher information',
};
export const disabledFields = [
  'Request',
  'Trigger',
  'Articles',
  'Enable Tags',
  'Access Tags',
];
export const audiences = ['Public', 'Friends/Followers', 'Lock'];
export function sectionsFor(role: Role) {
  const shared = ['profile', 'personal', 'professional'];
  if (role === 'Researcher')
    return [...shared, 'entrepreneur', 'product', 'researcher-info'];
  if (role === 'Investor') return [...shared, 'investment', 'researcher-info'];
  return shared;
}
export function availableFields(section: string, role: Role) {
  return Object.keys(defaults[section]).filter(
    field =>
      role !== 'Socializer' ||
      !['Trigger', 'Blogs', 'Articles'].includes(field),
  );
}

export function privacyValues(data: Record<string, unknown>, section: string) {
  const stored = data[section];
  if (
    stored !== undefined &&
    (!stored || typeof stored !== 'object' || Array.isArray(stored))
  )
    throw Error('Invalid privacy section.');
  const values = { ...defaults[section] };
  for (const [field, value] of Object.entries(stored || {})) {
    if (
      !Object.prototype.hasOwnProperty.call(values, field) ||
      typeof value !== 'string' ||
      !audiences.includes(value) ||
      (field === 'Request' && value === 'Friends/Followers')
    )
      throw Error(
        'This section uses an unsupported privacy option. Check settings on the web.',
      );
    values[field] = value;
  }
  return values;
}
