// Word lists that steer the rules extractor. They live in one file so they are
// easy to extend: add a word here and every document benefits.

/**
 * Section headings. Inside a "Next of kin" section, generic labels such as
 * "Name:" and "Phone:" belong to the next of kin. Inside an "other people"
 * section (referees, guarantors, parents...) values are skipped, so those
 * people don't get mixed into the main person's record.
 * Any other recognised heading switches back to the main person.
 */
export const SECTION_HEADINGS = {
  nextOfKin: [
    'next of kin', 'next-of-kin', 'nok', 'emergency', 'emergency contact', 'emergency contacts',
    'in case of emergency', 'in case of emergency contact', 'contact in case of emergency',
    'person to contact in case of emergency',
  ],
  other: [
    'referee', 'referees', 'reference', 'references', 'guarantor', 'guarantors',
    'parent', 'parents', 'guardian', 'guardians', 'parent/guardian', 'parents/guardians',
    'parent or guardian', 'sponsor', 'sponsors', 'witness', 'witnesses', 'spouse', 'father',
    'mother', 'family', 'dependants', 'dependents', 'children', 'beneficiary', 'beneficiaries',
  ],
  main: [
    'personal', 'bio', 'bio data', 'biodata', 'bio-data', 'profile', 'personal profile', 'contact',
    'contacts', 'about me', 'summary', 'objective', 'career objective', 'education',
    'educational background', 'academic qualifications', 'qualifications', 'work experience',
    'experience', 'employment history', 'employment', 'skills', 'hobbies', 'interests',
    'languages', 'certifications', 'achievements', 'declaration', 'applicant', 'candidate',
    'student', 'employee',
  ],
};

/** Words dropped from the end of a heading before it is looked up ("Referee Details" -> "referee"). */
export const HEADING_FILLERS = new Set([
  'details', 'detail', 'information', 'info', 'data', 'particulars', 'section', 'form',
  'record', 'records', 'person', 'persons',
]);

/** An ALL-CAPS line containing one of these words is treated as a heading. */
export const HEADING_KEYWORDS = new Set([
  'details', 'information', 'info', 'data', 'history', 'background', 'experience', 'education',
  'qualification', 'qualifications', 'skills', 'profile', 'summary', 'objective', 'declaration',
  'particulars', 'records', 'section', 'part', 'hobbies', 'interests', 'achievements',
  'certifications', 'languages', 'employment', 'career', 'academic', 'personal',
]);

/**
 * Labels that are not fields but appear on forms. They are still recognised so
 * that, on a line like "Name: Ada Obi  Place of Birth: Enugu", the name stops
 * before "Place of Birth". A custom field with the same label takes priority.
 */
export const IGNORED_LABELS = [
  'middle name', 'maiden name', "mother's maiden name", 'place of birth', 'birth place', 'town',
  'hometown', 'home town', 'city', 'country', 'country of residence', 'state', 'state of residence',
  'lga', 'l.g.a', 'local government', 'local government area', 'zip', 'zip code', 'postal code',
  'post code', 'signature', 'sign', 'date', 'title', 'passport', 'passport no', 'passport number',
  'height', 'weight', 'blood group', 'genotype', 'hobbies', 'hobby', 'interests', 'languages',
  'language', 'id', 'id no', 'id number', 'nin', 'bvn', 'ssn', 'tin', 'reg no', 'registration number',
  'matric no', 'matric number', 'student id', 'staff id', 'employee id', 'department', 'faculty',
  'level', 'class', 'course', 'programme', 'program', 'school', 'institution', 'university',
  'company', 'employer', 'organisation', 'organization', 'office address', 'work address',
  'business address', 'office phone', 'work phone', 'website', 'linkedin', 'twitter', 'facebook',
  'instagram', 'skype', 'fax', 'salary', 'qualification', 'highest qualification', 'grade', 'year',
  'session', 'semester', 'remarks', 'comment', 'comments', 'note', 'notes', 'username', 'user name',
  'job location', 'preferred location', 'preferred job location', 'account number', 'account no',
];

/**
 * A word right before a generic label that makes the label about someone or
 * something else: "Father's Name", "Company Address", "Alternative Phone".
 * Those values are ignored instead of filling the person's own fields.
 */
export const QUALIFIERS = new Set([
  'father', 'mother', 'parent', 'parents', 'guardian', 'guardians', 'spouse', 'husband', 'wife',
  'son', 'daughter', 'child', 'children', 'brother', 'sister', 'sibling', 'siblings', 'uncle',
  'aunt', 'aunty', 'auntie', 'cousin', 'nephew', 'niece', 'grandfather', 'grandmother',
  'grandparent', 'partner', 'fiance', 'fiancee', 'maiden', 'middle', 'kin', 'nok', 'emergency',
  'referee', 'referees', 'reference', 'guarantor', 'guarantors', 'witness', 'sponsor', 'sponsors',
  'company', 'business', 'employer', 'employers', 'office', 'work', 'school', 'institution',
  'university', 'college', 'organisation', 'organization', 'church', 'mosque', 'bank', 'account',
  'user', 'previous', 'former', 'old', 'alternative', 'alternate', 'other', 'second', 'secondary',
  '2nd', 'extra', 'additional', 'landlord', 'supervisor', 'manager', 'principal',
]);

/** Small words that can sit inside a qualifier phrase ("Next of Kin Address"). */
export const JOINERS = new Set(['of', 'the', 'in', 'case', 'to', 'contact', 'person', 'next', 'details', 'for', 'and', 'or']);

/** Words that put a column (or a nested JSON key) about the next of kin: "nextOfKin › phone". */
export const KIN_WORDS = new Set(['kin', 'nok', 'emergency']);

/** Possessives that still mean the main person ("Applicant's Phone"). */
export const SELF_WORDS = new Set([
  'applicant', 'candidate', 'student', 'pupil', 'employee', 'staff', 'member', 'customer',
  'client', 'patient', 'participant', 'worker', 'person', 'individual', 'trainee', 'intern',
]);

/** Words that rule a line out as someone's name. */
export const NAME_STOPWORDS = new Set([
  'curriculum', 'vitae', 'resume', 'résumé', 'cv', 'profile', 'personal', 'summary', 'objective',
  'objectives', 'career', 'experience', 'experiences', 'education', 'educational', 'skills',
  'skill', 'references', 'reference', 'referees', 'referee', 'contact', 'contacts', 'information',
  'info', 'details', 'data', 'bio', 'biodata', 'form', 'application', 'page', 'address', 'phone',
  'email', 'name', 'names', 'date', 'birth', 'street', 'road', 'avenue', 'close', 'crescent',
  'lane', 'drive', 'way', 'estate', 'state', 'local', 'government', 'area', 'university',
  'college', 'school', 'academy', 'institute', 'polytechnic', 'limited', 'ltd', 'plc', 'company',
  'enterprise', 'enterprises', 'ventures', 'services', 'group', 'bank', 'church', 'mosque',
  'ministry', 'department', 'faculty', 'office', 'hospital', 'clinic', 'federal', 'republic',
  'work', 'history', 'employment', 'qualifications', 'qualification', 'certificate',
  'certificates', 'achievements', 'hobbies', 'interests', 'languages', 'declaration',
  'signature', 'next', 'kin', 'emergency', 'guarantor', 'parent', 'guardian', 'section', 'part',
  'the', 'and', 'of', 'for', 'to', 'in', 'at', 'on', 'with', 'by', 'from', 'dear', 'sir', 'madam',
  'yours', 'faithfully', 'sincerely', 'regards', 'thank', 'thanks', 'mobile', 'gsm', 'male',
  'female', 'single', 'married', 'nationality', 'religion', 'occupation', 'gender', 'age',
  'engineer', 'manager', 'officer', 'developer', 'teacher', 'student', 'nurse', 'doctor',
  'accountant', 'director', 'assistant', 'consultant', 'analyst', 'designer', 'technician',
]);

/** Words that describe a relationship ("Mother", "Brother-in-law"). */
export const RELATIONSHIP_WORDS = new Set([
  'father', 'mother', 'brother', 'sister', 'son', 'daughter', 'husband', 'wife', 'spouse',
  'uncle', 'aunt', 'aunty', 'auntie', 'cousin', 'nephew', 'niece', 'grandfather', 'grandmother',
  'grandparent', 'grandson', 'granddaughter', 'guardian', 'friend', 'fiance', 'fiancee',
  'partner', 'parent', 'sibling', 'relative', 'stepfather', 'stepmother', 'stepbrother',
  'stepsister', 'in-law', 'dad', 'mum', 'mom',
]);

/** Inside a next-of-kin section, these fields are redirected to the next-of-kin fields. */
export const NEXT_OF_KIN_REMAP = {
  fullName: 'nextOfKinName',
  phone: 'nextOfKinPhone',
  nextOfKinName: 'nextOfKinName',
  nextOfKinPhone: 'nextOfKinPhone',
  nextOfKinRelationship: 'nextOfKinRelationship',
};
