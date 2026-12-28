/* User profile model: types, input validation and completion rules.
 *
 * Pure functions only (no DOM, no Firebase), shared by the sign-up wizard, the profile
 * editor, the completion banner and the unit tests. firestore.rules enforces the same
 * limits on the server; this module exists for typed code and friendly messages.
 */

/** What kind of account the person registered. Never an authorization role. */
export type AccountType = 'individual' | 'organization';

/** Role inside ONE organization; lives in organizations/{orgId}/members/{uid}. */
export type OrganizationRole = 'owner' | 'admin' | 'manager' | 'employee';

export interface SkillEntry { name: string; level: number }
export interface CertificationEntry { name: string }

/** Collected at registration. The password goes to Firebase Authentication only. */
export interface RegistrationDetails {
  firstName: string;
  lastName: string;
  username: string;
  birthDate: string;
  email: string;
}

/** Optional, completed later from the profile editor. */
export interface OptionalProfileDetails {
  gender: string;
  photoURL: string;
  nationality: string;
  city: string;
  professionalTitle: string;
  professionalField: string;
  /** Industry. Stored as `field` for compatibility with existing profiles. */
  field: string;
  skills: SkillEntry[];
  certifications: CertificationEntry[];
  educationLevel: string;
  degree: string;
  fieldOfStudy: string;
  specialization: string;
  school: string;
  /** Years, for example "2021". */
  studyStart: string;
  studyEnd: string;
  interests: string[];
}

/** users/{uid} — private to its owner. */
export interface UserProfile extends RegistrationDetails, OptionalProfileDetails {
  usernameLower: string;
  displayName: string;
  accountType: AccountType;
}

export type FieldErrors = Record<string, string>;

export const ACCOUNT_TYPES: readonly AccountType[] = ['individual', 'organization'];
export const USERNAME_HINT = tr('2–40 characters: letters, numbers, dots, dashes or underscores, starting with a letter or number.');
/** Profile pictures are stored inline (Cloud Storage needs a paid plan), so they must stay small. */
export const MAX_PHOTO_LENGTH = 60000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,39}$/;
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

const text = (value: unknown): string => String(value ?? '').trim();

export function isAccountType(value: unknown): value is AccountType {
  return ACCOUNT_TYPES.includes(value as AccountType);
}

export function isValidEmail(value: unknown): boolean {
  return EMAIL_RE.test(text(value));
}

export function isValidUsername(value: unknown): boolean {
  return USERNAME_RE.test(text(value));
}

/** Document id in usernames/{key}: uniqueness ignores upper/lower case. */
export function usernameKey(value: unknown): string {
  return text(value).toLowerCase();
}

export function isValidBirthDate(value: unknown, today: Date = new Date()): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(value));
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  // Reject dates that roll over, such as 31 February.
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return false;
  return date <= today && year >= today.getFullYear() - 120;
}

/** First name, last name, username and date of birth: required for every account. */
export function validateIdentity(values: Partial<RegistrationDetails>): FieldErrors {
  const errors: FieldErrors = {};
  const firstName = text(values.firstName);
  const lastName = text(values.lastName);
  if (!firstName) errors.firstName = tr('Enter your first name.');
  else if (firstName.length > 60) errors.firstName = tr('Your first name must be 60 characters or fewer.');
  if (!lastName) errors.lastName = tr('Enter your last name.');
  else if (lastName.length > 60) errors.lastName = tr('Your last name must be 60 characters or fewer.');
  if (!text(values.birthDate)) errors.birthDate = tr('Select your date of birth.');
  else if (!isValidBirthDate(values.birthDate)) errors.birthDate = tr('Enter a valid past date of birth.');
  if (!isValidUsername(values.username)) errors.username = tr('Use {0}', USERNAME_HINT);
  return errors;
}

export function validateRegistration(
  values: Partial<RegistrationDetails> & { password?: string; confirm?: string }
): FieldErrors {
  const errors = validateIdentity(values);
  const password = String(values.password ?? '');
  if (!isValidEmail(values.email)) errors.email = tr('Enter a valid email address.');
  if (password.length < 8) errors.password = tr('Use at least 8 characters for your password.');
  else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) errors.password = tr('Include at least one letter and one number.');
  if (String(values.confirm ?? '') !== password) errors.confirm = tr('Passwords do not match.');
  return errors;
}

export function validateWorkspaceChoice(values: { accountType?: string; organizationName?: string }): FieldErrors {
  const errors: FieldErrors = {};
  if (!isAccountType(values.accountType)) errors.accountType = tr('Choose Individual or Organization to continue.');
  if (values.accountType === 'organization') {
    const name = text(values.organizationName);
    if (name.length < 2) errors.organizationName = tr('Enter your organization name (at least 2 characters).');
    else if (name.length > 100) errors.organizationName = tr('Organization name must be 100 characters or fewer.');
  }
  return errors;
}

/** Trims, removes blanks and case-insensitive duplicates. */
export function cleanList(values: readonly unknown[], maxItems: number, maxLength = 120): string[] {
  const seen = new Map<string, string>();
  for (const value of values) {
    const item = text(value).slice(0, maxLength);
    if (item && !seen.has(item.toLowerCase())) seen.set(item.toLowerCase(), item);
  }
  return [...seen.values()].slice(0, maxItems);
}

const TEXT_LIMITS = {
  gender: 40, nationality: 80, city: 80, professionalTitle: 100, professionalField: 100, field: 100,
  educationLevel: 120, degree: 120, fieldOfStudy: 120, specialization: 120, school: 120, studyStart: 4, studyEnd: 4
} as const;

export interface ProfileFormValues extends Partial<Record<keyof typeof TEXT_LIMITS, string>> {
  firstName?: string;
  lastName?: string;
  username?: string;
  birthDate?: string;
  photoURL?: string;
  skills?: SkillEntry[];
  certifications?: string[];
  interests?: string[];
}

export type ProfilePatch = Omit<UserProfile, 'email' | 'accountType' | 'usernameLower'>;

/** Validates the editor form. Optional fields may be blank, so partial saves always work. */
export function buildProfilePatch(values: ProfileFormValues): { patch: ProfilePatch; errors: FieldErrors } {
  const errors = validateIdentity(values);
  const texts = {} as Record<keyof typeof TEXT_LIMITS, string>;
  for (const key of Object.keys(TEXT_LIMITS) as (keyof typeof TEXT_LIMITS)[]) {
    texts[key] = text(values[key]);
    if (texts[key].length > TEXT_LIMITS[key]) errors[key] = tr('Use {0} characters or fewer.', TEXT_LIMITS[key]);
  }
  if (texts.studyStart && texts.studyEnd && texts.studyEnd < texts.studyStart) errors.studyEnd = tr('The last year cannot be before the first.');
  const photoURL = text(values.photoURL);
  if (photoURL && photoURL.length > MAX_PHOTO_LENGTH) errors.photoURL = tr('That picture is too large.');
  else if (photoURL.startsWith('data:') && !PHOTO_RE.test(photoURL)) errors.photoURL = tr('Choose a JPG, PNG or WebP picture.');

  const firstName = text(values.firstName);
  const lastName = text(values.lastName);
  return {
    errors,
    patch: {
      ...texts,
      firstName,
      lastName,
      displayName: `${firstName} ${lastName}`.trim(),
      username: text(values.username),
      birthDate: text(values.birthDate),
      photoURL,
      skills: (values.skills ?? []).slice(0, 100),
      certifications: cleanList(values.certifications ?? [], 100).map(name => ({ name })),
      interests: cleanList(values.interests ?? [], 50, 60)
    }
  };
}

/* ------------------------------------------------------------------ */
/* Completion                                                          */
/* ------------------------------------------------------------------ */

export type ProfileSection = 'personal' | 'professional' | 'skills' | 'education' | 'interests';

/**
 * The profile is complete when all of these are filled in.
 * Department, project roles, trainings and tasks are excluded because the organization owns them.
 * School, degree, field of study, years, specialization and certifications are excluded because not everyone has them.
 */
const COMPLETION_FIELDS: readonly { key: keyof UserProfile; label: string; section: ProfileSection }[] = [
  { key: 'firstName', label: tr('First name'), section: 'personal' },
  { key: 'lastName', label: tr('Last name'), section: 'personal' },
  { key: 'username', label: tr('Username'), section: 'personal' },
  { key: 'birthDate', label: tr('Date of birth'), section: 'personal' },
  { key: 'gender', label: tr('Gender'), section: 'personal' },
  { key: 'photoURL', label: tr('Profile picture'), section: 'personal' },
  { key: 'nationality', label: tr('Nationality'), section: 'personal' },
  { key: 'city', label: tr('City of residence'), section: 'personal' },
  { key: 'professionalTitle', label: tr('Professional title'), section: 'professional' },
  { key: 'professionalField', label: tr('Professional field'), section: 'professional' },
  { key: 'field', label: tr('Industry'), section: 'professional' },
  { key: 'skills', label: tr('Skills'), section: 'skills' },
  { key: 'educationLevel', label: tr('Highest education level'), section: 'education' },
  { key: 'interests', label: tr('Interests'), section: 'interests' }
];

export interface ProfileCompletion {
  percent: number;
  complete: boolean;
  missing: string[];
  sections: Record<ProfileSection, { done: number; total: number }>;
}

export function profileCompletion(profile: Partial<UserProfile> | null | undefined): ProfileCompletion {
  const sections: ProfileCompletion['sections'] = {
    personal: { done: 0, total: 0 }, professional: { done: 0, total: 0 }, skills: { done: 0, total: 0 },
    education: { done: 0, total: 0 }, interests: { done: 0, total: 0 }
  };
  const missing: string[] = [];
  for (const { key, label, section } of COMPLETION_FIELDS) {
    const value = profile?.[key];
    const filled = Array.isArray(value) ? value.length > 0 : Boolean(text(value));
    sections[section].total += 1;
    if (filled) sections[section].done += 1;
    else missing.push(label);
  }
  const total = COMPLETION_FIELDS.length;
  return {
    percent: Math.round(((total - missing.length) / total) * 100),
    complete: missing.length === 0,
    missing,
    sections
  };
}import { tr } from '../i18n/i18n.ts';


