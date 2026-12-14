/**
 * Deterministic Natural-Language -> `AskQueryDSL` Parser (`src/ask/nl-parser.ts`)
 *
 * Translates plain-English questions about Sam's 2025 into the Section 6.3 Query DSL
 * deterministically for instant offline execution and no-API-key fallback mode.
 * Also provides the structured chip-builder -> `AskQueryDSL` constructor.
 */

import { CATEGORY_LABELS } from '../design/palette.js';
import {
  DEFAULT_B2B_CATEGORY_LABELS,
  type Category,
  type Direction,
  type Transaction,
} from '../../contracts/data.js';
import type {
  AskQueryDSL,
  QueryFilters,
  QueryGroupBy,
  QueryMeasure,
} from '../../contracts/query.js';
import { CANONICAL_MERCHANT_SPECS } from './executor.js';
import { checkQuestionAnswerability, createDefaultFilters } from './validator.js';

export const MONTH_DAYS_2025 = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function getMonthDays(year: number): readonly number[] {
  const isLeap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return isLeap ? [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] : MONTH_DAYS_2025;
}

export const MONTH_NAMES_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
] as const;

export const MONTH_NAMES_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
] as const;

export const WEEKDAY_NAMES_FULL = [
  'วันจันทร์',
  'วันอังคาร',
  'วันพุธ',
  'วันพฤหัสบดี',
  'วันศุกร์',
  'วันเสาร์',
  'วันอาทิตย์',
] as const;

const EN_MONTH_NAMES_FULL = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
] as const;

const EN_MONTH_NAMES_SHORT = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
] as const;

interface CategoryPatternRule {
  category: Category;
  patterns: readonly RegExp[];
}

/**
 * Synonym rules for all 17 categories in order of specificity (Consumer + B2B + Thai).
 */
const CATEGORY_RULES: readonly CategoryPatternRule[] = [
  {
    category: 'takeaway',
    patterns: [
      /\b(takeaways?|take-aways?|takeouts?|take-outs?|uber\s*eats|food\s+delivery|deliveries|fast\s+food|catering|on-demand\s+catering|field\s+catering)\b/i,
      /สั่งกลับบ้าน|เดลิเวอรี่|แกร็บ|ไลน์แมน|ฟู้ดแพนด้า|ส่งอาหาร|จัดเลี้ยง/,
    ],
  },
  {
    category: 'coffee',
    patterns: [
      /\b(coffees?|cafes?|cafés?|espresso|flat\s+whites?|lattes?|cappuccinos?|barista|roasters?|bagels?|team\s+fuel)\b/i,
      /กาแฟ|คาเฟ่|ลาเต้|เอสเพรสโซ|คาปูชิโน|เครื่องดื่ม|เบเกิล/,
    ],
  },
  {
    category: 'eating out',
    patterns: [
      /\b(eating\s+out|eat\s+out|dining\s+out|dining|restaurants?|bars?|pubs?|breweries|brewery|drinks|dinners?|lunches|brunch|hospitality|client\s+dinners?|team\s+dinners?)\b/i,
      /กินข้าวนอกบ้าน|ทานข้าวนอกบ้าน|ร้านอาหาร|ดินเนอร์|บุฟเฟต์|สังสรรค์|รับรองลูกค้า|มื้อเย็น|มื้อเที่ยง/,
    ],
  },
  {
    category: 'groceries',
    patterns: [
      /\b(groceries|grocery|supermarkets?|food\s+shopping|food\s+shops?|workplace\s+ops|office\s+ops|office\s+supplies|pantry)\b/i,
      /ของชำ|ซูเปอร์มาร์เก็ต|ซุปเปอร์|ของใช้ในบ้าน|ของกิน|อุปกรณ์สำนักงาน/,
    ],
  },
  {
    category: 'travel',
    patterns: [
      /\b(travel|travelling|traveling|flights?|airlines?|holidays?|vacations?|trips?|hotels?|accommodations?|getaways?|touring|executive\s+travel|airfare|lodging)\b/i,
      /ท่องเที่ยว|เที่ยวบิน|ตั๋วเครื่องบิน|สายการบิน|โรงแรม|ที่พัก|ทริป|เดินทางต่างจังหวัด|ต่างประเทศ/,
    ],
  },
  {
    category: 'transport',
    patterns: [
      /\b(transport|transportation|petrol|fuel|gas\s+station|gas|parking|tolls?|buses|bus|ferry|ferries|trains?|transit|tyres?|tires?|scooters?|rideshares?|uber\s+trips?|uber\s+rides?|logistics|fleet|freight|shipping|courier)\b/i,
      /เดินทาง|คมนาคม|น้ำมัน|เติมน้ำมัน|ทางด่วน|ที่จอดรถ|รถไฟฟ้า|รถเมล์|แท็กซี่|ขนส่ง|โลจิสติกส์/,
    ],
  },
  {
    category: 'bills',
    patterns: [
      /\b(bills?|utilities|utility|power|electricity|electric|energy\s+bills?|mobile\s+plan|phone\s+bills?|phone|internet|broadband|rates|telecom)\b/i,
      /บิล|สาธารณูปโภค|ค่าไฟ|ค่าน้ำ|ค่าเน็ต|อินเทอร์เน็ต|ค่าโทรศัพท์|โทรคมนาคม/,
    ],
  },
  {
    category: 'rent',
    patterns: [
      /\b(rent|rental|landlord|facilities|real\s+estate|office\s+lease|workspace)\b/i,
      /ค่าเช่า|เช่าบ้าน|เช่าออฟฟิศ|สถานที่|อสังหาริมทรัพย์/,
    ],
  },
  {
    category: 'subscriptions',
    patterns: [
      /\b(subscriptions?|memberships?|recurring\s+apps?|streaming|cloud\s*&\s*saas|cloud|saas|software\s+stack|hosting|infrastructure)\b/i,
      /สมาชิกรายเดือน|สมัครสมาชิก|ซอฟต์แวร์|คลาวด์|สตรีมมิ่ง/,
    ],
  },
  {
    category: 'health',
    patterns: [
      /\b(health|healthcare|medical|physio|physiotherapy|doctors?|pharmacy|pharmacies|chemist|dentist|dental|optometrist|benefits|wellness|workforce\s+wellness)\b/i,
      /สุขภาพ|รักษาพยาบาล|หมอ|โรงพยาบาล|คลินิก|ร้านขายยา|ทันตกรรม|สวัสดิการ/,
    ],
  },
  {
    category: 'fun',
    patterns: [
      /\b(fun|entertainment|concerts?|gigs?|movies?|cinema|tickets?|events?|festivals?|games?|gaming|hobbies|summits?|offsites?|conferences?)\b/i,
      /บันเทิง|ความบันเทิง|คอนเสิร์ต|ดูหนัง|โรงหนัง|เกม|งานอีเวนต์|สัมมนา/,
    ],
  },
  {
    category: 'gifts',
    patterns: [
      /\b(gifts?|presents?|charity|donations?|flowers?|florist|gofundme|client\s+gifting|partner\s+gifting)\b/i,
      /ของขวัญ|บริจาค|ดอกไม้|ทำบุญ/,
    ],
  },
  {
    category: 'fees',
    patterns: [
      /\b(fees?|bank\s+fees?|card\s+fees?|tax\s+on\s+interest|withholding\s+tax|irs\s+tax|processing\s+fees?|banking\s+fees?)\b/i,
      /ค่าธรรมเนียม|ภาษี|อากร/,
    ],
  },
  {
    category: 'savings',
    patterns: [
      /\b(savings?|investments?|investing|invested|401k|fidelity|retirement|fxpay|treasury|capital\s+reserves?|reserves)\b/i,
      /ออมเงิน|เงินออม|ลงทุน|การลงทุน|กองทุน|เงินสำรอง|คลัง/,
    ],
  },
  {
    category: 'transfers',
    patterns: [
      /\b(transfers?|repayments?|card\s+repayments?|roundups?|round-ups?|intercompany|internal\s+transfers?)\b/i,
      /โอนเงิน|ชำระบัตร|โอนภายใน/,
    ],
  },
  {
    category: 'income',
    patterns: [
      /\b(income|salary|salaries|wages?|paychecks?|paydays?|earnings?|earned|pacific\s+studio|revenue|inflows?|gross\s+inflows?|arr|mrr|sales|billings|collections)\b/i,
      /\bhow\s+much\s+was\s+i\s+paid\b/i,
      /\bhow\s+much\s+did\s+(i|we)\s+(make|earn|receive)\b/i,
      /รายรับ|รายได้|เงินเดือน|ค่าจ้าง|เงินเข้า|ยอดขาย|รับชำระ|รับเงิน/,
    ],
  },
  {
    category: 'shopping',
    patterns: [
      /\b(shopping|retail|clothes|clothing|electronics|hardware|furniture|books?|music\s+gear|studio\s+gear|synths?|synthesizers?|capex|equipment|procurement)\b/i,
      /ช้อปปิ้ง|ชอปปิ้ง|ซื้อของ|เสื้อผ้า|อุปกรณ์|เครื่องดนตรี|ฮาร์ดแวร์|หนังสือ|เฟอร์นิเจอร์|จัดซื้อ/,
    ],
  },
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const GENERIC_CATEGORY_STOPWORDS = new Set([
  'coffee',
  'travel',
  'health',
  'shopping',
  'transport',
  'bills',
  'rent',
  'gifts',
  'savings',
  'income',
  'transfers',
  'fees',
  'fun',
  'groceries',
  'takeaway',
  'subscriptions',
  'cloud',
  'saas',
  'revenue',
  'inflows',
  'facilities',
  'capex',
  'logistics',
  'hospitality',
  'catering',
  'benefits',
  'treasury',
]);

/**
 * Detect mentioned canonical merchants and dynamic dataset merchants in the question.
 */
function extractMerchants(question: string, transactions?: readonly Transaction[]): string[] {
  const norm = question.toLowerCase().replace(/\s+/g, ' ').trim();
  const matched: string[] = [];

  // Special explicit check for FX / international transaction fees
  if (
    /\b(fx\s+fees?|foreign\s+(currency|exchange|transaction)\s+fees?|international\s+(transaction\s+)?fees?|intl\s+(transaction\s+)?fees?)\b/i.test(
      norm
    )
  ) {
    return ['FX Fee'];
  }

  // Sort aliases longest-first so "uber eats" matches before "uber", "sightglass coffee" before "sightglass", etc.
  const aliasPairs: Array<{ alias: string; canonical: string }> = [];
  for (const spec of CANONICAL_MERCHANT_SPECS) {
    aliasPairs.push({
      alias: spec.canonical.toLowerCase(),
      canonical: spec.canonical,
    });
    for (const a of spec.aliases) {
      aliasPairs.push({ alias: a.toLowerCase(), canonical: spec.canonical });
    }
  }

  // Also include dynamic merchants from the active dataset
  if (transactions && transactions.length > 0) {
    const uniqueDynamicMerchants = new Set<string>();
    for (const t of transactions) {
      const m = t.merchant?.trim();
      if (m && m.length >= 3) {
        uniqueDynamicMerchants.add(m);
      }
    }
    for (const m of uniqueDynamicMerchants) {
      const lower = m.toLowerCase();
      if (!GENERIC_CATEGORY_STOPWORDS.has(lower)) {
        aliasPairs.push({ alias: lower, canonical: m });
      }
      if (lower === 'aws') {
        aliasPairs.push({ alias: 'amazon web services', canonical: m });
      } else if (lower === 'google cloud') {
        aliasPairs.push({ alias: 'google cloud platform', canonical: m });
        aliasPairs.push({ alias: 'gcp', canonical: m });
      }
      const stripped = m
        .replace(
          /\b(inc\.?|llc\.?|ltd\.?|corp\.?|corporation|co\.?|limited|gmbh|plc|enterprise)\b/gi,
          ''
        )
        .replace(/[.,]+$/g, '')
        .trim();
      if (
        stripped.length >= 3 &&
        stripped.toLowerCase() !== lower &&
        !GENERIC_CATEGORY_STOPWORDS.has(stripped.toLowerCase())
      ) {
        aliasPairs.push({ alias: stripped.toLowerCase(), canonical: m });
      }
    }
  }

  aliasPairs.sort((a, b) => b.alias.length - a.alias.length);

  for (const { alias, canonical } of aliasPairs) {
    if (matched.some((existing) => existing.toLowerCase() === canonical.toLowerCase())) continue;
    const re = new RegExp(`(?:^|\\b)${escapeRegex(alias)}(?:\\b|$)`, 'i');
    if (re.test(norm)) {
      matched.push(canonical);
    }
  }

  return matched;
}

/**
 * Detect mentioned categories (including custom `t.category_label`s) in the question.
 */
function extractCategories(question: string, transactions?: readonly Transaction[]): Category[] {
  const matched: Category[] = [];
  for (const rule of CATEGORY_RULES) {
    if (rule.patterns.some((re) => re.test(question))) {
      if (!matched.includes(rule.category)) {
        matched.push(rule.category);
      }
    }
  }

  // Also check custom category_label values present in the dataset
  if (transactions && transactions.length > 0) {
    const customLabelMap = new Map<string, Category>();
    for (const [cat, label] of Object.entries(DEFAULT_B2B_CATEGORY_LABELS)) {
      customLabelMap.set(label.toLowerCase(), cat as Category);
    }
    for (const t of transactions) {
      if (t.category_label && t.category_label.trim().length >= 3) {
        customLabelMap.set(t.category_label.trim().toLowerCase(), t.category);
      }
    }
    const qLower = question.toLowerCase();
    for (const [labelLower, cat] of customLabelMap.entries()) {
      if (matched.includes(cat)) continue;
      if (qLower.includes(labelLower)) {
        matched.push(cat);
      }
    }
  }

  return matched;
}

/**
 * Extract date range (`date_from`, `date_to`) from months or quarters in the dataset's year(s).
 */
function extractDateRange(
  question: string,
  year = 2025,
  transactions?: readonly Transaction[]
): {
  date_from: string | null;
  date_to: string | null;
  label: string;
} {
  const q = question.toLowerCase();
  const monthYearMap = new Map<number, number>();
  if (transactions && transactions.length > 0) {
    for (const t of transactions) {
      const y = Number.parseInt(t.date.slice(0, 4), 10);
      const m = Number.parseInt(t.date.slice(5, 7), 10) - 1;
      if (Number.isFinite(y) && m >= 0 && m <= 11 && !monthYearMap.has(m)) {
        monthYearMap.set(m, y);
      }
    }
  }
  const yearForMonth = (m: number): number => monthYearMap.get(m) ?? year;

  // Check quarters first (Q1..Q4 + Thai)
  if (/\b(q1|first\s+quarter|quarter\s+1)\b/i.test(q) || /ไตรมาส\s*1|ไตรมาสแรก/.test(q)) {
    const qYear = yearForMonth(0);
    return {
      date_from: `${qYear}-01-01`,
      date_to: `${qYear}-03-31`,
      label: `ไตรมาส 1 ปี ${qYear} (1 ม.ค. – 31 มี.ค.)`,
    };
  }
  if (/\b(q2|second\s+quarter|quarter\s+2)\b/i.test(q) || /ไตรมาส\s*2|ไตรมาสที่สอง/.test(q)) {
    const qYear = yearForMonth(3);
    return {
      date_from: `${qYear}-04-01`,
      date_to: `${qYear}-06-30`,
      label: `ไตรมาส 2 ปี ${qYear} (1 เม.ย. – 30 มิ.ย.)`,
    };
  }
  if (/\b(q3|third\s+quarter|quarter\s+3)\b/i.test(q) || /ไตรมาส\s*3|ไตรมาสที่สาม/.test(q)) {
    const qYear = yearForMonth(6);
    return {
      date_from: `${qYear}-07-01`,
      date_to: `${qYear}-09-30`,
      label: `ไตรมาส 3 ปี ${qYear} (1 ก.ค. – 30 ก.ย.)`,
    };
  }
  if (
    /\b(q4|fourth\s+quarter|last\s+quarter|quarter\s+4)\b/i.test(q) ||
    /ไตรมาส\s*4|ไตรมาสที่สี่|ไตรมาสสุดท้าย/.test(q)
  ) {
    const qYear = yearForMonth(9);
    return {
      date_from: `${qYear}-10-01`,
      date_to: `${qYear}-12-31`,
      label: `ไตรมาส 4 ปี ${qYear} (1 ต.ค. – 31 ธ.ค.)`,
    };
  }

  // Detect months (0..11) in both English and Thai
  const mentionedMonths: number[] = [];
  for (let m = 0; m < 12; m++) {
    const thFull = MONTH_NAMES_FULL[m]!;
    const thShort = MONTH_NAMES_SHORT[m]!;
    const enFull = EN_MONTH_NAMES_FULL[m]!;
    const enShort = EN_MONTH_NAMES_SHORT[m]!;

    const hasThaiMonth =
      question.includes(thFull) ||
      question.includes(thShort) ||
      (m === 8 && question.includes('ก.ย')) ||
      (m === 10 && question.includes('พ.ย'));

    if (m === 4) {
      const hasMayMonth =
        hasMayMonthCheck(question) || hasThaiMonth;
      if (hasMayMonth) {
        mentionedMonths.push(m);
      }
      continue;
    }

    const extraSept = m === 8 ? '|sept' : '';
    const enRe = new RegExp(`\\b(${enFull}|${enShort}${extraSept})\\b`, 'i');
    if (hasThaiMonth || enRe.test(question)) {
      mentionedMonths.push(m);
    }
  }

  if (mentionedMonths.length === 1) {
    const m = mentionedMonths[0]!;
    const mYear = yearForMonth(m);
    const monthDays = getMonthDays(mYear);
    const mm = String(m + 1).padStart(2, '0');
    const lastDay = monthDays[m]!;
    return {
      date_from: `${mYear}-${mm}-01`,
      date_to: `${mYear}-${mm}-${String(lastDay).padStart(2, '0')}`,
      label: `1–${lastDay} ${MONTH_NAMES_FULL[m]}`,
    };
  }

  if (mentionedMonths.length >= 2) {
    const first = Math.min(...mentionedMonths);
    const last = Math.max(...mentionedMonths);
    const y1 = yearForMonth(first);
    const y2 = yearForMonth(last);
    const monthDays2 = getMonthDays(y2);
    const mm1 = String(first + 1).padStart(2, '0');
    const mm2 = String(last + 1).padStart(2, '0');
    const lastDay = monthDays2[last]!;
    const fromIso = `${y1}-${mm1}-01`;
    const toIso = `${y2}-${mm2}-${String(lastDay).padStart(2, '0')}`;
    return {
      date_from: fromIso <= toIso ? fromIso : `${year}-${mm1}-01`,
      date_to:
        fromIso <= toIso
          ? toIso
          : `${year}-${mm2}-${String(getMonthDays(year)[last]!).padStart(2, '0')}`,
      label: `1 ${MONTH_NAMES_SHORT[first]} – ${lastDay} ${MONTH_NAMES_SHORT[last]}`,
    };
  }

  return {
    date_from: null,
    date_to: null,
    label: `ตลอดปี ${year}`,
  };
}

function hasMayMonthCheck(question: string): boolean {
  return (
    /\b(in|during|for|from|to|until|through|of|between|and)\s+may\b/i.test(question) ||
    /\bMay\b/.test(question) ||
    /\bmay\s+20\d\d\b/i.test(question)
  );
}

/**
 * Extract weekday filters (`0 = Monday .. 6 = Sunday`).
 */
function extractWeekdays(question: string): {
  weekdays: number[];
  label: string | null;
} {
  const q = question.toLowerCase();

  if (
    /\b(weekends?|saturdays?\s+and\s+sundays?)\b/i.test(q) ||
    /วันหยุด|เสาร์อาทิตย์|สุดสัปดาห์/.test(q)
  ) {
    return { weekdays: [5, 6], label: 'วันเสาร์-อาทิตย์' };
  }
  if (
    (/\b(weekdays?|workdays?|monday\s+(to|through)\s+friday)\b/i.test(q) &&
      !/\bby\s+weekday\b/i.test(q)) ||
    /วันทำงาน|วันธรรมดา|จันทร์ถึงศุกร์/.test(q)
  ) {
    return { weekdays: [0, 1, 2, 3, 4], label: 'วันทำงาน' };
  }

  const dayPatterns: ReadonlyArray<{ idx: number; re: RegExp; name: string }> = [
    { idx: 0, re: /\b(mondays?|mon)\b|วันจันทร์/i, name: 'วันจันทร์' },
    { idx: 1, re: /\b(tuesdays?|tue|tues)\b|วันอังคาร/i, name: 'วันอังคาร' },
    { idx: 2, re: /\b(wednesdays?|wed)\b|วันพุธ/i, name: 'วันพุธ' },
    { idx: 3, re: /\b(thursdays?|thu|thur|thurs)\b|วันพฤหัส/i, name: 'วันพฤหัสบดี' },
    { idx: 4, re: /\b(fridays?|fri)\b|วันศุกร์/i, name: 'วันศุกร์' },
    { idx: 5, re: /\b(saturdays?|sat)\b|วันเสาร์/i, name: 'วันเสาร์' },
    { idx: 6, re: /\b(sundays?)\b|วันอาทิตย์/i, name: 'วันอาทิตย์' },
  ];

  const weekdays: number[] = [];
  const names: string[] = [];
  for (const d of dayPatterns) {
    if (d.re.test(question)) {
      weekdays.push(d.idx);
      names.push(d.name);
    }
  }

  if (weekdays.length > 0) {
    return { weekdays, label: names.join(' และ ') };
  }
  return { weekdays: [], label: null };
}

/**
 * Extract amount thresholds (`over ฿100`, `มากกว่า 100 บาท`).
 */
function extractAmountBounds(question: string): {
  amount_min: number | null;
  amount_max: number | null;
} {
  let amount_min: number | null = null;
  let amount_max: number | null = null;

  const minMatch =
    question.match(
      /\b(?:over|more\s+than|above|greater\s+than|at\s+least)\s*(?:US\$|\$|฿|THB\s*)?\s*(\d+(?:\.\d{1,2})?)\b/i
    ) ??
    question.match(/(?:มากกว่า|เกิน|ตั้งแต่|สูงกว่า|อย่างน้อย)\s*(?:฿|บาท)?\s*(\d+(?:\.\d{1,2})?)/);
  if (minMatch && minMatch[1]) {
    amount_min = Math.round(parseFloat(minMatch[1]) * 100);
  }

  const maxMatch =
    question.match(
      /\b(?:under|less\s+than|below|at\s+most|cheaper\s+than)\s*(?:US\$|\$|฿|THB\s*)?\s*(\d+(?:\.\d{1,2})?)\b/i
    ) ??
    question.match(/(?:น้อยกว่า|ไม่เกิน|ต่ำกว่า|ถูกกว่า)\s*(?:฿|บาท)?\s*(\d+(?:\.\d{1,2})?)/);
  if (maxMatch && maxMatch[1]) {
    amount_max = Math.round(parseFloat(maxMatch[1]) * 100);
  }

  return { amount_min, amount_max };
}

/**
 * Extract query `measure` (`sum | count | average | max | min | list`).
 */
function extractMeasure(question: string): QueryMeasure {
  const q = question.toLowerCase();

  if (
    /\b(how\s+many|number\s+of|count\s+of|how\s+often|visits\s+to|times\s+did\s+(?:i|we))\b/i.test(
      q
    ) ||
    (/\b(visits|rides|trips|purchases|transactions|invoices|payments|orders|settlements)\b/i.test(
      q
    ) &&
      /\b(how\s+many|total\s+number|count)\b/i.test(q)) ||
    /กี่ครั้ง|กี่รายการ|กี่รอบ|จำนวนครั้ง|จำนวนรายการ|บ่อยแค่ไหน/.test(q)
  ) {
    return 'count';
  }
  if (
    /\b(average|avg|typical|mean|per\s+visit|per\s+purchase|per\s+coffee|per\s+trip|per\s+invoice|per\s+order)\b/i.test(
      q
    ) ||
    /เฉลี่ย|ค่าเฉลี่ย|ต่อครั้ง/.test(q)
  ) {
    return 'average';
  }
  if (
    /\b(biggest|largest|most\s+expensive|highest|priciest|maximum|max|top\s+single|single\s+biggest|costliest)\b/i.test(
      q
    ) ||
    /มากที่สุด|ใหญ่ที่สุด|แพงที่สุด|สูงสุด|ก้อนใหญ่สุด|ก้อนใหญ่ที่สุด/.test(q)
  ) {
    return 'max';
  }
  if (
    /\b(smallest|cheapest|lowest|least\s+expensive|minimum|min|tiniest)\b/i.test(q) ||
    /น้อยที่สุด|เล็กที่สุด|ถูกที่สุด|ต่ำที่สุด/.test(q)
  ) {
    return 'min';
  }
  if (
    /\b(list\s+all|show\s+all|show\s+me\s+all|every\s+purchase|which\s+transactions)\b/i.test(q) ||
    /แสดงทั้งหมด|ทุกรายการ|ลิสต์ทั้งหมด|ดูรายการทั้งหมด|รายการไหนบ้าง/.test(q)
  ) {
    return 'list';
  }
  return 'sum';
}

/**
 * Extract `group_by` (`none | month | weekday | merchant | category`).
 */
function extractGroupBy(question: string): QueryGroupBy {
  const q = question.toLowerCase();

  if (
    /\b(by\s+month|per\s+month|monthly\s+breakdown|each\s+month|month\s+by\s+month|across\s+months|which\s+month)\b/i.test(
      q
    ) ||
    /รายเดือน|แยกตามเดือน|แต่ละเดือน|เดือนไหน/.test(q)
  ) {
    return 'month';
  }
  if (
    /\b(by\s+weekday|by\s+day\s+of\s+(?:the\s+)?week|per\s+weekday|weekday\s+breakdown|which\s+day\s+of\s+(?:the\s+)?week)\b/i.test(
      q
    ) ||
    /รายวันในสัปดาห์|แยกตามวัน|วันไหนในสัปดาห์/.test(q)
  ) {
    return 'weekday';
  }
  if (
    /\b(by\s+category|per\s+category|category\s+breakdown|across\s+categories|each\s+category|by\s+department|by\s+cost\s+center)\b/i.test(
      q
    ) ||
    /แยกตามหมวด|ตามหมวดหมู่|แต่ละหมวด/.test(q)
  ) {
    return 'category';
  }
  if (
    /\b(by\s+merchant|per\s+merchant|top\s+merchants|merchant\s+breakdown|by\s+shop|by\s+store|by\s+place|by\s+vendor|top\s+vendors|by\s+counterparty|top\s+counterparties)\b/i.test(
      q
    ) ||
    /แยกตามร้าน|ตามร้านค้า|ร้านค้าอันดับ|คู่ค้าอันดับ|ร้านไหน/.test(q)
  ) {
    return 'merchant';
  }
  return 'none';
}

function buildPlainEnglishInterpretation(params: {
  categories: readonly Category[];
  merchants: readonly string[];
  dateLabel: string;
  weekdayLabel: string | null;
  measure: QueryMeasure;
  group_by: QueryGroupBy;
  direction: Direction;
  amount_min: number | null;
  amount_max: number | null;
}): string {
  const {
    categories,
    merchants,
    dateLabel,
    weekdayLabel,
    measure,
    group_by,
    direction,
    amount_min,
    amount_max,
  } = params;

  let subject = 'รายจ่ายทั้งหมด';
  if (merchants.length > 0) {
    subject = merchants.join(', ');
  } else if (categories.length > 0) {
    subject = categories.map((c) => CATEGORY_LABELS[c] ?? c).join(', ');
  } else if (direction === 'in') {
    subject = 'รายรับทั้งหมด';
  }

  const parts: string[] = [subject];
  if (weekdayLabel) {
    parts.push(`ใน${weekdayLabel}`);
  }
  if (amount_min !== null) {
    parts.push(`มากกว่า ฿${(amount_min / 100).toFixed(0)}`);
  }
  if (amount_max !== null) {
    parts.push(`ไม่เกิน ฿${(amount_max / 100).toFixed(0)}`);
  }

  const measureLabels: Record<QueryMeasure, string> = {
    sum: direction === 'in' ? 'ยอดเงินรับรวม' : 'ยอดใช้จ่ายรวม',
    count:
      merchants.length > 0
        ? 'จำนวนครั้งที่เข้าใช้บริการ'
        : direction === 'in'
          ? 'จำนวนรายการเงินเข้า'
          : 'จำนวนรายการซื้อ',
    average: 'ยอดเฉลี่ยต่อรายการ',
    max: 'รายการยอดสูงสุดครั้งเดียว',
    min: 'รายการยอดต่ำสุดครั้งเดียว',
    list: 'รายการที่ตรงเงื่อนไข',
  };

  const groupLabels: Record<QueryGroupBy, string> = {
    none: '',
    month: ' แยกตามเดือน',
    weekday: ' แยกตามวันในสัปดาห์',
    merchant: ' แยกตามร้านค้า',
    category: ' แยกตามหมวดหมู่',
  };

  return `${parts.join(' ')} · ${dateLabel} · ${measureLabels[measure]}${groupLabels[group_by]}`;
}

/**
 * Deterministically translate a natural-language question into an `AskQueryDSL`.
 * Supports optional `transactions` so dynamic BYO datasets resolve custom years,
 * vendor/counterparty names, and `category_label`s automatically.
 */
export function parseQuestionToDSL(
  question: string,
  transactions?: readonly Transaction[]
): AskQueryDSL {
  const trimmed = question.trim();
  const availableYears =
    transactions && transactions.length > 0
      ? Array.from(
          new Set(
            transactions
              .map((t) => Number.parseInt(t.date.slice(0, 4), 10))
              .filter((n) => Number.isFinite(n))
          )
        )
      : [2025];
  const primaryYear = availableYears[0] ?? 2025;

  const answerability = checkQuestionAnswerability(trimmed, undefined, availableYears);

  if (!answerability.answerable) {
    return {
      filters: createDefaultFilters(),
      measure: 'sum',
      group_by: 'none',
      interpretation:
        answerability.reason_if_not ?? 'คำถามนี้ไม่สามารถตอบได้จากข้อมูลรายการเดินบัญชีที่มีอยู่',
      answerable: false,
      reason_if_not: answerability.reason_if_not,
      suggested_question: answerability.suggested_question,
    };
  }

  const merchants = extractMerchants(trimmed, transactions);
  let categories = extractCategories(trimmed, transactions);

  // If a specific merchant is matched, prefer filtering by the merchant directly
  // unless the user explicitly asked for a category breakdown
  const group_by = extractGroupBy(trimmed);
  if (merchants.length > 0 && group_by !== 'category') {
    categories = [];
  }

  let direction: Direction = 'out';
  const matchedMerchantIsIncomeOnly =
    merchants.length > 0 &&
    transactions &&
    transactions.length > 0 &&
    (() => {
      const mLower = merchants[0]!.toLowerCase();
      const mTxns = transactions.filter((t) => t.merchant.toLowerCase().includes(mLower));
      return mTxns.length > 0 && mTxns.every((t) => t.direction === 'in');
    })();

  if (
    categories.includes('income') ||
    merchants.includes('Pacific Studio Labs') ||
    matchedMerchantIsIncomeOnly ||
    /\b(salary|salaries|wages?|income|earned|earnings|paychecks?|pacific\s+studio|money\s+in|revenue|inflows?|gross\s+inflows?|arr|mrr|sales|collections)\b/i.test(
      trimmed
    ) ||
    /เงินเดือน|รายรับ|รายได้|ค่าจ้าง|เงินเข้า|ยอดขาย/.test(trimmed)
  ) {
    direction = 'in';
    if (merchants.length === 0 && !categories.includes('income')) {
      categories = ['income'];
    }
  }

  const {
    date_from,
    date_to,
    label: dateLabel,
  } = extractDateRange(trimmed, primaryYear, transactions);
  const { weekdays, label: weekdayLabel } = extractWeekdays(trimmed);
  const { amount_min, amount_max } = extractAmountBounds(trimmed);
  const measure = extractMeasure(trimmed);

  const filters: QueryFilters = {
    categories,
    merchants,
    date_from,
    date_to,
    weekdays,
    time_from: null,
    time_to: null,
    amount_min,
    amount_max,
    direction,
  };

  const interpretation = buildPlainEnglishInterpretation({
    categories,
    merchants,
    dateLabel,
    weekdayLabel,
    measure,
    group_by,
    direction,
    amount_min,
    amount_max,
  });

  return {
    filters,
    measure,
    group_by,
    interpretation,
    answerable: true,
    reason_if_not: null,
    suggested_question: null,
  };
}

export interface StructuredBuilderSelection {
  category?: Category | '' | null;
  merchant?: string | null;
  /** Month index 0 = Jan .. 11 = Dec, or null for all of 2025 */
  month?: number | null;
  weekdayMode?: 'all' | 'weekends' | 'weekdays';
  measure?: QueryMeasure;
  group_by?: QueryGroupBy;
}

/**
 * Build a deterministic `AskQueryDSL` from the structured no-key fallback chip builder.
 */
export function buildQueryFromSelection(selection: StructuredBuilderSelection): {
  question: string;
  query: AskQueryDSL;
} {
  const categories: Category[] = selection.category ? [selection.category] : [];
  const merchants: string[] =
    selection.merchant && selection.merchant.trim().length > 0 ? [selection.merchant.trim()] : [];

  const direction: Direction = categories.includes('income') ? 'in' : 'out';

  let date_from: string | null = null;
  let date_to: string | null = null;
  let dateLabel = 'ตลอดปี 2025';

  if (typeof selection.month === 'number' && selection.month >= 0 && selection.month <= 11) {
    const m = selection.month;
    const mm = String(m + 1).padStart(2, '0');
    const lastDay = MONTH_DAYS_2025[m]!;
    date_from = `2025-${mm}-01`;
    date_to = `2025-${mm}-${String(lastDay).padStart(2, '0')}`;
    dateLabel = `1–${lastDay} ${MONTH_NAMES_FULL[m]}`;
  }

  let weekdays: number[] = [];
  let weekdayLabel: string | null = null;
  if (selection.weekdayMode === 'weekends') {
    weekdays = [5, 6];
    weekdayLabel = 'วันเสาร์-อาทิตย์';
  } else if (selection.weekdayMode === 'weekdays') {
    weekdays = [0, 1, 2, 3, 4];
    weekdayLabel = 'วันทำงาน';
  }

  const measure: QueryMeasure = selection.measure ?? 'sum';
  const group_by: QueryGroupBy = selection.group_by ?? 'none';

  const interpretation = buildPlainEnglishInterpretation({
    categories,
    merchants,
    dateLabel,
    weekdayLabel,
    measure,
    group_by,
    direction,
    amount_min: null,
    amount_max: null,
  });

  // Synthesize a clean Thai question string for the input box
  const subjectText =
    merchants[0] ??
    (categories[0] ? (CATEGORY_LABELS[categories[0]] ?? categories[0]) : 'ทั้งหมด');
  const monthText =
    typeof selection.month === 'number' && selection.month >= 0 && selection.month <= 11
      ? ` ในเดือน${MONTH_NAMES_FULL[selection.month]}`
      : '';
  const wkText = weekdayLabel ? ` ใน${weekdayLabel}` : '';
  const grpLabels: Record<QueryGroupBy, string> = {
    none: '',
    month: ' แยกตามเดือน',
    weekday: ' แยกตามวันในสัปดาห์',
    merchant: ' แยกตามร้านค้า',
    category: ' แยกตามหมวดหมู่',
  };
  const grpText = grpLabels[group_by];

  let question = `ใช้จ่ายค่า${subjectText}${wkText}${monthText}${grpText}ไปเท่าไร?`;
  if (direction === 'in') {
    question = `มีรายรับ${subjectText}${monthText}${grpText}เท่าไร?`;
  } else if (measure === 'count') {
    question = merchants[0]
      ? `ไปใช้บริการที่ ${merchants[0]}${wkText}${monthText}${grpText}กี่ครั้ง?`
      : `ทำรายการ${subjectText}${wkText}${monthText}${grpText}กี่ครั้ง?`;
  } else if (measure === 'average') {
    question = `ยอดเฉลี่ยต่อครั้งของ${subjectText}${wkText}${monthText}${grpText}เท่าไร?`;
  } else if (measure === 'max') {
    question = `ยอดซื้อ${subjectText}ครั้งที่สูงที่สุด${wkText}${monthText}คือเท่าไร?`;
  } else if (measure === 'min') {
    question = `ยอดซื้อ${subjectText}ครั้งที่น้อยที่สุด${wkText}${monthText}คือเท่าไร?`;
  }

  return {
    question,
    query: {
      filters: {
        categories,
        merchants,
        date_from,
        date_to,
        weekdays,
        time_from: null,
        time_to: null,
        amount_min: null,
        amount_max: null,
        direction,
      },
      measure,
      group_by,
      interpretation,
      answerable: true,
      reason_if_not: null,
      suggested_question: null,
    },
  };
}
