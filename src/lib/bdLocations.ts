// Bangladesh district aliases, zone/thana directories, and smart address parser
// for automatic District -> Zone -> Area detection from full delivery addresses.

export interface BdZoneCatalogEntry {
  zone: string;
  aliases: string[];
  areas: string[];
}

export interface BdParsedAddress {
  district: string | null;
  zone: string | null;
  area: string | null;
  matched: boolean;
}

export const BD_DISTRICT_ALIASES: Record<string, string> = {
  dhaka: 'Dhaka',
  dacca: 'Dhaka',
  savar: 'Dhaka',
  ashulia: 'Dhaka',
  keraniganj: 'Dhaka',
  keranigonj: 'Dhaka',
  dhamrai: 'Dhaka',
  gazipur: 'Gazipur',
  tongi: 'Gazipur',
  joydebpur: 'Gazipur',
  joydepur: 'Gazipur',
  konabari: 'Gazipur',
  kashimpur: 'Gazipur',
  kaliakoir: 'Gazipur',
  sreepur: 'Gazipur',
  mawna: 'Gazipur',
  narayanganj: 'Narayanganj',
  narayangonj: 'Narayanganj',
  siddhirganj: 'Narayanganj',
  fatullah: 'Narayanganj',
  rupganj: 'Narayanganj',
  rupgonj: 'Narayanganj',
  sonargaon: 'Narayanganj',
  araihazar: 'Narayanganj',
  chattogram: 'Chattogram',
  chittagong: 'Chattogram',
  ctg: 'Chattogram',
  bhatiari: 'Chattogram',
  sitakunda: 'Chattogram',
  hathazari: 'Chattogram',
  patiya: 'Chattogram',
  fatikchhari: 'Chattogram',
  mirsharai: 'Chattogram',
  sylhet: 'Sylhet',
  cumilla: 'Cumilla',
  comilla: 'Cumilla',
  rajshahi: 'Rajshahi',
  khulna: 'Khulna',
  barishal: 'Barishal',
  barisal: 'Barishal',
  rangpur: 'Rangpur',
  mymensingh: 'Mymensingh',
  bogura: 'Bogura',
  bogra: 'Bogura',
  jashore: 'Jashore',
  jessore: 'Jashore',
  brahmanbaria: 'Brahmanbaria',
  bbaria: 'Brahmanbaria',
  chandpur: 'Chandpur',
  feni: 'Feni',
  noakhali: 'Noakhali',
  lakshmipur: 'Lakshmipur',
  luxmipur: 'Lakshmipur',
  laxmipur: 'Lakshmipur',
  coxsbazar: "Cox's Bazar",
  "cox's bazar": "Cox's Bazar",
  coxs: "Cox's Bazar",
  tangail: 'Tangail',
  narsingdi: 'Narsingdi',
  narshingdi: 'Narsingdi',
  manikganj: 'Manikganj',
  munshiganj: 'Munshiganj',
  faridpur: 'Faridpur',
  madaripur: 'Madaripur',
  gopalganj: 'Gopalganj',
  shariatpur: 'Shariatpur',
  rajbari: 'Rajbari',
  kishoreganj: 'Kishoreganj',
  jamalpur: 'Jamalpur',
  sherpur: 'Sherpur',
  netrokona: 'Netrokona',
  pabna: 'Pabna',
  sirajganj: 'Sirajganj',
  natore: 'Natore',
  naogaon: 'Naogaon',
  chapainawabganj: 'Chapainawabganj',
  chapai: 'Chapainawabganj',
  joypurhat: 'Joypurhat',
  dinajpur: 'Dinajpur',
  thakurgaon: 'Thakurgaon',
  panchagarh: 'Panchagarh',
  nilphamari: 'Nilphamari',
  saidpur: 'Nilphamari',
  lalmonirhat: 'Lalmonirhat',
  kurigram: 'Kurigram',
  gaibandha: 'Gaibandha',
  kushtia: 'Kushtia',
  jhenaidah: 'Jhenaidah',
  magura: 'Magura',
  narail: 'Narail',
  chuadanga: 'Chuadanga',
  meherpur: 'Meherpur',
  satkhira: 'Satkhira',
  bagerhat: 'Bagerhat',
  patuakhali: 'Patuakhali',
  bhola: 'Bhola',
  pirojpur: 'Pirojpur',
  barguna: 'Barguna',
  jhalokati: 'Jhalokati',
  habiganj: 'Habiganj',
  moulvibazar: 'Moulvibazar',
  maulvibazar: 'Moulvibazar',
  sunamganj: 'Sunamganj',
  rangamati: 'Rangamati',
  bandarban: 'Bandarban',
  khagrachhari: 'Khagrachhari',
  khagrachari: 'Khagrachhari',
};

export const BD_ZONES_BY_DISTRICT: Record<string, BdZoneCatalogEntry[]> = {
  Dhaka: [
    {
      zone: 'Uttara',
      aliases: ['uttara', 'uttora', 'azampur', 'diabari', 'abdullahpur', 'house building'],
      areas: [
        'Sector 1',
        'Sector 3',
        'Sector 4',
        'Sector 5',
        'Sector 6',
        'Sector 7',
        'Sector 8',
        'Sector 9',
        'Sector 10',
        'Sector 11',
        'Sector 12',
        'Sector 13',
        'Sector 14',
        'Sector 15',
        'Sector 18',
        'Azampur',
        'Diabari',
        'Abdullahpur',
        'Jashimuddin',
        'Rajlokkhi',
        'Uttarkhan',
        'Dakshinkhan',
      ],
    },
    {
      zone: 'Mirpur',
      aliases: ['mirpur', 'pallabi', 'kazipara', 'shewrapara', 'rupnagar', 'kafrul', 'kalshi'],
      areas: [
        'Mirpur 1',
        'Mirpur 2',
        'Mirpur 6',
        'Mirpur 7',
        'Mirpur 10',
        'Mirpur 11',
        'Mirpur 12',
        'Mirpur 13',
        'Mirpur 14',
        'DOHS Mirpur',
        'Pallabi',
        'Kazipara',
        'Shewrapara',
        'Rupnagar',
        'Monipur',
        'Pirerbagh',
        'Kalshi',
        'Paikpara',
      ],
    },
    {
      zone: 'Dhanmondi',
      aliases: ['dhanmondi', 'dhanmandi', 'shankar', 'jigatola', 'zigatola', 'kalabagan', 'kolabagan'],
      areas: [
        'Dhanmondi 27',
        'Dhanmondi 32',
        'Dhanmondi 15',
        'Jigatola',
        'Shankar',
        'Kalabagan',
        'Lake Circus',
        'Satmasjid Road',
        'Green Road',
        'Sobhanbag',
      ],
    },
    {
      zone: 'Mohammadpur',
      aliases: ['mohammadpur', 'lalmatia', 'adabor', 'bosila', 'boshila', 'tajmahal road', 'shyamoli', 'shamoly'],
      areas: [
        'Tajmahal Road',
        'Lalmatia',
        'Adabor',
        'Shyamoli',
        'Bosila',
        'Asad Gate',
        'Town Hall',
        'Japan Garden City',
        'Kaderabad Housing',
        'PC Culture Housing',
      ],
    },
    {
      zone: 'Gulshan',
      aliases: ['gulshan', 'niketan'],
      areas: ['Gulshan 1', 'Gulshan 2', 'Niketan', 'Police Plaza', 'Gulshan Circle'],
    },
    {
      zone: 'Banani',
      aliases: ['banani', 'bonani'],
      areas: ['Banani', 'Banani DOHS', 'Chairman Bari', 'Kemal Ataturk'],
    },
    {
      zone: 'Baridhara',
      aliases: ['baridhara', 'nadda', 'kalachandpur'],
      areas: ['Baridhara Diplomatic', 'Baridhara DOHS', 'Baridhara J Block', 'Nadda', 'Kalachandpur'],
    },
    {
      zone: 'Bashundhara R/A',
      aliases: ['bashundhara', 'basundhara'],
      areas: ['Block A', 'Block B', 'Block C', 'Block D', 'Block E', 'Block F', 'Block G', 'Block H', 'Block I', 'Apollo Road'],
    },
    {
      zone: 'Badda & Aftabnagar',
      aliases: ['badda', 'aftabnagar', 'merul', 'satarkul'],
      areas: ['Uttar Badda', 'Madhya Badda', 'Merul Badda', 'Aftabnagar', 'Satarkul', 'Link Road'],
    },
    {
      zone: 'Rampura & Banasree',
      aliases: [
        'rampura',
        'west rampura',
        'east rampura',
        'rampura kacha bazar',
        'banasree',
        'bonosree',
        'bonoshree',
        'ulon',
        'haji para',
        'meradia',
      ],
      areas: [
        'West Rampura',
        'East Rampura',
        'Rampura Kacha Bazar',
        'Rampura',
        'Banasree',
        'Banasree Block A-G',
        'South Banasree',
        'Ulon Road',
        'Haji Para',
        'Meradia',
        'Mahanagar Project',
      ],
    },
    {
      zone: 'Khilgaon & Malibagh',
      aliases: ['khilgaon', 'malibagh', 'moghbazar', 'mouchak', 'shantinagar', 'basabo', 'bashabo', 'shajahanpur'],
      areas: ['Khilgaon Taltola', 'Malibagh', 'Mouchak', 'Moghbazar', 'Shantinagar', 'Siddheswari', 'Basabo', 'Goran'],
    },
    {
      zone: 'Motijheel & Paltan',
      aliases: ['motijheel', 'paltan', 'kakrail', 'fakirapool', 'kamalapur', 'arambagh', 'shahbag'],
      areas: ['Motijheel', 'Dilkusha', 'Purana Paltan', 'Naya Paltan', 'Kakrail', 'Fakirapool', 'Kamalapur', 'Shahbag'],
    },
    {
      zone: 'Tejgaon & Farmgate',
      aliases: ['tejgaon', 'farmgate', 'karwan bazar', 'kawran bazar', 'mohakhali', 'niketon', 'monipuripara'],
      areas: ['Farmgate', 'Tejgaon', 'Karwan Bazar', 'Monipuripara', 'Mohakhali', 'Mohakhali DOHS', 'Indira Road'],
    },
    {
      zone: 'Khilkhet & Nikunja',
      aliases: ['khilkhet', 'nikunja', 'kuril', 'airport'],
      areas: ['Nikunja 1', 'Nikunja 2', 'Khilkhet', 'Kuril', 'Biswa Road'],
    },
    {
      zone: 'Cantonment & Kafrul',
      aliases: ['cantonment', 'kochukhet', 'kochu khet', 'ibrahimpur', 'vasantek'],
      areas: ['Dhaka Cantonment', 'Kochukhet', 'Ibrahimpur', 'Kafrul', 'Vasantek'],
    },
    {
      zone: 'Demra',
      aliases: [
        'demra',
        'matuail',
        'shamsul haque khan',
        'shamsul haque khan school',
        'shamsul haq khan',
        'konapara',
        'sarulia',
        'staff quarter',
        'bamoil',
        'amulia',
        'tushardhara',
        'mriddha bari',
        'mridhabari',
        'dogair',
        'demra bazar',
      ],
      areas: [
        'Demra',
        'Matuail',
        'Konapara',
        'Sarulia',
        'Staff Quarter',
        'Bamoil',
        'Amulia',
        'Tushardhara',
        'Dogair',
      ],
    },
    {
      zone: 'Jatrabari',
      aliases: [
        'jatrabari',
        'shonir akhra',
        'shanir akhra',
        'sonir akhra',
        'rayerbag',
        'rayerbagh',
        'dholaipar',
        'sayedabad',
        'saidabad',
        'katherpool',
        'kazla',
        'kajla',
        'jurain',
        'postogola',
        'golapbagh',
        'dania',
        'donia',
        'shyampur',
      ],
      areas: [
        'Jatrabari',
        'Shonir Akhra',
        'Rayerbag',
        'Dholaipar',
        'Sayedabad',
        'Kazla',
        'Jurain',
        'Postogola',
        'Dania',
        'Shyampur',
      ],
    },
    {
      zone: 'Wari & Old Dhaka',
      aliases: [
        'wari',
        'old dhaka',
        'puran dhaka',
        'lalbagh',
        'chawkbazar',
        'chawk bazar',
        'islampur',
        'sadarghat',
        'bangshal',
        'bongshal',
        'kotwali',
        'gendaria',
        'sutrapur',
        'narinda',
        'tikatuli',
        'nawabpur',
        'babubazar',
        'mitford',
        'hazaribagh',
        'kamrangirchar',
      ],
      areas: [
        'Wari',
        'Lalbagh',
        'Chawkbazar',
        'Bangshal',
        'Sadarghat',
        'Islampur',
        'Gendaria',
        'Sutrapur',
        'Narinda',
        'Tikatuli',
        'Hazaribagh',
        'Kamrangirchar',
      ],
    },
    {
      zone: 'New Market & Azimpur',
      aliases: [
        'new market',
        'azimpur',
        'elephant road',
        'nilkhet',
        'katabon',
        'science lab',
        'palashi',
        'dhaka university',
        'buet',
      ],
      areas: [
        'Azimpur',
        'New Market',
        'Elephant Road',
        'Nilkhet',
        'Katabon',
        'Science Lab',
        'Palashi',
      ],
    },
    {
      zone: 'Savar & Ashulia',
      aliases: ['savar', 'ashulia', 'hemayetpur', 'aminbazar', 'epz', 'zirabo', 'jahangirnagar'],
      areas: ['Savar Bazar', 'Bank Town', 'Hemayetpur', 'Ashulia', 'Zirabo', 'DEPZ', 'Aminbazar'],
    },
    {
      zone: 'Keraniganj',
      aliases: ['keraniganj', 'keranigonj', 'arsi nagar', 'jinzira', 'hasnabad', 'konda'],
      areas: ['Keraniganj', 'Arshi Nagar', 'Jinzira', 'Hasnabad'],
    },
  ],
  Chattogram: [
    {
      zone: 'Agrabad & Halishahar',
      aliases: ['agrabad', 'halishahar', 'bandar', 'patenga', 'epz'],
      areas: ['Agrabad', 'Halishahar', 'CEPZ', 'Patenga', 'Choumuhoni', 'Barik Building'],
    },
    {
      zone: 'Nasirabad & GEC',
      aliases: ['gec', 'nasirabad', 'khulshi', '2 no gate', 'muradpur', 'sholoshahar', 'panchlaish'],
      areas: ['GEC Circle', 'Nasirabad', 'Khulshi', '2 No Gate', 'Muradpur', 'Panchlaish', 'O.R. Nizam Road'],
    },
    {
      zone: 'A.K. Khan & Pahartali',
      aliases: ['a.k. khan', 'ak khan', 'a.k khan', 'pahartali', 'cornelhat', 'colonelhat', 'alankar', 'bhatiari'],
      areas: ['A.K. Khan', 'Alankar', 'Pahartali', 'Colonelhat', 'Bhatiari', 'Faujdarhat'],
    },
    {
      zone: 'Kotwali & Chawkbazar',
      aliases: ['kotwali', 'chawkbazar', 'chawk bazar', 'anderkilla', 'new market', 'jamalkhan', 'lalkhan', 'dampara'],
      areas: ['Chawkbazar', 'Anderkilla', 'Jamalkhan', 'Lalkhan Bazar', 'Kotwali', 'Dampara'],
    },
    {
      zone: 'Oxygen & Bayezid',
      aliases: ['oxygen', 'bayezid', 'baizid', 'chandgaon', 'bahaddarhat'],
      areas: ['Oxygen', 'Bayezid Bostami', 'Bahaddarhat', 'Chandgaon R/A', 'Bakalia'],
    },
  ],
  Gazipur: [
    {
      zone: 'Tongi',
      aliases: ['tongi', 'cherag ali', 'station road', 'board bazar', 'college gate'],
      areas: ['Tongi', 'College Gate', 'Cherag Ali', 'Board Bazar', 'Ershad Nagar'],
    },
    {
      zone: 'Gazipur Sadar / Joydebpur',
      aliases: ['joydebpur', 'joydepur', 'gazipur sadar', 'chourasta', 'chowrasta', 'shib bari'],
      areas: ['Joydebpur', 'Gazipur Chowrasta', 'Shib Bari', 'Rajbari'],
    },
    {
      zone: 'Konabari & Kashimpur',
      aliases: ['konabari', 'kashimpur', 'kaliakoir', 'sreepur', 'mawna'],
      areas: ['Konabari', 'Kashimpur', 'Kaliakoir', 'Mawna', 'Sreepur'],
    },
  ],
  Narayanganj: [
    {
      zone: 'Chashara & Sadar',
      aliases: ['chashara', 'narayanganj sadar', 'bandar', 'kalir bazar'],
      areas: ['Chashara', 'Kalir Bazar', 'Cultured Road', 'Khanpur', 'Bandar'],
    },
    {
      zone: 'Siddhirganj & Fatullah',
      aliases: ['siddhirganj', 'signboard', 'sanarpar', 'fatullah', 'jalkuri'],
      areas: ['Signboard', 'Sanarpar', 'Siddhirganj', 'Fatullah', 'Jalkuri'],
    },
  ],
  Sylhet: [
    {
      zone: 'Sylhet Sadar',
      aliases: ['zindabazar', 'amberkhana', 'ambarkhana', 'shahjalal upashahar', 'upashahar', 'subidbazar', 'tilagor', 'kumarpara'],
      areas: ['Zindabazar', 'Amberkhana', 'Shahjalal Upashahar', 'Subidbazar', 'Kumarpara', 'Tilagor', 'Mirabazar'],
    },
  ],
  Cumilla: [
    {
      zone: 'Cumilla Sadar',
      aliases: ['kandirpar', 'chutura', 'chutora', 'tomson bridge', 'shashongacha', 'cumilla sadar', 'comilla sadar', 'kotbari'],
      areas: ['Kandirpar', 'Chutora', 'Tomson Bridge', 'Shashongacha', 'Kotbari', 'Ranir Bazar'],
    },
  ],
  Rajshahi: [
    {
      zone: 'Rajshahi Sadar',
      aliases: ['shaheb bazar', 'saheb bazar', 'boalia', 'motihar', 'talaimari', 'padma residential', 'upashahar'],
      areas: ['Shaheb Bazar', 'Boalia', 'Talaimari', 'Motihar', 'Rajshahi Upashahar', 'Laxmipur'],
    },
  ],
  Khulna: [
    {
      zone: 'Khulna Sadar',
      aliases: ['shib bari', 'shibbari', 'sonadanga', 'khalishpur', 'daulatpur', 'gollamari', 'nirala'],
      areas: ['Shib Bari', 'Sonadanga', 'Khalishpur', 'Daulatpur', 'Gollamari', 'Nirala'],
    },
  ],
  Barishal: [
    {
      zone: 'Barishal Sadar',
      aliases: ['bazar road', 'natullabad', 'rupatali', 'chawmatha', 'bot tala', 'battala', 'sadar road'],
      areas: ['Sadar Road', 'Bazar Road', 'Natullabad', 'Rupatali', 'Chawmatha', 'Battala'],
    },
  ],
  Rangpur: [
    {
      zone: 'Rangpur Sadar',
      aliases: ['jahaj company', 'lalbag', 'medical more', 'dhap', 'shatmatha'],
      areas: ['Jahaj Company More', 'Dhap', 'Medical More', 'Lalbag', 'Shatmatha'],
    },
  ],
  Mymensingh: [
    {
      zone: 'Mymensingh Sadar',
      aliases: ['ganginar par', 'ganginarpar', 'charpara', 'maskanda', 'town hall', 'bau'],
      areas: ['Ganginar Par', 'Charpara', 'Maskanda', 'Town Hall', 'Kewatkhali'],
    },
  ],
};

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeOrToken(haystackLower: string, keywordLower: string): boolean {
  if (!keywordLower) return false;
  const escaped = escapeRegExp(keywordLower);
  const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
  return re.test(haystackLower);
}

function detectUttaraSectorArea(text: string): string | null {
  const m = text.match(/\b(?:sector|sec|sect)\.?\s*[-:#]?\s*(\d{1,2})\b/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (num >= 1 && num <= 18) {
    return `Sector ${num}`;
  }
  return null;
}

function detectMirpurSectionArea(text: string): string | null {
  const m = text.match(/\bmirpur\s*[-:#]?\s*(\d{1,2})\b/i);
  if (!m) return null;
  const num = Number(m[1]);
  if ([1, 2, 6, 7, 10, 11, 12, 13, 14].includes(num)) {
    return `Mirpur ${num}`;
  }
  return null;
}

export function getZoneSuggestionsForDistrict(district: string): string[] {
  const canonical = BD_DISTRICT_ALIASES[district.trim().toLowerCase()] || district.trim();
  const entries = BD_ZONES_BY_DISTRICT[canonical];
  if (!entries) return [];
  return entries.map((e) => e.zone);
}

export function getAreaSuggestionsForZone(district: string, zone: string): string[] {
  const canonical = BD_DISTRICT_ALIASES[district.trim().toLowerCase()] || district.trim();
  const entries = BD_ZONES_BY_DISTRICT[canonical];
  if (!entries) return [];
  const zLower = zone.trim().toLowerCase();
  if (!zLower) {
    return entries.flatMap((e) => e.areas);
  }
  const match = entries.find(
    (e) =>
      e.zone.toLowerCase() === zLower ||
      e.zone.toLowerCase().includes(zLower) ||
      e.aliases.some((a) => zLower.includes(a))
  );
  return match ? match.areas : entries.flatMap((e) => e.areas);
}

const BD_LANDMARK_OVERRIDES: Array<{
  keywords: string[];
  district: string;
  zone: string;
  area: string;
}> = [
  {
    keywords: ['shamsul haque khan', 'shamsul haq khan', 'matuail'],
    district: 'Dhaka',
    zone: 'Demra',
    area: 'Matuail',
  },
  {
    keywords: ['konapara', 'demra bazar', 'sarulia', 'staff quarter', 'bamoil', 'amulia', 'tushardhara'],
    district: 'Dhaka',
    zone: 'Demra',
    area: 'Demra',
  },
  {
    keywords: ['shonir akhra', 'shanir akhra', 'sonir akhra'],
    district: 'Dhaka',
    zone: 'Jatrabari',
    area: 'Shonir Akhra',
  },
  {
    keywords: ['rayerbag', 'rayerbagh'],
    district: 'Dhaka',
    zone: 'Jatrabari',
    area: 'Rayerbag',
  },
  {
    keywords: ['dholaipar'],
    district: 'Dhaka',
    zone: 'Jatrabari',
    area: 'Dholaipar',
  },
];

export function parseBdAddressDetails(address: string): BdParsedAddress {
  const raw = String(address || '')
    .replace(/['"`’‘]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (raw.length < 3) {
    return { district: null, zone: null, area: null, matched: false };
  }
  const lower = raw.toLowerCase();

  // 1. Direct district / major city mention (longest alias first)
  let detectedDistrict: string | null = null;
  const aliasKeys = Object.keys(BD_DISTRICT_ALIASES).sort((a, b) => b.length - a.length);
  for (const key of aliasKeys) {
    if (containsWholeOrToken(lower, key)) {
      detectedDistrict = BD_DISTRICT_ALIASES[key];
      break;
    }
  }

  // 2. Check high-precision landmark overrides (longest keyword first)
  for (const lm of BD_LANDMARK_OVERRIDES) {
    const sortedKw = [...lm.keywords].sort((a, b) => b.length - a.length);
    if (sortedKw.some((kw) => containsWholeOrToken(lower, kw))) {
      return {
        district: detectedDistrict || lm.district,
        zone: lm.zone,
        area: lm.area,
        matched: true,
      };
    }
  }

  // 3. Score zones & areas across districts (prioritizing detectedDistrict if already found)
  const districtNames = detectedDistrict
    ? [
        detectedDistrict,
        ...Object.keys(BD_ZONES_BY_DISTRICT).filter((d) => d !== detectedDistrict),
      ]
    : Object.keys(BD_ZONES_BY_DISTRICT);

  let bestScore = -1;
  let bestDistrict: string | null = detectedDistrict;
  let detectedZone: string | null = null;
  let detectedArea: string | null = null;

  for (const distName of districtNames) {
    const entries = BD_ZONES_BY_DISTRICT[distName] || [];
    const distBonus = detectedDistrict === distName ? 50 : 0;

    for (const entry of entries) {
      let matchedArea: string | null = null;
      let matchedScore = -1;

      // Longest area name match wins higher specificity
      const sortedAreas = [...entry.areas].sort((a, b) => b.length - a.length);
      for (const areaName of sortedAreas) {
        if (containsWholeOrToken(lower, areaName.toLowerCase())) {
          matchedArea = areaName;
          matchedScore = distBonus + 100 + areaName.length;
          break;
        }
      }

      // Check zone aliases (longest first)
      const sortedAliases = [...entry.aliases].sort((a, b) => b.length - a.length);
      for (const alias of sortedAliases) {
        if (containsWholeOrToken(lower, alias)) {
          const aliasScore = distBonus + 80 + alias.length;
          if (aliasScore > matchedScore) {
            matchedScore = aliasScore;
          }
          break;
        }
      }

      if (matchedScore > bestScore) {
        bestScore = matchedScore;
        if (!detectedDistrict) bestDistrict = distName;
        detectedZone = entry.zone;
        detectedArea = matchedArea;
      }
    }
  }

  // Special patterns like "uttara sec 7" or "mirpur 10"
  const uttaraSec = detectUttaraSectorArea(raw);
  if (uttaraSec && (!bestDistrict || bestDistrict === 'Dhaka')) {
    bestDistrict = 'Dhaka';
    detectedZone = 'Uttara';
    detectedArea = uttaraSec;
  }

  const mirpurSec = detectMirpurSectionArea(raw);
  if (mirpurSec && (!bestDistrict || bestDistrict === 'Dhaka')) {
    bestDistrict = 'Dhaka';
    detectedZone = 'Mirpur';
    detectedArea = mirpurSec;
  }

  return {
    district: bestDistrict,
    zone: detectedZone,
    area: detectedArea,
    matched: Boolean(bestDistrict || detectedZone || detectedArea),
  };
}
