// The built-in fields. Each field says:
//   aliases     labels / column headers that mean this field ("D.O.B", "Surname")
//   patterns    how to spot the value in free text with no label (optional)
//   normalize   turn raw text into a clean value, or null if it isn't valid
//   derive      how to compute the value from other fields when it's missing (optional)
//
// To add a built-in field, add an entry here (and to a preset if you like).
// Users can also add their own fields from the app (see custom.js).

import { ageOn, DATE_IN_TEXT_PATTERN } from '../lib/dates.js';
import {
  deobfuscateEmails, isLikelyPhone, normalizeAge, normalizeChoice, normalizeDateOfBirth,
  normalizeEmail, normalizeName, normalizePhone, normalizeText,
} from '../lib/normalize.js';

const GENDERS = {
  male: 'Male', m: 'Male', man: 'Male', boy: 'Male',
  female: 'Female', f: 'Female', woman: 'Female', girl: 'Female',
};
const MARITAL_STATUSES = {
  single: 'Single', unmarried: 'Single', 'not married': 'Single', 'never married': 'Single',
  married: 'Married', divorced: 'Divorced', separated: 'Separated',
  widowed: 'Widowed', widow: 'Widowed', widower: 'Widowed', engaged: 'Engaged',
};
const RELIGIONS = {
  christian: 'Christianity', christianity: 'Christianity',
  muslim: 'Islam', moslem: 'Islam', islam: 'Islam', islamic: 'Islam',
  traditional: 'Traditional', traditionalist: 'Traditional', 'african traditional religion': 'Traditional',
};

const firstWord = (name) => name.split(' ')[0];
const lastWord = (name) => name.split(' ').at(-1);
const wordCount = (name) => name.split(' ').length;

export const FIELD_GROUPS = ['Identity', 'Contact', 'Personal', 'Work', 'Next of kin'];

export const BUILTIN_FIELDS = [
  // ---------------------------------------------------------------- Identity
  {
    key: 'fullName',
    label: 'Full name',
    group: 'Identity',
    type: 'text',
    identity: true,
    description: "The person's full name, without titles such as Mr or Dr.",
    aliases: [
      'name', 'names', 'full name', 'fullname', 'full names', 'name in full', 'names in full',
      'applicant name', "applicant's name", 'name of applicant', 'candidate name', "candidate's name",
      'name of candidate', 'student name', "student's name", 'name of student', 'employee name',
      "employee's name", 'staff name', 'member name', "member's name", 'customer name', 'client name',
      'contact name', 'participant name', 'patient name', "patient's name", 'your name', 'your full name',
    ],
    normalize: normalizeName,
    derive: {
      from: ['firstName', 'lastName'],
      compute: ({ firstName, lastName }) => `${firstName} ${lastName}`,
    },
  },
  {
    key: 'firstName',
    label: 'First name',
    group: 'Identity',
    type: 'text',
    description: 'Given name(s). "Other names" on forms counts as first names.',
    aliases: [
      'first name', 'firstname', 'first names', 'given name', 'given names', 'forename', 'forenames',
      'other name', 'other names', 'christian name', 'fname',
    ],
    normalize: normalizeName,
    derive: {
      from: ['fullName'],
      confidence: 'low',
      compute: ({ fullName }) => (wordCount(fullName) >= 2 ? firstWord(fullName) : null),
    },
  },
  {
    key: 'lastName',
    label: 'Last name',
    group: 'Identity',
    type: 'text',
    description: 'Surname / family name.',
    aliases: ['last name', 'lastname', 'surname', 'surnames', 'family name', 'lname'],
    normalize: normalizeName,
    derive: {
      from: ['fullName'],
      confidence: 'low',
      compute: ({ fullName }) => (wordCount(fullName) >= 2 ? lastWord(fullName) : null),
    },
  },

  // ----------------------------------------------------------------- Contact
  {
    key: 'email',
    label: 'Email',
    group: 'Contact',
    type: 'text',
    identity: true,
    description: 'Email address.',
    aliases: [
      'email', 'e-mail', 'email address', 'e-mail address', 'email id', 'mail', 'personal email',
      'your email',
    ],
    patterns: [
      {
        re: /(?<![\w.%+'-])[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}(?![A-Za-z0-9-])/g,
        group: 0,
        prepare: deobfuscateEmails,
      },
    ],
    normalize: normalizeEmail,
  },
  {
    key: 'phone',
    label: 'Phone',
    group: 'Contact',
    type: 'text',
    identity: true,
    description: 'Phone number, digits only with an optional leading +.',
    aliases: [
      'phone', 'phone number', 'phone no', 'phone numbers', 'telephone', 'telephone number',
      'telephone no', 'tel', 'tel no', 'mobile', 'mobile number', 'mobile no', 'mobile phone',
      'cell', 'cell phone', 'cellphone', 'gsm', 'gsm no', 'gsm number', 'contact number',
      'contact no', 'contact phone', 'phone/gsm', 'whatsapp', 'whatsapp number', 'whatsapp no',
      'your phone', 'your phone number',
    ],
    patterns: [
      { re: /(?<![\w+])\+?\(?\d[\d\s().-]{7,20}\d(?!\d)/g, group: 0, accept: isLikelyPhone },
    ],
    normalize: normalizePhone,
  },
  {
    key: 'address',
    label: 'Address',
    group: 'Contact',
    type: 'text',
    description: 'Home or contact address.',
    aliases: [
      'address', 'home address', 'residential address', 'residence address', 'contact address',
      'permanent address', 'permanent home address', 'house address', 'postal address',
      'current address', 'present address', 'address of residence', 'residence', 'location',
      'current location',
    ],
    normalize: (raw) => normalizeText(raw, { maxLength: 200, fixCaps: true }),
  },

  // ---------------------------------------------------------------- Personal
  {
    key: 'age',
    label: 'Age',
    group: 'Personal',
    type: 'number',
    description: 'Age in whole years. Worked out from the date of birth when not stated.',
    aliases: ['age', 'age in years', 'current age', 'present age'],
    patterns: [
      { re: /\b(\d{1,3})\s*-?\s*(?:years?|yrs?)\s*-?\s*(?:old|of\s+age)\b/gi, group: 1 },
      { re: /\baged\s+(?:about\s+|around\s+)?(\d{1,3})\b/gi, group: 1 },
      {
        re: /\b((?:twenty|thirty|fou?rty|fifty|sixty|seventy|eighty|ninety|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)(?:[\s-](?:one|two|three|four|five|six|seven|eight|nine))?)\s+years?\s+old\b/gi,
        group: 1,
      },
    ],
    normalize: normalizeAge,
    derive: {
      from: ['dateOfBirth'],
      compute: ({ dateOfBirth }, ctx) => {
        const age = ageOn(dateOfBirth, ctx.today);
        return age >= 0 && age <= 120 ? age : null;
      },
    },
  },
  {
    key: 'dateOfBirth',
    label: 'Date of birth',
    group: 'Personal',
    type: 'date',
    description: 'Date of birth as YYYY-MM-DD.',
    aliases: [
      'date of birth', 'dob', 'd.o.b', 'birth date', 'birthdate', 'birthday', 'date born', 'born',
      'born on',
    ],
    patterns: [
      { re: new RegExp(`\\bborn\\b[^\\n;]{0,25}?(${DATE_IN_TEXT_PATTERN})`, 'gi'), group: 1 },
      {
        re: new RegExp(`\\b(?:d\\.?\\s?o\\.?\\s?b\\.?|date\\s+of\\s+birth|birth\\s*date)\\s*(${DATE_IN_TEXT_PATTERN})`, 'gi'),
        group: 1,
      },
    ],
    normalize: normalizeDateOfBirth,
  },
  {
    key: 'gender',
    label: 'Gender',
    group: 'Personal',
    type: 'text',
    description: 'Male, Female, or as written.',
    aliases: ['gender', 'sex'],
    normalize: normalizeChoice(GENDERS),
  },
  {
    key: 'maritalStatus',
    label: 'Marital status',
    group: 'Personal',
    type: 'text',
    description: 'Single, Married, Divorced, Separated, Widowed, or as written.',
    aliases: ['marital status', 'marital', 'civil status', 'marriage status'],
    normalize: normalizeChoice(MARITAL_STATUSES),
  },
  {
    key: 'nationality',
    label: 'Nationality',
    group: 'Personal',
    type: 'text',
    description: 'Nationality or citizenship.',
    aliases: ['nationality', 'citizenship', 'country of citizenship', 'country of origin'],
    normalize: (raw) => normalizeText(raw, { maxLength: 60, fixCaps: true, words: true }),
  },
  {
    key: 'stateOfOrigin',
    label: 'State of origin',
    group: 'Personal',
    type: 'text',
    description: 'State (or region) of origin.',
    aliases: ['state of origin', 'state of origin/lga', 'home state', 'origin'],
    // "Anambra/Nnewi North" (state/LGA) keeps the state part.
    normalize: (raw) => normalizeText(String(raw ?? '').split('/')[0], { maxLength: 60, fixCaps: true, words: true }),
  },
  {
    key: 'religion',
    label: 'Religion',
    group: 'Personal',
    type: 'text',
    description: 'Religion, e.g. Christianity, Islam, Traditional.',
    aliases: ['religion', 'faith', 'religious affiliation'],
    normalize: normalizeChoice(RELIGIONS, 60),
  },

  // -------------------------------------------------------------------- Work
  {
    key: 'occupation',
    label: 'Occupation',
    group: 'Work',
    type: 'text',
    description: 'Occupation, profession or job title.',
    aliases: [
      'occupation', 'profession', 'job title', 'job', 'position', 'designation', 'role',
      'current occupation', 'present occupation', 'current position',
    ],
    normalize: (raw) => normalizeText(raw, { maxLength: 80, fixCaps: true, words: true }),
  },

  // ------------------------------------------------------------- Next of kin
  {
    key: 'nextOfKinName',
    label: 'Next of kin',
    group: 'Next of kin',
    type: 'text',
    description: "The next of kin's (or emergency contact's) name.",
    aliases: [
      'next of kin', 'next-of-kin', "next of kin's name", 'next of kin name', 'name of next of kin',
      'nok', 'nok name', 'emergency contact', 'emergency contact name', 'name of emergency contact',
    ],
    normalize: normalizeName,
  },
  {
    key: 'nextOfKinRelationship',
    label: 'Next of kin relationship',
    group: 'Next of kin',
    type: 'text',
    description: 'How the next of kin is related to the person (Mother, Brother...).',
    aliases: [
      'relationship to next of kin', 'relationship with next of kin', 'next of kin relationship',
      "next of kin's relationship", 'nok relationship', 'relationship with nok', 'relationship to nok',
    ],
    // Plain "Relationship:" only counts inside a next-of-kin section.
    contextAliases: {
      nextOfKin: ['relationship', 'relation', 'relationship to applicant', 'relationship with applicant'],
    },
    normalize: (raw) => normalizeText(raw, { maxLength: 40, fixCaps: true, words: true }),
  },
  {
    key: 'nextOfKinPhone',
    label: 'Next of kin phone',
    group: 'Next of kin',
    type: 'text',
    description: "The next of kin's phone number.",
    aliases: [
      'next of kin phone', 'next of kin phone number', "next of kin's phone", 'next of kin number',
      'next of kin tel', 'next of kin mobile', 'next of kin contact', 'next of kin gsm',
      'phone of next of kin', 'phone number of next of kin', 'nok phone', 'nok number', 'nok tel',
      'emergency contact phone', 'emergency contact number', 'emergency phone', 'emergency number',
    ],
    normalize: normalizePhone,
  },
];

const ALL_KEYS = BUILTIN_FIELDS.map((f) => f.key);

export const PRESETS = [
  { id: 'basic', label: 'Basic bio data', fields: ['fullName', 'email', 'phone', 'age'] },
  { id: 'contact', label: 'Contact details', fields: ['fullName', 'email', 'phone', 'address'] },
  {
    id: 'form',
    label: 'Full bio-data form',
    fields: ALL_KEYS.filter((key) => key !== 'firstName' && key !== 'lastName'),
  },
  { id: 'all', label: 'Everything', fields: ALL_KEYS },
];

export const DEFAULT_PRESET = 'basic';
