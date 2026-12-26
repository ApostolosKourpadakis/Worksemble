/* Worksemble shared catalogues: skills, education levels, genders and other fixed lists.
 * Classic IIFE attached to window.Worksemble (loaded before the modules in main.js).
 * These lists are product constants; per-Team custom entries are stored alongside them. */
window.Worksemble = window.Worksemble || {};

window.Worksemble.Catalog = (() => {
  // 44 predefined skills + custom (see docs/02-people-profile-and-skills.md).
  const SKILLS = [
    'Marketing',
    'Sales',
    'Accounting',
    'Human Resources',
    'Advertising',
    'Branding',
    'Photoshop',
    'Data Analysis',
    'Front-end Development',
    'Back-end Development',
    'Full Stack Development',
    'Business Planning',
    'Business Intelligence (BI)',
    'Communication',
    'Graphic Design',
    'Research & Development (R&D)',
    'Editing',
    'Event Planning',
    'Microsoft Office Tools',
    'AI Tools',
    'Product Management',
    'Leadership',
    'Copywriting',
    'IT Operations',
    'Logistics Management',
    'Social Media Management',
    'Negotiations',
    'Operations Management',
    'Strategy',
    'Public Relations',
    'Quality Assurance',
    'Risk Management',
    'Public Speaking',
    'Teamwork',
    'UI/UX Design',
    'Video Production',
    'Photography',
    'Web Development',
    'Creative Writing',
    'Content Creation',
    'Statistical Analysis',
    'Market Research',
    'Cross-Cultural Competence',
    'Time Management'
  ];

  const GENDERS = ['Female', 'Male', 'Non-binary', 'Prefer not to say', 'Self-described'];

  const NATIONALITIES = [
    'Afghan', 'Albanian', 'Algerian', 'American', 'Andorran', 'Angolan', 'Antiguan and Barbudan',
    'Argentine', 'Armenian', 'Australian', 'Austrian', 'Azerbaijani', 'Bahamian', 'Bahraini',
    'Bangladeshi', 'Barbadian', 'Belarusian', 'Belgian', 'Belizean', 'Beninese', 'Bhutanese',
    'Bolivian', 'Bosnian and Herzegovinian', 'Botswanan', 'Brazilian', 'British', 'Bruneian',
    'Bulgarian', 'Burkinabe', 'Burundian', 'Cambodian', 'Cameroonian', 'Canadian', 'Cape Verdean',
    'Central African', 'Chadian', 'Chilean', 'Chinese', 'Colombian', 'Comorian',
    'Congolese (Democratic Republic of the Congo)', 'Congolese (Republic of the Congo)',
    'Costa Rican', 'Croatian', 'Cuban', 'Cypriot', 'Czech', 'Danish', 'Djiboutian', 'Dominican',
    'Dutch', 'East Timorese', 'Ecuadorian', 'Egyptian', 'Emirati', 'Equatorial Guinean', 'Eritrean',
    'Estonian', 'Eswatini', 'Ethiopian', 'Fijian', 'Filipino', 'Finnish', 'French', 'Gabonese',
    'Gambian', 'Georgian', 'German', 'Ghanaian', 'Greek', 'Grenadian', 'Guatemalan', 'Guinean',
    'Guinea-Bissauan', 'Guyanese', 'Haitian', 'Honduran', 'Hungarian', 'Icelandic', 'Indian',
    'Indonesian', 'Iranian', 'Iraqi', 'Irish', 'Israeli', 'Italian', 'Ivorian', 'Jamaican',
    'Japanese', 'Jordanian', 'Kazakh', 'Kenyan', 'Kittitian and Nevisian', 'Kosovar', 'Kuwaiti',
    'Kyrgyz', 'Lao', 'Latvian', 'Lebanese', 'Liberian', 'Libyan', 'Liechtensteiner', 'Lithuanian',
    'Luxembourgish', 'Malagasy', 'Malawian', 'Malaysian', 'Maldivian', 'Malian', 'Maltese',
    'Marshallese', 'Mauritanian', 'Mauritian', 'Mexican', 'Micronesian', 'Moldovan', 'Monegasque',
    'Mongolian', 'Montenegrin', 'Moroccan', 'Mozambican', 'Myanmar', 'Namibian', 'Nauruan',
    'Nepalese', 'New Zealander', 'Nicaraguan', 'Nigerian', 'Nigerien', 'North Korean',
    'North Macedonian', 'Norwegian', 'Omani', 'Pakistani', 'Palauan', 'Palestinian', 'Panamanian',
    'Papua New Guinean', 'Paraguayan', 'Peruvian', 'Polish', 'Portuguese', 'Qatari', 'Romanian',
    'Russian', 'Rwandan', 'Saint Lucian', 'Salvadoran', 'Sammarinese', 'Samoan', 'Saudi',
    'Senegalese', 'Serbian', 'Seychellois', 'Sierra Leonean', 'Singaporean', 'Slovak', 'Slovenian',
    'Solomon Islander', 'Somali', 'South African', 'South Korean', 'South Sudanese', 'Spanish',
    'Sri Lankan', 'Sudanese', 'Surinamese', 'Swedish', 'Swiss', 'Syrian', 'Taiwanese', 'Tajik',
    'Tanzanian', 'Thai', 'Togolese', 'Tongan', 'Trinidadian and Tobagonian', 'Tunisian', 'Turkish',
    'Turkmen', 'Tuvaluan', 'Ugandan', 'Ukrainian', 'Uruguayan', 'Uzbek', 'Vanuatuan', 'Vatican',
    'Venezuelan', 'Vietnamese', 'Yemeni', 'Zambian', 'Zimbabwean'
  ];

  const EDUCATION_LEVELS = [
    'High School',
    'Some College',
    'Associate Degree',
    "Bachelor's Degree",
    "Master's Degree",
    'Doctorate (PhD)',
    'Professional Certificate',
    'Other'
  ];

  const MODULE_CATEGORIES = [
    'Onboarding',
    'Customer Service',
    'Sales',
    'Marketing',
    'Administrative',
    'Human Resources',
    'Operational',
    'Supportive',
    'Role-Specific',
    'Compliance',
    'Growth',
    'Custom'
  ];

  // Professional fields used by Goals and profile details (10-20 predefined + Custom).
  const PROFESSIONAL_FIELDS = [
    'Finance',
    'Marketing',
    'Engineering',
    'Human Resources',
    'Design',
    'Data & Analytics',
    'Operations',
    'Sales',
    'Legal',
    'Product',
    'Research',
    'Education',
    'Healthcare',
    'Customer Success',
    'Information Technology',
    'Other'
  ];

  const EVENT_TYPES = [
    'Group Meeting',
    'Department Meeting',
    'Training Session',
    'Deadline',
    'Workshop',
    'Feedback',
    'In-person Event',
    'Custom'
  ];

  return { SKILLS, GENDERS, NATIONALITIES, EDUCATION_LEVELS, MODULE_CATEGORIES, EVENT_TYPES, PROFESSIONAL_FIELDS };
})();
