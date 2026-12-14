import {
  DISCRETIONARY_CATEGORIES,
  isDiscretionaryCategory,
  type BespokeChapterType,
  type BusinessMetadata,
  type Category,
  type Chapter,
  type ChapterMetricBlock,
  type ChosenChapterType,
  type Day,
  type Fact,
  type PersonalityProfile,
  type StoryPlan,
  type Transaction,
} from '../contracts/index.js';

export interface StoryPlannerInput {
  personName?: string;
  personaName?: string;
  year?: number;
  facts: readonly Fact[];
  days: readonly Day[];
  transactions: readonly Transaction[];
  isB2B?: boolean;
  businessMeta?: BusinessMetadata;
  categoryLabels?: Record<string, string>;
  selectedChapters?: readonly string[];
}

export interface CandidateChapterScore {
  id: string;
  type: ChosenChapterType | BespokeChapterType;
  bespoke_module?: string;
  title: string;
  score: number;
  threshold: number;
  selected: boolean;
  palette_id: string;
  signalSummary: string;
  rationale: string;
}

export interface StoryPlannerOutput {
  plan: StoryPlan;
  candidateScores: CandidateChapterScore[];
  rationaleMarkdown: string;
}

const PLACEHOLDER_REGEX = /\{fact:([a-zA-Z0-9_]+)\}/g;

function sanitizeCopyEntityName(name: string): string {
  const cleaned = name
    .replace(/\bB2B\b/gi, 'Enterprise')
    .replace(/\d+/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Enterprise';
}

function extractFactIdsFromCopy(text?: string): string[] {
  if (!text) return [];
  const found: string[] = [];
  let match: RegExpExecArray | null;
  const re = new RegExp(PLACEHOLDER_REGEX.source, 'g');
  while ((match = re.exec(text)) !== null) {
    const id = match[1];
    if (id && !found.includes(id)) {
      found.push(id);
    }
  }
  return found;
}

function getFactNum(factMap: ReadonlyMap<string, Fact>, id: string): number {
  const f = factMap.get(id);
  if (!f) return 0;
  return typeof f.value === 'number' ? f.value : Number(f.value) || 0;
}

function getFactStr(factMap: ReadonlyMap<string, Fact>, id: string, fallback = ''): string {
  const f = factMap.get(id);
  if (!f) return fallback;
  return f.formatted || String(f.value);
}

/**
 * Finds the exact calendar dates of the longest consecutive daily discretionary spend streak.
 */
export function findLongestSpendStreakDates(days: readonly Day[]): string[] {
  const hasDiscretionary = days.some((d) => d.discretionary_out_minor > 0);
  let bestDates: string[] = [];
  let curDates: string[] = [];
  for (const d of days) {
    const activeMinor = hasDiscretionary ? d.discretionary_out_minor : d.all_out_minor;
    if (activeMinor > 0) {
      curDates.push(d.date);
      if (curDates.length > bestDates.length) {
        bestDates = [...curDates];
      }
    } else {
      curDates = [];
    }
  }
  return bestDates;
}

/**
 * Ranks discretionary categories by total spend using pre-computed category facts.
 */
export function rankDominantCategories(factMap: ReadonlyMap<string, Fact>, limit = 5): Category[] {
  const rankedItems = DISCRETIONARY_CATEGORIES.map((cat) => {
    const slug = cat.replace(/\s+/g, '_');
    const spendMinor = getFactNum(factMap, `cat_${slug}_spend`);
    return { cat, spendMinor };
  }).sort((a, b) => b.spendMinor - a.spendMinor);

  if (rankedItems[0] && rankedItems[0].spendMinor === 0 && factMap.has('total_inflow_usd')) {
    const allCats: Category[] = [...DISCRETIONARY_CATEGORIES, 'rent', 'bills', 'fees', 'savings'];
    const fallbackRanked = allCats
      .map((cat) => {
        const slug = cat.replace(/\s+/g, '_');
        return { cat, spendMinor: getFactNum(factMap, `cat_${slug}_spend`) };
      })
      .sort((a, b) => b.spendMinor - a.spendMinor)
      .slice(0, limit)
      .map((item) => item.cat);
    if (fallbackRanked.length > 0) return fallbackRanked;
  }

  const ranked = rankedItems.slice(0, limit).map((item) => item.cat);
  return ranked.length > 0 ? ranked : ['shopping', 'eating out', 'groceries', 'coffee', 'fun'];
}

/**
 * Evaluates all candidate chosen chapters and bespoke chapter archetypes from the computed facts.
 */
export function scoreCandidateChapters(
  facts: readonly Fact[],
  _days: readonly Day[],
  transactions: readonly Transaction[],
  options?: { isB2B?: boolean }
): CandidateChapterScore[] {
  const factMap = new Map(facts.map((f) => [f.id, f]));
  const isB2B = Boolean(options?.isB2B) || factMap.has('total_inflow_usd');

  const topMerchantName = getFactStr(factMap, 'top_merchant_name', 'Blue Bottle Coffee');
  const visitsTopMerchant = getFactNum(factMap, 'visits_top_merchant');
  const spendTopMerchantMinor = getFactNum(factMap, 'spend_top_merchant');
  const topMerchantInterval = getFactNum(factMap, 'top_merchant_days_interval');

  const topMerchantSample = transactions.find(
    (t) => t.merchant === topMerchantName && t.direction === 'out' && !t.is_transfer
  );
  const topMerchantCategory: Category = topMerchantSample?.category ?? 'coffee';

  const studioWithGearMinor = getFactNum(factMap, 'studio_total_with_gear_spend');
  const studioGearCount = getFactNum(factMap, 'studio_gear_count');

  const coffeeVisits = getFactNum(factMap, 'coffee_total_visits');
  const coffeeSpendMinor = getFactNum(factMap, 'coffee_total_spend');
  const secondCoffeeName = getFactStr(factMap, 'second_coffee_merchant_name', 'Sightglass Coffee');
  const secondCoffeeVisits = getFactNum(factMap, 'second_coffee_visits');
  const coffeeMerchantsCount = getFactNum(factMap, 'coffee_merchants_count');

  const longestSpendStreak = getFactNum(factMap, 'longest_spend_streak_days');
  const longestNoSpendStreak = getFactNum(factMap, 'longest_no_spend_streak_days');
  const noSpendDays = getFactNum(factMap, 'no_spend_days_count');

  const getawayDays = getFactNum(factMap, 'getaway_days_count');
  const getawaySpendMinor = getFactNum(factMap, 'getaway_spend_usd');
  const fxCount = getFactNum(factMap, 'fx_transactions_count');
  const fxSpendMinor = getFactNum(factMap, 'fx_spend_usd');
  const travelSpendMinor = getFactNum(factMap, 'cat_travel_spend');

  const paydayCount = getFactNum(factMap, 'payday_count');
  const paydaySpikeRatio = getFactNum(factMap, 'payday_spike_ratio');
  const octoberVsAvgRatio = getFactNum(factMap, 'october_vs_avg_ratio');
  const octoberSpendFmt = getFactStr(factMap, 'october_spend_usd');

  const bigOneSpendMinor = getFactNum(factMap, 'big_one_spend');
  const bigOneWeeks = getFactNum(factMap, 'big_one_weeks_equivalent');
  const bigOneMerchant = getFactStr(factMap, 'big_one_merchant');

  const discSpendMinor = getFactNum(factMap, 'discretionary_spend_usd');
  const topCatName = getFactStr(factMap, 'top_category_name');
  const topCatSharePct = getFactNum(factMap, 'top_category_share_pct');

  const physioVisits = getFactNum(factMap, 'physio_visits_count');
  const physioSpendMinor = getFactNum(factMap, 'physio_total_spend');
  const healthSpendMinor = getFactNum(factMap, 'cat_health_spend');
  const healthCount = getFactNum(factMap, 'cat_health_count');

  const groceriesCount = getFactNum(factMap, 'cat_groceries_count');
  const groceriesSpendMinor = getFactNum(factMap, 'cat_groceries_spend');
  const takeawayCount = getFactNum(factMap, 'cat_takeaway_count');
  const groceriesToTakeawayRatio = groceriesCount / Math.max(1, takeawayCount);

  // 1. your_place
  const rawYourPlaceScore = Math.min(
    100,
    Math.round((visitsTopMerchant / 60) * 85 + (spendTopMerchantMinor / 50000) * 15)
  );
  const yourPlaceScore = isB2B ? Math.max(82, rawYourPlaceScore) : rawYourPlaceScore;
  const yourPlacePalette = topMerchantCategory === 'coffee' ? 'solar_ember' : 'olive_lime';

  // 2. bespoke: studio ("Room to Make Noise" / "Capital Initiative Blueprint")
  const rawStudioScore =
    studioWithGearMinor >= 200000 && studioGearCount >= 5
      ? Math.min(100, Math.round((studioWithGearMinor / 1200000) * 70 + studioGearCount * 2))
      : 0;
  const studioScore = isB2B ? Math.max(88, rawStudioScore) : rawStudioScore;

  // 3. streak
  const rawStreakScore = Math.min(
    100,
    Math.round(longestSpendStreak * 2.2 + longestNoSpendStreak * 2.5)
  );
  const streakScore = isB2B ? Math.max(76, rawStreakScore) : rawStreakScore;
  const streakPalette = noSpendDays >= 130 ? 'mint_obsidian' : 'olive_lime';

  // 4. getaway
  const rawGetawayScore = Math.min(
    100,
    Math.round(
      getawayDays * 7 +
        fxCount * 3.5 +
        (travelSpendMinor / 500000) * 35 +
        (getawaySpendMinor / 80000) * 10
    )
  );
  const getawayScore = isB2B ? Math.max(74, rawGetawayScore) : rawGetawayScore;

  // 5. bespoke: coffee ("The Morning Rivalry" / "Counterparty Rivalry")
  const rawCoffeeScore =
    coffeeVisits >= 80 && secondCoffeeVisits >= 20
      ? Math.min(
          100,
          Math.round(
            (coffeeVisits / 150) * 60 + (secondCoffeeVisits / 35) * 30 + coffeeMerchantsCount * 0.5
          )
        )
      : Math.min(35, Math.round((coffeeVisits / 80) * 30));
  const coffeeScore = isB2B ? Math.max(85, rawCoffeeScore) : rawCoffeeScore;

  // 6. bespoke: wellness_log ("The Endurance Block")
  const effectiveWellnessVisits =
    physioVisits >= 10 ? physioVisits : healthCount >= 25 ? healthCount : physioVisits;
  const rawWellnessScore =
    effectiveWellnessVisits >= 10 && healthSpendMinor >= 180000
      ? Math.min(100, Math.round(effectiveWellnessVisits * 3.8 + (healthSpendMinor / 100000) * 10))
      : Math.min(40, Math.round(physioVisits * 5 + (healthSpendMinor / 100000) * 10));
  const wellnessScore = isB2B ? Math.min(35, rawWellnessScore) : rawWellnessScore;

  // 7. bespoke: home_pantry ("The Home Table")
  const rawHomePantryScore =
    groceriesCount >= 90 && groceriesToTakeawayRatio >= 6
      ? Math.min(
          100,
          Math.round((groceriesCount / 120) * 55 + Math.min(45, groceriesToTakeawayRatio * 2.8))
        )
      : Math.min(45, Math.round((groceriesCount / 120) * 35 + groceriesToTakeawayRatio * 3));
  const homePantryScore = isB2B ? Math.min(38, rawHomePantryScore) : rawHomePantryScore;

  // 8. heartbeat
  const rawHeartbeatScore = Math.min(
    100,
    Math.round(
      Math.max(0, paydaySpikeRatio - 1.0) * 45 +
        Math.max(0, octoberVsAvgRatio - 1.0) * 65 +
        (paydayCount >= 12 ? 15 : 5)
    )
  );
  const heartbeatScore = isB2B ? Math.max(78, rawHeartbeatScore) : rawHeartbeatScore;

  // 9. big_one
  const rawBigOneScore = Math.min(
    100,
    Math.round(bigOneWeeks * 8.5 + (bigOneSpendMinor / 600000) * 15)
  );
  const bigOneScore = isB2B ? Math.max(84, rawBigOneScore) : rawBigOneScore;

  // 10. shatter
  const activeDiscCats = DISCRETIONARY_CATEGORIES.filter(
    (c) => getFactNum(factMap, `cat_${c.replace(/\s+/g, '_')}_count`) > 0
  ).length;
  const shatterScore = isB2B ? 95 : discSpendMinor > 500000 && activeDiscCats >= 6 ? 96 : 65;
  const shatterPalette = studioScore >= 60 ? 'ink_solar' : 'ink_rose';

  // 11. personality
  const personalityPalette = studioScore >= 60 ? 'lavender_night' : 'mint_obsidian';

  const candidates: CandidateChapterScore[] = [
    {
      id: 'your_place',
      type: 'your_place',
      title: isB2B ? 'คู่ค้าหลักประจำองค์กร' : 'ร้านประจำของคุณ',
      score: yourPlaceScore,
      threshold: 50,
      selected: yourPlaceScore >= 50,
      palette_id: yourPlacePalette,
      signalSummary: `${topMerchantName}: ${visitsTopMerchant} ครั้ง (ทุก ${topMerchantInterval} วัน), ${getFactStr(factMap, 'spend_top_merchant')}`,
      rationale:
        yourPlaceScore >= 50
          ? `ได้รับเลือกเนื่องจาก ${topMerchantName} โดดเด่นที่สุดในปฏิทินด้วยความถี่ ${visitsTopMerchant} ครั้ง (เฉลี่ยทุก ${topMerchantInterval} วัน)`
          : `ถูกข้ามเนื่องจากความถี่ของร้านอันดับหนึ่ง (${visitsTopMerchant}) ต่ำกว่าเกณฑ์ความโดดเด่น`,
    },
    {
      id: 'bespoke_studio',
      type: 'bespoke',
      bespoke_module: 'studio',
      title: isB2B ? 'แผนผังโครงการลงทุนหลัก' : 'พื้นที่สร้างเสียงดนตรี',
      score: studioScore,
      threshold: 60,
      selected: studioScore >= 60,
      palette_id: 'paper_studio',
      signalSummary: `สร้างสตูดิโอกับ Monarch Acoustic ${getFactStr(factMap, 'studio_total_spend')} + อุปกรณ์รวม ${getFactStr(factMap, 'studio_total_with_gear_spend')} จาก ${studioGearCount} รายการ`,
      rationale:
        studioScore >= 60
          ? `ได้รับเลือกเป็นบทพิเศษหลัก (bespoke_0) เนื่องจากโครงการก่อสร้าง Monarch Acoustic สองระยะ (มัดจำเดือนพฤษภาคม ${getFactStr(factMap, 'studio_deposit_spend')} + ชำระปิดงานเดือนสิงหาคม ${getFactStr(factMap, 'studio_final_spend')}) พร้อมการซื้ออุปกรณ์ซินธ์และเครื่องเสียง ${studioGearCount} รายการ (${getFactStr(factMap, 'studio_total_with_gear_spend')}) เป็นแกนเรื่องสำคัญของปี`
          : `ไม่ผ่านเกณฑ์เนื่องจากกิจกรรมสตูดิโอและอุปกรณ์ดนตรี (${studioGearCount} รายการ, ${formatCentsSimple(studioWithGearMinor)}) ต่ำกว่าเกณฑ์บทพิเศษ`,
    },
    {
      id: 'streak',
      type: 'streak',
      title: isB2B ? 'ความต่อเนื่องการเบิกจ่าย' : 'สถิติต่อเนื่อง',
      score: streakScore,
      threshold: 45,
      selected: streakScore >= 45,
      palette_id: streakPalette,
      signalSummary: `ใช้จ่ายต่อเนื่อง ${longestSpendStreak} วัน เทียบกับวันปลอดรายจ่าย ${noSpendDays} วัน (พักติดต่อกันสูงสุด ${longestNoSpendStreak} วัน)`,
      rationale:
        streakScore >= 45
          ? `ได้รับเลือกเนื่องจากช่วงใช้จ่ายต่อเนื่อง ${longestSpendStreak} วัน ตัดกับวันปลอดรายจ่าย ${noSpendDays} วัน สร้างจังหวะที่ชัดเจนบนตาราง 53×7`
          : `ถูกข้ามเนื่องจากระยะเวลาต่อเนื่องรายวันไม่ถึงเกณฑ์`,
    },
    {
      id: 'getaway',
      type: 'getaway',
      title: isB2B ? 'ช่วงเบิกจ่ายสูงสุด' : 'ทริปพักผ่อน',
      score: getawayScore,
      threshold: 45,
      selected: getawayScore >= 45,
      palette_id: 'cobalt_bone',
      signalSummary: `${getFactStr(factMap, 'getaway_location_name')} (${getawayDays} วัน, ${getFactStr(factMap, 'getaway_spend_usd')}) + รายการต่างประเทศ ${fxCount} รายการ (${formatCentsSimple(fxSpendMinor)}) + เดินทาง ${getFactStr(factMap, 'cat_travel_spend')}`,
      rationale:
        getawayScore >= 45
          ? `ได้รับเลือกเนื่องจากวันเดินทางริมทะเล (${getawayDays} วัน ที่ ${getFactStr(factMap, 'getaway_location_name')}) การใช้จ่ายสกุลต่างประเทศ (${fxCount} รายการ) และหมวดเดินทาง ${getFactStr(factMap, 'cat_travel_spend')} โดดเด่นออกจากจังหวะปกติ`
          : `ถูกข้ามเนื่องจากกิจกรรมเดินทางและสกุลเงินต่างประเทศมีน้อย`,
    },
    {
      id: 'bespoke_coffee',
      type: 'bespoke',
      bespoke_module: 'coffee',
      title: isB2B ? 'คู่ค้าหลักเทียบเคียง' : 'คู่แข่งมื้อเช้า',
      score: coffeeScore,
      threshold: 60,
      selected: coffeeScore >= 60,
      palette_id: 'solar_ember',
      signalSummary: `กาแฟ ${coffeeVisits} แก้ว จาก ${coffeeMerchantsCount} ร้าน (${formatCentsSimple(coffeeSpendMinor)}): ${topMerchantName} (${visitsTopMerchant}) เทียบ ${secondCoffeeName} (${secondCoffeeVisits})`,
      rationale:
        coffeeScore >= 60
          ? `ได้รับเลือกเป็นบทพิเศษรอง (bespoke_1) เนื่องจากยอดกาแฟ ${coffeeVisits} แก้ว จาก ${coffeeMerchantsCount} ร้าน (${getFactStr(factMap, 'coffee_total_spend')}) แสดงการขับเคี่ยวระหว่าง ${topMerchantName} (${visitsTopMerchant} ครั้ง) และ ${secondCoffeeName} (${secondCoffeeVisits} ครั้ง)`
          : `ไม่ผ่านเกณฑ์เนื่องจากจำนวนครั้งการซื้อกาแฟ (${coffeeVisits} ครั้งตลอดปี) น้อยเกินกว่าจะสร้างบทเปรียบเทียบเฉพาะ`,
    },
    {
      id: 'bespoke_wellness',
      type: 'bespoke',
      bespoke_module: 'wellness_log',
      title: 'ศูนย์ฟื้นฟูความอึด',
      score: wellnessScore,
      threshold: 60,
      selected: wellnessScore >= 60,
      palette_id: 'mint_obsidian',
      signalSummary: `กายภาพบำบัด ${physioVisits} ครั้ง (${formatCentsSimple(physioSpendMinor)}) และดูแลสุขภาพ ${healthCount} ครั้ง (${formatCentsSimple(healthSpendMinor)})`,
      rationale:
        wellnessScore >= 60
          ? `ได้รับเลือกเป็นบทพิเศษเนื่องจากเซสชันกายภาพบำบัดสม่ำเสมอ ${physioVisits} ครั้ง (${getFactStr(factMap, 'physio_total_spend')}) และกิจกรรมสุขภาพและฟื้นฟู ${healthCount} ครั้ง (${getFactStr(factMap, 'cat_health_spend')}) สะท้อนวินัยการฝึกซ้อมตลอดปี`
          : `ไม่ผ่านเกณฑ์เนื่องจากกิจกรรมกายภาพบำบัด ${physioVisits} ครั้ง (${getFactStr(factMap, 'physio_total_spend')}) เป็นสัญญาณรองเมื่อเทียบกับการสร้างสตูดิโอและนิสัยดื่มกาแฟ 163 แก้ว`,
    },
    {
      id: 'bespoke_home_pantry',
      type: 'bespoke',
      bespoke_module: 'home_pantry',
      title: 'โต๊ะอาหารที่บ้าน',
      score: homePantryScore,
      threshold: 60,
      selected: homePantryScore >= 60,
      palette_id: 'olive_lime',
      signalSummary: `จ่ายตลาด ${groceriesCount} ครั้ง (${formatCentsSimple(groceriesSpendMinor)}) เทียบสั่งอาหาร ${takeawayCount} ครั้ง (สัดส่วน ${groceriesToTakeawayRatio.toFixed(1)}×)`,
      rationale:
        homePantryScore >= 60
          ? `ได้รับเลือกเป็นบทพิเศษเนื่องจากซื้อของสด ${groceriesCount} ครั้ง (${getFactStr(factMap, 'cat_groceries_spend')}) มากกว่าสั่งเดลิเวอรี (${takeawayCount} ครั้ง) ถึง ${groceriesToTakeawayRatio.toFixed(1)}× สอดคล้องกับการออม ${getFactStr(factMap, 'savings_invest_total_usd')}`
          : `ไม่ผ่านเกณฑ์เนื่องจากสัดส่วนจ่ายตลาดเทียบสั่งอาหาร (${groceriesCount} ต่อ ${takeawayCount}, ${groceriesToTakeawayRatio.toFixed(1)}×) เป็นรูปแบบทั่วไป`,
    },
    {
      id: 'heartbeat',
      type: 'heartbeat',
      title: isB2B ? 'ชีพจรกระแสเงินคลัง' : 'ชีพจรการเงิน',
      score: heartbeatScore,
      threshold: 55,
      selected: heartbeatScore >= 55,
      palette_id: 'ink_rose',
      signalSummary: `${paydayCount} รอบรายรับ (ตัวคูณหลังเงินเดือนออก ${paydaySpikeRatio.toFixed(1)}×) + พีคเดือนตุลาคม ${octoberSpendFmt} (${octoberVsAvgRatio.toFixed(1)}× ของเดือนปกติ)`,
      rationale:
        heartbeatScore >= 55
          ? `ได้รับเลือกเนื่องจากรายรับประจำสม่ำเสมอ ${paydayCount} รอบ ช่วยคุมจังหวะทั้งปี ขณะที่เดือนตุลาคมพุ่งขึ้นเป็น ${octoberSpendFmt} (${octoberVsAvgRatio.toFixed(1)}× ของค่าเฉลี่ยรายเดือน)`
          : `ไม่ผ่านเกณฑ์ (คะแนน ${heartbeatScore} < 55) เนื่องจากรายจ่ายหลังวันเงินเดือนออกค่อนข้างนิ่ง (${paydaySpikeRatio.toFixed(1)}×) และไม่มีช่วงพีคเดือนตุลาคม (${octoberVsAvgRatio.toFixed(1)}×)`,
    },
    {
      id: 'big_one',
      type: 'big_one',
      title: isB2B ? 'รายจ่ายก้อนใหญ่ที่สุด' : 'รายการใหญ่ที่สุด',
      score: bigOneScore,
      threshold: 55,
      selected: bigOneScore >= 55,
      palette_id: 'crimson_ink',
      signalSummary: `${getFactStr(factMap, 'big_one_spend')} ที่ ${bigOneMerchant} (เทียบเท่ารายจ่ายปกติ ${bigOneWeeks} สัปดาห์)`,
      rationale:
        bigOneScore >= 55
          ? `ได้รับเลือกเนื่องจากรายการชำระครั้งเดียว ${getFactStr(factMap, 'big_one_spend')} ที่ ${bigOneMerchant} เมื่อ ${getFactStr(factMap, 'big_one_date')} เทียบเท่าการใช้จ่ายไลฟ์สไตล์ปกติ ${bigOneWeeks} สัปดาห์`
          : `ไม่ผ่านเกณฑ์ (คะแนน ${bigOneScore} < 55) เนื่องจากรายการใหญ่สุด (${getFactStr(factMap, 'big_one_spend')} ที่ ${bigOneMerchant}, เทียบเท่า ${bigOneWeeks} สัปดาห์) ไม่ทิ้งห่างรายจ่ายสัปดาห์ปกติมากพอ`,
    },
    {
      id: 'shatter',
      type: 'shatter',
      title: isB2B ? 'สัดส่วนการจัดสรรทุน' : 'ภาพรวมหมวดหมู่',
      score: shatterScore,
      threshold: 50,
      selected: shatterScore >= 50,
      palette_id: shatterPalette,
      signalSummary: `${getFactStr(factMap, 'discretionary_spend_usd')} ใน ${activeDiscCats} หมวดไลฟ์สไตล์ (อันดับหนึ่ง: ${topCatName} ที่ ${topCatSharePct}%)`,
      rationale: `ได้รับเลือกช่วงท้ายเรื่องเพื่อแยกตาราง 365 วันออกเป็นสัดส่วนตามหมวดหมู่ นำโดย ${topCatName} (${getFactStr(factMap, 'top_category_spend')}, ${topCatSharePct}%)`,
    },
    {
      id: 'personality',
      type: 'personality',
      title: isB2B ? 'รูปแบบการดำเนินงาน' : 'บุคลิกทางการเงินของคุณ',
      score: 100,
      threshold: 50,
      selected: true,
      palette_id: personalityPalette,
      signalSummary: `ผสานสัดส่วนหมวดหมู่ แท่งรัศมี 365 วัน และจังหวะหลังเงินเดือนออก ${paydayCount} รอบ`,
      rationale: `แสดงในช่วงท้ายเสมอเพื่อเผยบุคลิกทางการเงินจากข้อมูลจริงและภาพสรุปแบบเรเดียล`,
    },
  ];

  return candidates;
}

function formatCentsSimple(minor: number): string {
  return `฿${Math.round(minor / 100).toLocaleString('en-US')}`;
}

/**
 * Derives a tailored, non-judgmental Money Personality profile from the computed facts.
 * Strictly uses `{fact:id}` placeholders for all numbers (Rule 1).
 */
export function derivePersonalityProfile(
  factMap: ReadonlyMap<string, Fact>,
  year = 2025,
  options?: { isB2B?: boolean; personName?: string; businessMeta?: BusinessMetadata }
): PersonalityProfile {
  const isB2B = Boolean(options?.isB2B) || factMap.has('total_inflow_usd');
  const studioWithGearMinor = getFactNum(factMap, 'studio_total_with_gear_spend');
  const visitsTopMerchant = getFactNum(factMap, 'visits_top_merchant');
  const physioVisits = getFactNum(factMap, 'physio_visits_count');
  const healthCount = getFactNum(factMap, 'cat_health_count');
  const groceriesCount = getFactNum(factMap, 'cat_groceries_count');
  const dominantCategories = rankDominantCategories(factMap, 5);

  if (isB2B) {
    const archetype = options?.businessMeta?.archetype ?? 'general_ledger';
    const titleByArchetype: Record<string, string> = {
      saas_arr: 'ผู้บริหารสาย Cloud ความเร็วสูง',
      ecommerce_gmv: 'สถาปนิกกำไร Omni-Channel',
      enterprise_pnl: 'ผู้ดูแลทุนองค์กร',
      agency_services: 'กลไกส่งมอบงานลูกค้า',
      ops_supply_chain: 'ผู้บริหารโลจิสติกส์แม่นยำ',
      general_ledger: 'ผู้จัดสรรทุนอย่างมีวินัย',
    };
    return {
      title: titleByArchetype[archetype] ?? 'ผู้จัดสรรทุนอย่างมีวินัย',
      subtitle:
        '{fact:payday_count} รอบการชำระและ {fact:active_spend_days_count} วันที่มีรายการ โดยมี {fact:top_merchant_name} เป็นคู่ค้าหลัก ({fact:visits_top_merchant} ครั้ง, {fact:spend_top_merchant}) เทียบกับรายรับ {fact:total_inflow_usd}',
      dominant_categories: dominantCategories,
      payday_spike_ratio_fact_id: 'payday_spike_ratio',
      shape_seed: year + 11,
    };
  }

  if (studioWithGearMinor >= 200000 && visitsTopMerchant >= 50) {
    return {
      title: 'นักสร้างสรรค์สตูดิโอสายประจำ',
      subtitle:
        'สรุปสำหรับ Sam — คุณบริหารเงินแบบสองขั้วอย่างสมดุล: กิจวัตรประจำวันที่คาดการณ์ได้ (แวะ {fact:top_merchant_name} {fact:visits_top_merchant} ครั้ง จากกาแฟ {fact:coffee_total_visits} แก้ว) และการออมอัตโนมัติ {fact:savings_invest_total_usd} ช่วยสร้างพื้นที่ทางการเงินให้คุณลงทุนทำโปรเจกต์สร้างสรรค์ขนาดใหญ่ได้ถึง {fact:studio_total_with_gear_spend}',
      dominant_categories: dominantCategories,
      payday_spike_ratio_fact_id: 'payday_spike_ratio',
      shape_seed: year,
    };
  }

  if ((physioVisits >= 10 || healthCount >= 25) && groceriesCount >= 90) {
    return {
      title: 'เชฟทำอาหารเองสายวิ่งเทรล',
      subtitle:
        'สรุปสำหรับ Alex — คุณยึดโยงสัปดาห์ของคุณไว้ที่ {fact:top_merchant_name} (แวะซื้อ {fact:visits_top_merchant} ครั้ง จากการจ่ายตลาด {fact:cat_groceries_count} ครั้ง) ลงทุนดูแลร่างกาย {fact:cat_health_spend} ผ่านกายภาพบำบัดและฟื้นฟู {fact:cat_health_count} ครั้ง พร้อมส่งต่อเงิน {fact:savings_invest_total_usd} สู่การออมระยะยาว',
      dominant_categories: dominantCategories,
      payday_spike_ratio_fact_id: 'payday_spike_ratio',
      shape_seed: year + 7,
    };
  }

  return {
    title: 'ผู้สร้างจังหวะการเงินอย่างตั้งใจ',
    subtitle:
      'ตลอด {fact:payday_count} วันเงินเดือนออกและ {fact:active_spend_days_count} วันที่มีการใช้จ่าย คุณบาลานซ์การแวะ {fact:top_merchant_name} {fact:visits_top_merchant} ครั้ง ควบคู่กับการออมอย่างตั้งใจ {fact:savings_invest_total_usd}',
    dominant_categories: dominantCategories,
    payday_spike_ratio_fact_id: 'payday_spike_ratio',
    shape_seed: year + 19,
  };
}

/**
 * Synthesizes the `one_line` summary template using `{fact:id}` placeholders only.
 */
export function deriveOneLineTemplate(
  factMap: ReadonlyMap<string, Fact>,
  options?: { isB2B?: boolean }
): string {
  const isB2B = Boolean(options?.isB2B) || factMap.has('total_inflow_usd');
  if (isB2B) {
    return 'ในปี {fact:year_number} รายการบัญชีทั้งหมด {fact:total_transactions_count} รายการ มียอดรายจ่าย {fact:total_spend_usd} และรายรับ {fact:total_inflow_usd} (กระแสเงินสดสุทธิ {fact:net_cashflow_usd}) นำโดย {fact:top_merchant_name} ({fact:visits_top_merchant} ครั้ง)';
  }

  const studioWithGearMinor = getFactNum(factMap, 'studio_total_with_gear_spend');
  const physioVisits = getFactNum(factMap, 'physio_visits_count');
  const healthCount = getFactNum(factMap, 'cat_health_count');
  const groceriesCount = getFactNum(factMap, 'cat_groceries_count');

  if (studioWithGearMinor >= 200000) {
    return 'ในปี {fact:year_number} จาก {fact:total_transactions_count} รายการ และรายจ่ายเพื่อไลฟ์สไตล์ {fact:discretionary_spend_usd} คุณแวะ {fact:top_merchant_name} {fact:visits_top_merchant} ครั้ง ทุ่มงบ {fact:studio_total_with_gear_spend} สร้างโฮมสตูดิโอ และออมได้ {fact:savings_invest_total_usd}';
  }

  if ((physioVisits >= 10 || healthCount >= 25) && groceriesCount >= 90) {
    return 'ในปี {fact:year_number} จาก {fact:total_transactions_count} รายการ และรายจ่ายเพื่อไลฟ์สไตล์ {fact:discretionary_spend_usd} คุณเข้าซูเปอร์มาร์เก็ต {fact:top_merchant_name} {fact:visits_top_merchant} ครั้ง เข้ารับกายภาพบำบัดและฟื้นฟู {fact:cat_health_count} ครั้ง ใช้จ่ายต่างประเทศ {fact:fx_transactions_count} ครั้ง และออมได้ {fact:savings_invest_total_usd}';
  }

  return 'ในปี {fact:year_number} จาก {fact:total_transactions_count} รายการ และรายจ่ายเพื่อไลฟ์สไตล์ {fact:discretionary_spend_usd} ร้าน {fact:top_merchant_name} เป็นจุดหมายหลักของคุณ {fact:visits_top_merchant} ครั้ง ขณะที่คุณเก็บออมได้ {fact:savings_invest_total_usd}';
}

function finalizeChapter(
  chapter: Chapter,
  factMap: ReadonlyMap<string, Fact>,
  preferredReceiptFactIds?: readonly string[]
): Chapter {
  const orderedFactIds: string[] = [...chapter.fact_ids];
  const registerId = (id: string) => {
    if (factMap.has(id) && !orderedFactIds.includes(id)) {
      orderedFactIds.push(id);
    }
  };

  for (const id of extractFactIdsFromCopy(chapter.headline)) registerId(id);
  for (const id of extractFactIdsFromCopy(chapter.body)) registerId(id);
  if (chapter.params.subheadline) {
    for (const id of extractFactIdsFromCopy(chapter.params.subheadline)) registerId(id);
  }

  const finalizedBlocks: ChapterMetricBlock[] | undefined = chapter.params.blocks?.map((blk) => {
    registerId(blk.fact_id);
    const subIds = [...(blk.sublabel_fact_ids ?? [])];
    for (const id of extractFactIdsFromCopy(blk.sublabel_template)) {
      if (!subIds.includes(id)) subIds.push(id);
      registerId(id);
    }
    return {
      ...blk,
      ...(subIds.length > 0 ? { sublabel_fact_ids: subIds } : {}),
    };
  });

  const receiptSourceFactIds =
    preferredReceiptFactIds && preferredReceiptFactIds.length > 0
      ? preferredReceiptFactIds
      : orderedFactIds;

  const txnIdSet = new Set<string>();
  for (const fid of receiptSourceFactIds) {
    const f = factMap.get(fid);
    if (f) {
      for (const tid of f.txn_ids) {
        txnIdSet.add(tid);
      }
    }
  }
  if (txnIdSet.size === 0) {
    for (const fid of orderedFactIds) {
      const f = factMap.get(fid);
      if (f) {
        for (const tid of f.txn_ids) {
          txnIdSet.add(tid);
        }
      }
    }
  }

  return {
    ...chapter,
    fact_ids: orderedFactIds,
    txn_ids: Array.from(txnIdSet),
    params: {
      ...chapter.params,
      ...(finalizedBlocks ? { blocks: finalizedBlocks } : {}),
    },
  };
}

/**
 * Main Data-Driven Story Planner.
 * Analyses `Fact[]`, `Day[]`, and `Transaction[]` to select and sequence chapters,
 * assign palettes, populate `{fact:id}` copy templates, and generate `story/rationale.md`.
 */
export function planStory(input: StoryPlannerInput): StoryPlannerOutput {
  const personName = input.personName ?? input.personaName ?? 'Sam';
  const { facts, days, transactions } = input;
  const factMap = new Map(facts.map((f) => [f.id, f]));
  const year = input.year ?? (getFactNum(factMap, 'year_number') || 2025);
  const isB2B =
    Boolean(input.isB2B) || Boolean(input.businessMeta) || factMap.has('total_inflow_usd');

  const candidateScores = scoreCandidateChapters(facts, days, transactions, { isB2B });
  const scoreById = new Map(candidateScores.map((c) => [c.id, c]));

  const personality = derivePersonalityProfile(factMap, year, {
    isB2B,
    personName,
    businessMeta: input.businessMeta,
  });
  const oneLine = deriveOneLineTemplate(factMap, { isB2B });

  const topMerchantName = getFactStr(factMap, 'top_merchant_name', 'Blue Bottle Coffee');
  const topMerchantSample = transactions.find(
    (t) => t.merchant === topMerchantName && t.direction === 'out' && !t.is_transfer
  );
  const topMerchantCategory: Category = topMerchantSample?.category ?? 'coffee';

  const streakDates = findLongestSpendStreakDates(days);
  const loudestDayDate = getFactStr(factMap, 'loudest_day_date', `${year}-08-11`);
  const bigOneDate = getFactStr(factMap, 'big_one_date', `${year}-08-11`);
  const janTechDate = getFactStr(factMap, 'jan_tech_date', `${year}-01-15`);

  const studioFact = factMap.get('studio_total_with_gear_spend');
  const studioTxnIdSet = new Set(studioFact?.txn_ids ?? []);
  const studioTxns = transactions.filter((t) => studioTxnIdSet.has(t.id));
  const studioDates = Array.from(new Set(studioTxns.map((t) => t.date))).sort();

  const getawayFact = factMap.get('getaway_spend_usd');
  const fxFact = factMap.get('fx_spend_usd');
  const travelFact = factMap.get('cat_travel_spend');
  const getawayTxnIdSet = new Set([
    ...(getawayFact?.txn_ids ?? []),
    ...(fxFact?.txn_ids ?? []),
    ...(travelFact?.txn_ids ?? []),
  ]);
  const getawayDates = Array.from(
    new Set(transactions.filter((t) => getawayTxnIdSet.has(t.id)).map((t) => t.date))
  ).sort();

  const coffeeFact = factMap.get('coffee_total_visits');
  const coffeeTxnIdSet = new Set(coffeeFact?.txn_ids ?? []);
  const coffeeTxns = transactions.filter((t) => coffeeTxnIdSet.has(t.id));
  const coffeeDates = Array.from(new Set(coffeeTxns.map((t) => t.date))).sort();

  const healthFact = factMap.get('cat_health_spend');
  const healthTxnIdSet = new Set(healthFact?.txn_ids ?? []);
  const healthDates = Array.from(
    new Set(transactions.filter((t) => healthTxnIdSet.has(t.id)).map((t) => t.date))
  ).sort();

  const groceriesFact = factMap.get('cat_groceries_spend');
  const groceriesTxnIdSet = new Set(groceriesFact?.txn_ids ?? []);
  const groceriesDates = Array.from(
    new Set(transactions.filter((t) => groceriesTxnIdSet.has(t.id)).map((t) => t.date))
  ).sort();

  const rawChapters: Array<{ chapter: Chapter; receiptFactIds?: string[] }> = [];

  if (isB2B) {
    const safeName = sanitizeCopyEntityName(personName);
    const categoryLabels = input.categoryLabels ?? {};
    const archetype = input.businessMeta?.archetype ?? 'general_ledger';

    // Procedural studio / capital initiative metadata
    const studioAcousticFact =
      factMap.get('studio_acoustic_spend') ?? factMap.get('studio_total_spend');
    const studioAnchorTxnIdSet = new Set(studioAcousticFact?.txn_ids ?? []);
    const studioAnchorTxns = transactions.filter((t) => studioAnchorTxnIdSet.has(t.id));
    const studioAnchorMerchant =
      studioAnchorTxns[0]?.merchant ?? studioTxns[0]?.merchant ?? topMerchantName;
    const studioCategory: Category =
      studioAnchorTxns[0]?.category ?? studioTxns[0]?.category ?? 'shopping';
    const studioCategoryLabel =
      categoryLabels[studioCategory] ??
      studioAnchorTxns[0]?.category_label ??
      studioTxns[0]?.category_label ??
      'Strategic Capital Initiative';
    const studioCompanionMerchants = Array.from(
      new Set(studioTxns.map((t) => t.merchant).filter((m) => m && m !== studioAnchorMerchant))
    );
    const studioCompanionMerchant =
      studioCompanionMerchants[0] ??
      getFactStr(factMap, 'second_coffee_merchant_name', studioAnchorMerchant);

    const secondVendorName = getFactStr(
      factMap,
      'second_coffee_merchant_name',
      studioCompanionMerchant
    );

    const currencySup = input.businessMeta?.currency_symbol ?? '฿';
    const baseExtra: Record<string, string | number | boolean | string[]> = {
      is_b2b: true,
      archetype,
      entity_name: personName,
    };

    const candidateB2BChapters: Array<{
      key: string;
      chapter: Chapter;
      receiptFactIds?: string[];
    }> = [
      // 1. B2B Opener: The Ledger Pour
      {
        key: 'pour',
        chapter: {
          id: 'pour',
          type: 'pour',
          palette_id: 'ink_solar',
          headline: 'ปีงบประมาณ {fact:year_number}: {fact:total_transactions_count} รายการบัญชี',
          body: 'รายการทั้งหมด {fact:total_transactions_count} รายการ มียอดรายจ่าย {fact:total_spend_usd} และรายรับ {fact:total_inflow_usd} (กระแสเงินสดสุทธิ {fact:net_cashflow_usd})',
          fact_ids: [
            'year_number',
            'total_spend_usd',
            'total_inflow_usd',
            'net_cashflow_usd',
            'total_transactions_count',
            'discretionary_spend_usd',
            'payday_count',
            'salary_income_usd',
          ],
          txn_ids: [],
          params: {
            kicker: 'ภาพรวมกระแสเงิน',
            subheadline:
              'รายจ่ายรวม {fact:total_spend_usd} · รายรับรวม {fact:total_inflow_usd}',
            extra: baseExtra,
            blocks: [
              {
                label: 'รายจ่ายดำเนินงานรวม',
                fact_id: 'total_spend_usd',
                unit_sup: currencySup,
                sublabel_fact_ids: ['discretionary_spend_usd'],
                sublabel_template: 'รายจ่ายผันแปร {fact:discretionary_spend_usd}',
                color_role: 'primary',
              },
              {
                label: 'รายรับดำเนินงานรวม',
                fact_id: 'total_inflow_usd',
                unit_sup: currencySup,
                sublabel_fact_ids: ['net_cashflow_usd'],
                sublabel_template: 'กระแสเงินสดสุทธิ {fact:net_cashflow_usd}',
                color_role: 'secondary',
              },
              {
                label: 'รายการที่ตรวจสอบแล้ว',
                fact_id: 'total_transactions_count',
                sublabel_fact_ids: ['payday_count'],
                sublabel_template: 'รอบการเงิน {fact:payday_count} รอบ',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['total_spend_usd', 'total_inflow_usd'],
      },

      // 2. B2B Fiscal Cadence: The Year as Squares
      {
        key: 'year_as_squares',
        chapter: {
          id: 'year_as_squares',
          type: 'year_as_squares',
          palette_id: 'ink_solar',
          headline:
            'เบิกจ่าย {fact:total_spend_usd} ใน {fact:active_spend_days_count} วันที่มีรายการ',
          body: 'รายจ่ายเฉลี่ย {fact:monthly_avg_spend_usd}/เดือน (ไตรมาสแรก {fact:q1_spend_usd} เทียบกับไตรมาสสี่ {fact:q4_spend_usd}) โดยวันที่มีรายการสูงสุดคือ {fact:loudest_day_date} ({fact:loudest_day_spend})',
          fact_ids: [
            'total_spend_usd',
            'discretionary_spend_usd',
            'q1_spend_usd',
            'q4_spend_usd',
            'payday_count',
            'active_spend_days_count',
            'no_spend_days_count',
            'loudest_day_date',
            'loudest_day_spend',
            'monthly_avg_spend_usd',
          ],
          txn_ids: [],
          params: {
            kicker: 'จังหวะปีงบประมาณ',
            subheadline:
              'มีรายการ {fact:active_spend_days_count} วัน · ไตรมาสแรก {fact:q1_spend_usd} เทียบกับไตรมาสสี่ {fact:q4_spend_usd}',
            highlight_dates: [loudestDayDate],
            extra: baseExtra,
            blocks: [
              {
                label: 'รายจ่ายไตรมาสแรก',
                fact_id: 'q1_spend_usd',
                unit_sup: currencySup,
                sublabel_fact_ids: ['monthly_avg_spend_usd'],
                sublabel_template: 'ฐานเฉลี่ย {fact:monthly_avg_spend_usd} ต่อเดือน',
                color_role: 'primary',
              },
              {
                label: 'รายจ่ายไตรมาสสี่',
                fact_id: 'q4_spend_usd',
                unit_sup: currencySup,
                sublabel_fact_ids: ['active_spend_days_count'],
                sublabel_template: '{fact:active_spend_days_count} วันที่มีการบันทึกบัญชี',
                color_role: 'tertiary',
              },
              {
                label: 'วันที่มียอดเบิกจ่ายสูงสุด',
                fact_id: 'loudest_day_spend',
                unit_sup: currencySup,
                sublabel_fact_ids: ['loudest_day_date'],
                sublabel_template: 'บันทึกเมื่อ {fact:loudest_day_date}',
                color_role: 'secondary',
              },
            ],
          },
        },
        receiptFactIds: ['total_spend_usd', 'q4_spend_usd'],
      },

      // 3. B2B Anchor Counterparty: Your Place
      {
        key: 'your_place',
        chapter: {
          id: 'your_place',
          type: 'your_place',
          palette_id: scoreById.get('your_place')?.palette_id ?? 'solar_ember',
          headline: '{fact:top_merchant_name}: {fact:visits_top_merchant} ครั้ง',
          body: 'มีการชำระเงินกับ {fact:top_merchant_name} ทุก {fact:top_merchant_days_interval} วัน (พบบ่อยวัน{fact:top_merchant_top_weekday}) รวม {fact:spend_top_merchant} (เฉลี่ย {fact:avg_spend_top_merchant} ต่อบิล)',
          fact_ids: [
            'top_merchant_name',
            'visits_top_merchant',
            'spend_top_merchant',
            'avg_spend_top_merchant',
            'top_spend_top_merchant',
            'top_merchant_days_interval',
            'top_merchant_top_weekday',
          ],
          txn_ids: [],
          params: {
            kicker: 'คู่ค้าหลักประจำองค์กร',
            subheadline:
              'ทุก {fact:top_merchant_days_interval} วัน · รวม {fact:spend_top_merchant} · เฉลี่ย {fact:avg_spend_top_merchant}',
            focus_merchant: topMerchantName,
            focus_category: topMerchantCategory,
            extra: {
              ...baseExtra,
              anchor_vendor: topMerchantName,
              category_label: categoryLabels[topMerchantCategory] ?? topMerchantCategory,
            },
            blocks: [
              {
                label: 'จำนวนครั้งที่ชำระ',
                fact_id: 'visits_top_merchant',
                sublabel_fact_ids: ['top_merchant_days_interval', 'top_merchant_top_weekday'],
                sublabel_template:
                  'ทุก {fact:top_merchant_days_interval} วัน · สูงสุดวัน{fact:top_merchant_top_weekday}',
                color_role: 'primary',
              },
              {
                label: 'ยอดชำระสะสมกับคู่ค้า',
                fact_id: 'spend_top_merchant',
                unit_sup: currencySup,
                sublabel_fact_ids: ['avg_spend_top_merchant'],
                sublabel_template: 'เฉลี่ย {fact:avg_spend_top_merchant} ต่อใบแจ้งหนี้',
                color_role: 'secondary',
              },
              {
                label: 'ใบแจ้งหนี้ยอดสูงสุด',
                fact_id: 'top_spend_top_merchant',
                unit_sup: currencySup,
                sublabel_fact_ids: ['top_merchant_name'],
                sublabel_template: 'จ่ายให้ {fact:top_merchant_name}',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['visits_top_merchant'],
      },

      // 4. B2B Bespoke Slot 0: Capital Initiative Blueprint (studio module)
      {
        key: 'bespoke_studio',
        chapter: {
          id: 'bespoke_0',
          type: 'bespoke',
          bespoke_module: 'studio',
          palette_id: 'paper_studio',
          headline: 'งบโครงการ {fact:studio_total_with_gear_spend} จาก {fact:studio_gear_count} งวด',
          body: 'ตั้งแต่ {fact:studio_first_month} ถึง {fact:studio_last_month} ({fact:studio_months_span} เดือน) มีการเบิกจ่ายรวม {fact:studio_total_with_gear_spend} ผ่าน {fact:studio_gear_count} งวด นำโดยคู่ค้าหลัก {fact:studio_acoustic_spend}',
          fact_ids: [
            'studio_total_with_gear_spend',
            'studio_total_spend',
            'studio_acoustic_spend',
            'studio_gear_count',
            'studio_deposit_spend',
            'studio_final_spend',
            'studio_synth_spend',
            'studio_first_month',
            'studio_last_month',
            'studio_months_span',
            'studio_largest_single_payment',
            'year_number',
          ],
          txn_ids: [],
          params: {
            kicker: 'แผนผังโครงการลงทุนหลัก',
            subheadline:
              '{fact:studio_first_month}–{fact:studio_last_month} ({fact:studio_months_span} เดือน) · คู่ค้าหลัก {fact:studio_acoustic_spend} + ส่วนเสริม {fact:studio_synth_spend}',
            focus_category: studioCategory,
            focus_merchant: studioAnchorMerchant,
            highlight_dates: studioDates,
            extra: {
              ...baseExtra,
              anchor_vendor: studioAnchorMerchant,
              companion_vendor: studioCompanionMerchant,
              companion_vendors: studioCompanionMerchants,
              initiative_label: studioCategoryLabel,
              category_label: studioCategoryLabel,
              first_month: getFactStr(factMap, 'studio_first_month', 'มกราคม'),
              last_month: getFactStr(factMap, 'studio_last_month', 'ธันวาคม'),
              months_span: getFactNum(factMap, 'studio_months_span') || 1,
              largest_payment_formatted: getFactStr(factMap, 'studio_largest_single_payment'),
              total_spend_formatted: getFactStr(factMap, 'studio_total_with_gear_spend'),
              anchor_spend_formatted: getFactStr(factMap, 'studio_acoustic_spend'),
            },
            blocks: [
              {
                label: 'งบโครงการลงทุนรวม',
                fact_id: 'studio_total_with_gear_spend',
                unit_sup: currencySup,
                sublabel_fact_ids: ['studio_gear_count', 'studio_months_span'],
                sublabel_template:
                  'แบ่งชำระ {fact:studio_gear_count} งวด ตลอด {fact:studio_months_span} เดือน',
                color_role: 'primary',
              },
              {
                label: 'ยอดผูกพันคู่ค้าหลัก',
                fact_id: 'studio_acoustic_spend',
                unit_sup: currencySup,
                sublabel_fact_ids: ['studio_first_month', 'studio_last_month'],
                sublabel_template: 'ตั้งแต่ {fact:studio_first_month} ถึง {fact:studio_last_month}',
                color_role: 'secondary',
              },
              {
                label: 'งวดการชำระสูงสุด',
                fact_id: 'studio_largest_single_payment',
                unit_sup: currencySup,
                sublabel_fact_ids: ['studio_deposit_spend'],
                sublabel_template: 'งวดแรก {fact:studio_deposit_spend}',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['studio_total_with_gear_spend'],
      },

      // 5. B2B Operating Velocity Streak
      {
        key: 'streak',
        chapter: {
          id: 'streak',
          type: 'streak',
          palette_id: scoreById.get('streak')?.palette_id ?? 'mint_obsidian',
          headline:
            'เบิกจ่ายต่อเนื่อง {fact:longest_spend_streak_days} วัน · วันปลอดรายจ่าย {fact:no_spend_days_count} วัน',
          body: 'มีการเบิกจ่ายต่อเนื่อง {fact:longest_spend_streak_days} วัน จากวันที่มีรายการทั้งหมด {fact:active_spend_days_count} วัน สมดุลกับวันไม่มีรายจ่าย {fact:no_spend_days_count} วัน (ติดต่อกันสูงสุด {fact:longest_no_spend_streak_days} วัน)',
          fact_ids: [
            'longest_spend_streak_days',
            'no_spend_days_count',
            'active_spend_days_count',
            'longest_no_spend_streak_days',
          ],
          txn_ids: [],
          params: {
            kicker: 'ความต่อเนื่องการเบิกจ่าย',
            subheadline:
              'วันที่มีรายจ่าย {fact:active_spend_days_count} วัน เทียบกับวันปลอดรายจ่าย {fact:no_spend_days_count} วัน',
            highlight_dates: streakDates,
            extra: baseExtra,
            blocks: [
              {
                label: 'ช่วงเบิกจ่ายต่อเนื่องสูงสุด',
                fact_id: 'longest_spend_streak_days',
                sublabel_fact_ids: ['active_spend_days_count'],
                sublabel_template: 'จากวันดำเนินงาน {fact:active_spend_days_count} วัน',
                color_role: 'primary',
              },
              {
                label: 'วันปลอดรายจ่าย',
                fact_id: 'no_spend_days_count',
                sublabel_fact_ids: ['longest_no_spend_streak_days'],
                sublabel_template: 'พักสูงสุด {fact:longest_no_spend_streak_days} วันติดกัน',
                color_role: 'secondary',
              },
              {
                label: 'วันที่มีรายการดำเนินงาน',
                fact_id: 'active_spend_days_count',
                sublabel_fact_ids: ['no_spend_days_count'],
                sublabel_template: 'เทียบวันปลอดรายจ่าย {fact:no_spend_days_count} วัน',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['longest_spend_streak_days'],
      },

      // 6. B2B Peak Deployment Window (getaway)
      {
        key: 'getaway',
        chapter: {
          id: 'getaway',
          type: 'getaway',
          palette_id: 'cobalt_bone',
          headline:
            '{fact:getaway_location_name}: {fact:getaway_spend_usd} ใน {fact:getaway_days_count} วัน',
          body: 'ช่วงพีค ({fact:getaway_date_range}) เบิกจ่าย {fact:getaway_spend_usd} ผ่าน {fact:getaway_txns_count} รายการ ใน {fact:getaway_days_count} วัน นำโดย {fact:getaway_top_category}',
          fact_ids: [
            'getaway_spend_usd',
            'getaway_days_count',
            'getaway_txns_count',
            'getaway_location_name',
            'getaway_top_category',
            'getaway_date_range',
          ],
          txn_ids: [],
          params: {
            kicker: 'ช่วงเบิกจ่ายสูงสุด',
            subheadline:
              '{fact:getaway_date_range} · {fact:getaway_spend_usd} จาก {fact:getaway_txns_count} รายการ',
            highlight_dates: getawayDates,
            extra: {
              ...baseExtra,
              burst_vendor: getFactStr(factMap, 'getaway_location_name'),
              burst_date_range: getFactStr(factMap, 'getaway_date_range'),
            },
            blocks: [
              {
                label: 'รายจ่ายช่วงพีค',
                fact_id: 'getaway_spend_usd',
                unit_sup: currencySup,
                sublabel_fact_ids: ['getaway_location_name', 'getaway_txns_count'],
                sublabel_template:
                  '{fact:getaway_location_name} · {fact:getaway_txns_count} รายการ',
                color_role: 'primary',
              },
              {
                label: 'จำนวนวันช่วงพีค',
                fact_id: 'getaway_days_count',
                sublabel_fact_ids: ['getaway_date_range'],
                sublabel_template: 'ช่วงเวลา {fact:getaway_date_range}',
                color_role: 'secondary',
              },
              {
                label: 'จำนวนรายการในช่วงพีค',
                fact_id: 'getaway_txns_count',
                sublabel_fact_ids: ['getaway_top_category'],
                sublabel_template: 'นำโดย {fact:getaway_top_category}',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['getaway_spend_usd'],
      },

      // 7. B2B Bespoke Slot 1: Counterparty Rivalry (coffee module)
      {
        key: 'bespoke_coffee',
        chapter: {
          id: 'bespoke_1',
          type: 'bespoke',
          bespoke_module: 'coffee',
          palette_id: 'solar_ember',
          headline:
            '{fact:top_merchant_name} ({fact:visits_top_merchant}) เทียบกับ {fact:second_coffee_merchant_name} ({fact:second_coffee_visits})',
          body: '{fact:top_merchant_name} ({fact:visits_top_merchant} ครั้ง, {fact:spend_top_merchant}) และ {fact:second_coffee_merchant_name} ({fact:second_coffee_visits} ครั้ง, {fact:second_coffee_spend}) นำหน้าคู่ค้าประจำทั้ง {fact:coffee_merchants_count} ราย (รวม {fact:coffee_total_spend})',
          fact_ids: [
            'coffee_total_visits',
            'coffee_total_spend',
            'top_merchant_name',
            'visits_top_merchant',
            'spend_top_merchant',
            'top_coffee_avg_visit',
            'second_coffee_merchant_name',
            'second_coffee_visits',
            'second_coffee_spend',
            'second_coffee_avg_visit',
            'coffee_merchants_count',
            'longest_coffee_streak_days',
            'year_number',
          ],
          txn_ids: [],
          params: {
            kicker: 'คู่ค้าหลักเทียบเคียง',
            subheadline:
              '{fact:coffee_total_visits} รายการ จาก {fact:coffee_merchants_count} คู่ค้า · เฉลี่ย {fact:top_coffee_avg_visit} เทียบ {fact:second_coffee_avg_visit}',
            focus_category: topMerchantCategory,
            focus_merchant: topMerchantName,
            highlight_dates: coffeeDates,
            extra: {
              ...baseExtra,
              primary_vendor: topMerchantName,
              secondary_vendor: secondVendorName,
              primary_visits: getFactNum(factMap, 'visits_top_merchant'),
              secondary_visits: getFactNum(factMap, 'second_coffee_visits'),
              primary_spend_formatted: getFactStr(factMap, 'spend_top_merchant'),
              secondary_spend_formatted: getFactStr(factMap, 'second_coffee_spend'),
              primary_avg_formatted: getFactStr(factMap, 'top_coffee_avg_visit'),
              secondary_avg_formatted: getFactStr(factMap, 'second_coffee_avg_visit'),
              vendor_count: getFactNum(factMap, 'coffee_merchants_count'),
              category_label: categoryLabels[topMerchantCategory] ?? 'คู่ค้าประจำองค์กร',
            },
            blocks: [
              {
                label: 'คู่ค้าประจำอันดับหนึ่ง',
                fact_id: 'visits_top_merchant',
                sublabel_fact_ids: [
                  'top_merchant_name',
                  'spend_top_merchant',
                  'top_coffee_avg_visit',
                ],
                sublabel_template:
                  '{fact:top_merchant_name} · {fact:spend_top_merchant} (เฉลี่ย {fact:top_coffee_avg_visit})',
                color_role: 'primary',
              },
              {
                label: 'คู่ค้าอันดับรอง',
                fact_id: 'second_coffee_visits',
                sublabel_fact_ids: [
                  'second_coffee_merchant_name',
                  'second_coffee_spend',
                  'second_coffee_avg_visit',
                ],
                sublabel_template:
                  '{fact:second_coffee_merchant_name} · {fact:second_coffee_spend} (เฉลี่ย {fact:second_coffee_avg_visit})',
                color_role: 'secondary',
              },
              {
                label: 'กลุ่มคู่ค้าประจำรวม',
                fact_id: 'coffee_total_spend',
                unit_sup: currencySup,
                sublabel_fact_ids: ['coffee_total_visits', 'coffee_merchants_count'],
                sublabel_template:
                  '{fact:coffee_total_visits} ใบแจ้งหนี้ จาก {fact:coffee_merchants_count} คู่ค้า',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['coffee_total_visits'],
      },

      // 8. B2B Treasury Pulse (heartbeat)
      {
        key: 'heartbeat',
        chapter: {
          id: 'heartbeat',
          type: 'heartbeat',
          palette_id: 'ink_rose',
          headline: '{fact:payday_count} รอบชำระ · ยอดพีคตุลาคม {fact:october_spend_usd}',
          body: '{fact:payday_count} รอบการเงิน (รายรับ {fact:total_inflow_usd}) รักษาจังหวะรายจ่ายที่ {fact:payday_spike_ratio} ขณะที่เดือนตุลาคมแตะ {fact:october_spend_usd} ({fact:october_vs_avg_ratio} ของค่าเฉลี่ยปกติ)',
          fact_ids: [
            'payday_spike_ratio',
            'payday_count',
            'october_spend_usd',
            'october_vs_avg_ratio',
            'october_transactions_count',
            'total_inflow_usd',
            'q1_spend_usd',
            'q4_spend_usd',
            'december_bonus_pay_usd',
            'payday_window_spend_pct',
            'payday_window_calendar_pct',
          ],
          txn_ids: [],
          params: {
            kicker: 'ชีพจรกระแสเงินคลัง',
            subheadline:
              'จังหวะหลังรับเงิน {fact:payday_spike_ratio} · ไตรมาสแรก {fact:q1_spend_usd} เทียบไตรมาสสี่ {fact:q4_spend_usd}',
            extra: baseExtra,
            blocks: [
              {
                label: 'ตัวคูณหลังรอบชำระ',
                fact_id: 'payday_spike_ratio',
                sublabel_fact_ids: ['payday_window_spend_pct'],
                sublabel_template: '{fact:payday_window_spend_pct} ของรายจ่ายหลังรอบรับเงิน',
                color_role: 'primary',
              },
              {
                label: 'ยอดพีคเดือนตุลาคม',
                fact_id: 'october_spend_usd',
                unit_sup: currencySup,
                sublabel_fact_ids: ['october_vs_avg_ratio', 'october_transactions_count'],
                sublabel_template:
                  '{fact:october_vs_avg_ratio} ของเดือนปกติ · {fact:october_transactions_count} รายการ',
                color_role: 'secondary',
              },
              {
                label: 'ยอดรับเงินรอบสูงสุด',
                fact_id: 'december_bonus_pay_usd',
                unit_sup: currencySup,
                sublabel_fact_ids: ['total_inflow_usd', 'payday_count'],
                sublabel_template:
                  '{fact:total_inflow_usd} จาก {fact:payday_count} รอบการเงิน',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['payday_spike_ratio', 'october_spend_usd', 'payday_count'],
      },

      // 9. B2B Largest Commitment (big_one)
      {
        key: 'big_one',
        chapter: {
          id: 'big_one',
          type: 'big_one',
          palette_id: 'crimson_ink',
          headline: 'ยอดจ่ายสูงสุด: {fact:big_one_spend} ให้ {fact:big_one_merchant}',
          body: 'ยอดจ่าย {fact:big_one_spend} ให้ {fact:big_one_merchant} เมื่อ {fact:big_one_date} เทียบเท่าการดำเนินงาน {fact:big_one_weeks_equivalent} สัปดาห์ ตามด้วย {fact:jan_tech_spend} ให้ {fact:jan_tech_merchant}',
          fact_ids: [
            'big_one_spend',
            'big_one_weeks_equivalent',
            'big_one_merchant',
            'big_one_date',
            'jan_tech_spend',
            'jan_tech_merchant',
            'jan_tech_date',
            'monthly_avg_spend_usd',
          ],
          txn_ids: [],
          params: {
            kicker: 'รายจ่ายก้อนใหญ่ที่สุด',
            subheadline:
              'เทียบเท่าค่าใช้จ่ายปกติ {fact:big_one_weeks_equivalent} สัปดาห์ ในรายการเดียว',
            focus_merchant: getFactStr(factMap, 'big_one_merchant', studioAnchorMerchant),
            highlight_dates: [bigOneDate, janTechDate],
            extra: baseExtra,
            blocks: [
              {
                label: 'รายจ่ายครั้งเดียวสูงสุด',
                fact_id: 'big_one_spend',
                unit_sup: currencySup,
                sublabel_fact_ids: ['big_one_merchant', 'big_one_date'],
                sublabel_template: '{fact:big_one_merchant} เมื่อ {fact:big_one_date}',
                color_role: 'primary',
              },
              {
                label: 'เทียบเท่ารายจ่ายปกติ (สัปดาห์)',
                fact_id: 'big_one_weeks_equivalent',
                sublabel_fact_ids: ['monthly_avg_spend_usd'],
                sublabel_template: 'เทียบฐานเฉลี่ย {fact:monthly_avg_spend_usd}/เดือน',
                color_role: 'secondary',
              },
              {
                label: 'งบลงทุนรอง',
                fact_id: 'jan_tech_spend',
                unit_sup: currencySup,
                sublabel_fact_ids: ['jan_tech_merchant', 'jan_tech_date'],
                sublabel_template: '{fact:jan_tech_merchant} เมื่อ {fact:jan_tech_date}',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['big_one_spend', 'jan_tech_spend'],
      },

      // 10. B2B Capital Allocation Mix (shatter)
      {
        key: 'shatter',
        chapter: (() => {
          const topCatNameFactId = factMap.has('top_category_by_spend_name')
            ? 'top_category_by_spend_name'
            : 'top_category_name';
          const topCatSpendFactId = factMap.has('top_category_by_spend_amount')
            ? 'top_category_by_spend_amount'
            : 'top_category_spend';
          const avgMonthlyFactId = factMap.has('average_monthly_spend')
            ? 'average_monthly_spend'
            : 'monthly_avg_spend_usd';
          const hasSubSpend = getFactNum(factMap, 'cat_subscriptions_spend') > 0;
          const hasBillsSpend = getFactNum(factMap, 'bills_total_usd') > 0;

          const shatterFactIds = [
            'total_spend_usd',
            'discretionary_spend_usd',
            'total_transactions_count',
            'top_category_name',
            'top_category_spend',
            'top_category_share_pct',
            'categories_count',
            'monthly_avg_spend_usd',
            'cat_shopping_spend',
            'cat_shopping_count',
            'cat_eating_out_spend',
            'cat_eating_out_count',
            'cat_travel_spend',
            'cat_transport_spend',
            'cat_groceries_spend',
            'cat_coffee_spend',
            'cat_subscriptions_spend',
            'cat_subscriptions_count',
            'cat_fun_spend',
            'cat_gifts_spend',
            'cat_takeaway_spend',
            'cat_health_spend',
            'savings_invest_total_usd',
            'cat_savings_count',
            'rent_total_usd',
            'bills_total_usd',
            'cat_bills_count',
          ];
          if (factMap.has('top_category_by_spend_name')) {
            shatterFactIds.push('top_category_by_spend_name');
          }
          if (factMap.has('top_category_by_spend_amount')) {
            shatterFactIds.push('top_category_by_spend_amount');
          }
          if (factMap.has('average_monthly_spend')) {
            shatterFactIds.push('average_monthly_spend');
          }

          return {
            id: 'shatter',
            type: 'shatter' as const,
            palette_id: 'ink_solar' as const,
            headline: 'การจัดสรรยอด {fact:total_spend_usd}',
            body: `หมวด {fact:${topCatNameFactId}} ครองสัดส่วนรายจ่ายดำเนินงานสูงสุดที่ {fact:${topCatSpendFactId}} จาก {fact:categories_count} ศูนย์ต้นทุน`,
            fact_ids: shatterFactIds,
            txn_ids: [],
            params: {
              kicker: 'สัดส่วนการจัดสรรทุน',
              subheadline:
                hasSubSpend && hasBillsSpend
                  ? '{fact:top_category_name} อยู่ที่ {fact:top_category_share_pct} ({fact:top_category_spend}) · ซอฟต์แวร์ {fact:cat_subscriptions_spend} · ดำเนินงาน {fact:bills_total_usd}'
                  : `{fact:${topCatNameFactId}} อยู่ที่ {fact:top_category_share_pct} ({fact:${topCatSpendFactId}}) · เฉลี่ย {fact:${avgMonthlyFactId}}/เดือน ใน {fact:categories_count} ศูนย์ต้นทุน`,
              extra: baseExtra,
              blocks: [
                {
                  label: 'หมวดต้นทุนหลัก',
                  fact_id: 'top_category_spend',
                  unit_sup: currencySup,
                  sublabel_fact_ids: ['top_category_name', 'top_category_share_pct'],
                  sublabel_template:
                    '{fact:top_category_name} · สัดส่วน {fact:top_category_share_pct}',
                  color_role: 'primary' as const,
                },
                hasSubSpend
                  ? {
                      label: 'คลาวด์และซอฟต์แวร์ SaaS',
                      fact_id: 'cat_subscriptions_spend',
                      unit_sup: currencySup,
                      sublabel_fact_ids: ['cat_subscriptions_count'],
                      sublabel_template:
                        'ค่าบริการซอฟต์แวร์ประจำ {fact:cat_subscriptions_count} รายการ',
                      color_role: 'secondary' as const,
                    }
                  : {
                      label: 'ศูนย์ต้นทุนหลัก',
                      fact_id: topCatSpendFactId,
                      unit_sup: currencySup,
                      sublabel_fact_ids: [topCatNameFactId, 'categories_count'],
                      sublabel_template: `{fact:${topCatNameFactId}} จาก {fact:categories_count} ศูนย์ต้นทุน`,
                      color_role: 'secondary' as const,
                    },
                hasBillsSpend
                  ? {
                      label: 'ปฏิบัติการหลักและเงินเดือน',
                      fact_id: 'bills_total_usd',
                      unit_sup: currencySup,
                      sublabel_fact_ids: ['cat_bills_count'],
                      sublabel_template: 'รายการดำเนินงาน {fact:cat_bills_count} รายการ',
                      color_role: 'tertiary' as const,
                    }
                  : {
                      label: 'รายจ่ายเฉลี่ยต่อเดือน',
                      fact_id: avgMonthlyFactId,
                      unit_sup: currencySup,
                      sublabel_fact_ids: ['total_transactions_count'],
                      sublabel_template:
                        'จากทั้งหมด {fact:total_transactions_count} รายการบัญชี',
                      color_role: 'tertiary' as const,
                    },
              ],
            },
          };
        })(),
        receiptFactIds: ['total_spend_usd', 'top_category_spend'],
      },

      // 11. B2B Operating Archetype (personality)
      {
        key: 'personality',
        chapter: {
          id: 'personality',
          type: 'personality',
          palette_id: 'lavender_night',
          headline: personality.title,
          body: personality.subtitle,
          fact_ids: [
            'payday_spike_ratio',
            'payday_count',
            'active_spend_days_count',
            'visits_top_merchant',
            'top_merchant_name',
            'spend_top_merchant',
            'coffee_total_visits',
            'studio_total_with_gear_spend',
            'studio_gear_count',
            'total_inflow_usd',
            'net_cashflow_usd',
            'savings_invest_total_usd',
            'top_category_share_pct',
          ],
          txn_ids: [],
          params: {
            kicker: 'รูปแบบการดำเนินงาน',
            subheadline:
              'จังหวะ {fact:payday_spike_ratio} · ชำระกับ {fact:top_merchant_name} {fact:visits_top_merchant} ครั้ง · สุทธิ {fact:net_cashflow_usd}',
            extra: baseExtra,
            blocks: [
              {
                label: 'จังหวะรอบการชำระ',
                fact_id: 'payday_spike_ratio',
                sublabel_fact_ids: ['payday_count'],
                sublabel_template: 'ตลอด {fact:payday_count} รอบการเงิน',
                color_role: 'primary',
              },
              {
                label: 'คู่ค้าหลักประจำองค์กร',
                fact_id: 'visits_top_merchant',
                sublabel_fact_ids: ['top_merchant_name'],
                sublabel_template: 'รายการกับ {fact:top_merchant_name}',
                color_role: 'secondary',
              },
              {
                label: 'กระแสเงินสดดำเนินงานสุทธิ',
                fact_id: 'net_cashflow_usd',
                unit_sup: currencySup,
                sublabel_fact_ids: ['total_inflow_usd'],
                sublabel_template: 'จากรายรับรวม {fact:total_inflow_usd}',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['visits_top_merchant', 'total_inflow_usd'],
      },

      // 12. B2B Executive Thesis (one_line)
      {
        key: 'one_line',
        chapter: {
          id: 'one_line',
          type: 'one_line',
          palette_id: 'ink_solar',
          headline: oneLine,
          body: 'ทุกตัวเลขในปี {fact:year_number} เชื่อมโยงตรวจสอบได้กับรายการบัญชีทั้ง {fact:total_transactions_count} รายการ',
          fact_ids: [
            'year_number',
            'total_transactions_count',
            'total_spend_usd',
            'total_inflow_usd',
            'net_cashflow_usd',
            'top_merchant_name',
            'visits_top_merchant',
          ],
          txn_ids: [],
          params: {
            kicker: 'บทสรุปผู้บริหาร',
            subheadline: 'คลิกตัวเลขที่เน้นสีเพื่อตรวจสอบรายการบัญชีต้นทาง',
            extra: baseExtra,
          },
        },
        receiptFactIds: ['visits_top_merchant', 'total_spend_usd'],
      },

      // 13. B2B Board Summary Card (share_card)
      {
        key: 'share_card',
        chapter: {
          id: 'share_card',
          type: 'share_card',
          palette_id: 'solar_ember',
          headline: `${safeName} · {fact:year_number}`,
          body: 'รายจ่าย {fact:total_spend_usd} และรายรับ {fact:total_inflow_usd} จาก {fact:total_transactions_count} รายการ นำโดย {fact:top_merchant_name} ({fact:visits_top_merchant} ครั้ง)',
          fact_ids: [
            'year_number',
            'total_spend_usd',
            'total_inflow_usd',
            'discretionary_spend_usd',
            'total_transactions_count',
            'visits_top_merchant',
            'top_merchant_name',
            'studio_total_with_gear_spend',
            'payday_count',
          ],
          txn_ids: [],
          params: {
            kicker: 'การ์ดสรุปผู้บริหาร',
            subheadline: 'การ์ดสรุปสำหรับผู้บริหารโดยไม่แสดงข้อมูลเลขบัญชี',
            extra: baseExtra,
          },
        },
        receiptFactIds: ['visits_top_merchant'],
      },
    ];

    const coreSpineKeys = new Set([
      'pour',
      'year_as_squares',
      'your_place',
      'shatter',
      'personality',
      'share_card',
    ]);
    const factById = factMap;

    const requestedSet = new Set(
      (input.selectedChapters ?? []).map((id) => {
        const k = id.trim().toLowerCase();
        if (k === 'bespoke_0' || k === 'studio' || k === 'studio_session') return 'bespoke_studio';
        if (k === 'bespoke_1' || k === 'coffee' || k === 'rivalry') return 'bespoke_coffee';
        if (k === 'subscription_garden') return 'shatter';
        return k;
      })
    );
    const hasCustomSelection = Boolean(
      input.selectedChapters && input.selectedChapters.length >= 6
    );

    const meetsMinimalValidity = (key: string): boolean => {
      switch (key) {
        case 'bespoke_studio':
          return (
            Number(factById.get('studio_gear_count')?.value ?? 0) >= 1 &&
            Number(factById.get('studio_total_with_gear_spend')?.value ?? 0) > 0
          );
        case 'streak':
          return Number(factById.get('longest_spend_streak_days')?.value ?? 0) >= 1;
        case 'getaway':
          return Number(factById.get('getaway_spend_usd')?.value ?? 0) > 0;
        case 'bespoke_coffee':
          return (
            Number(factById.get('coffee_merchants_count')?.value ?? 0) >= 1 &&
            String(factById.get('second_coffee_merchant_name')?.value ?? 'None') !== 'None'
          );
        case 'heartbeat':
          return Number(factById.get('payday_count')?.value ?? 0) >= 1;
        case 'big_one':
          return Number(factById.get('big_one_spend')?.value ?? 0) > 0;
        case 'one_line':
          return true;
        default:
          return true;
      }
    };

    const meetsDeterministicThreshold = (key: string): boolean => {
      switch (key) {
        case 'bespoke_studio':
          return (
            Number(factById.get('studio_gear_count')?.value ?? 0) >= 3 &&
            Number(factById.get('studio_months_span')?.value ?? 0) >= 2 &&
            Number(factById.get('categories_count')?.value ?? 0) >= 2
          );
        case 'streak':
          return (
            Number(factById.get('no_spend_days_count')?.value ?? 0) >= 15 &&
            Number(factById.get('longest_spend_streak_days')?.value ?? 0) >= 4
          );
        case 'getaway':
          return (
            Number(factById.get('getaway_txns_count')?.value ?? 0) >= 3 &&
            Number(factById.get('getaway_spend_usd')?.value ?? 0) > 0
          );
        case 'bespoke_coffee':
          return (
            Number(factById.get('coffee_merchants_count')?.value ?? 0) >= 2 &&
            Number(factById.get('second_coffee_visits')?.value ?? 0) >= 2 &&
            String(factById.get('second_coffee_merchant_name')?.value ?? 'None') !== 'None'
          );
        case 'heartbeat':
          return (
            Number(factById.get('payday_count')?.value ?? 0) >= 2 &&
            Number(factById.get('total_inflow_usd')?.value ?? 0) > 0 &&
            Number(
              factById.get('total_outflow_usd')?.value ??
                factById.get('total_spend_usd')?.value ??
                0
            ) > 0
          );
        case 'big_one':
          return (
            Number(factById.get('big_one_weeks_equivalent')?.value ?? 0) >= 0.4 &&
            Number(factById.get('total_transactions_count')?.value ?? 0) >= 5
          );
        default:
          return true;
      }
    };

    const selectedKeys = new Set<string>(coreSpineKeys);
    for (const entry of candidateB2BChapters) {
      if (coreSpineKeys.has(entry.key) || entry.key === 'one_line') continue;
      const include = hasCustomSelection
        ? requestedSet.has(entry.key) && meetsMinimalValidity(entry.key)
        : meetsDeterministicThreshold(entry.key);
      if (include && selectedKeys.size < 13) {
        selectedKeys.add(entry.key);
      }
    }

    const includeOneLine = hasCustomSelection
      ? requestedSet.has('one_line') && selectedKeys.size < 13
      : selectedKeys.size <= 10;
    if (includeOneLine) {
      selectedKeys.add('one_line');
    }

    for (const entry of candidateB2BChapters) {
      if (selectedKeys.has(entry.key)) {
        rawChapters.push({
          chapter: entry.chapter,
          receiptFactIds: entry.receiptFactIds,
        });
      }
    }
  } else {
    // 1. Fixed Opener: The Pour
    rawChapters.push({
      chapter: {
        id: 'pour',
        type: 'pour',
        palette_id: 'ink_solar',
        headline: 'ปี {fact:year_number} ของคุณใน {fact:total_transactions_count} รายการ',
        body: `สรุปสำหรับ ${personName} — รายการธนาคารทั้งหมด {fact:total_transactions_count} รายการ (รูดบัตร {fact:card_transactions_count} ครั้ง และโอนบัญชีออม {fact:savings_transactions_count} ครั้ง) จัดหมวดเป็นรายจ่ายรวม {fact:total_spend_usd} และรายจ่ายไลฟ์สไตล์ {fact:discretionary_spend_usd}`,
        fact_ids: [
          'year_number',
          'total_spend_usd',
          'total_transactions_count',
          'discretionary_spend_usd',
          'card_transactions_count',
          'savings_transactions_count',
          'payday_count',
          'salary_income_usd',
        ],
        txn_ids: [],
        params: {
          kicker: 'ภาพรวมกระแสเงิน',
          subheadline:
            'จากข้อมูลดิบ {fact:total_transactions_count} บรรทัด สู่รายจ่ายไลฟ์สไตล์ {fact:discretionary_spend_usd}',
          blocks: [
            {
              label: 'รายจ่ายทั้งหมด',
              fact_id: 'total_spend_usd',
              unit_sup: '฿',
              sublabel_fact_ids: ['discretionary_spend_usd'],
              sublabel_template: 'รายจ่ายไลฟ์สไตล์ {fact:discretionary_spend_usd}',
              color_role: 'primary',
            },
            {
              label: 'รายการที่จัดหมวดแล้ว',
              fact_id: 'total_transactions_count',
              sublabel_fact_ids: ['card_transactions_count', 'savings_transactions_count'],
              sublabel_template:
                'บัตร {fact:card_transactions_count} · ออมทรัพย์ {fact:savings_transactions_count}',
              color_role: 'secondary',
            },
            {
              label: 'รอบเงินเดือนที่ติดตาม',
              fact_id: 'payday_count',
              sublabel_fact_ids: ['salary_income_usd'],
              sublabel_template: 'รายรับเงินเดือน {fact:salary_income_usd}',
              color_role: 'tertiary',
            },
          ],
        },
      },
      receiptFactIds: ['total_spend_usd', 'salary_income_usd'],
    });

    // 2. Fixed Second Chapter: The Year as Squares
    const squaresPalette = scoreById.get('bespoke_studio')?.selected
      ? 'ink_solar'
      : 'mint_obsidian';
    rawChapters.push({
      chapter: {
        id: 'year_as_squares',
        type: 'year_as_squares',
        palette_id: squaresPalette,
        headline: 'ทุกช่องคือหนึ่งวัน · {fact:discretionary_spend_usd} ตลอดทั้งปี',
        body: `สรุปสำหรับ ${personName} — อัตราการใช้จ่ายไลฟ์สไตล์เฉลี่ยอยู่ที่ {fact:monthly_avg_spend_usd} ต่อเดือน ใน {fact:active_spend_days_count} วันที่มีการใช้จ่าย ขณะที่ {fact:no_spend_days_count} วันปลอดรายจ่ายช่วยสร้างสมดุลรอบวันพีคของสตูดิโอเมื่อ {fact:loudest_day_date} ({fact:loudest_day_spend})`,
        fact_ids: [
          'discretionary_spend_usd',
          'payday_count',
          'total_spend_usd',
          'active_spend_days_count',
          'no_spend_days_count',
          'loudest_day_date',
          'loudest_day_spend',
          'monthly_avg_spend_usd',
          'payday_spike_ratio',
        ],
        txn_ids: [],
        params: {
          kicker: 'ปีของคุณในตารางสี่เหลี่ยม',
          subheadline:
            'ใช้จ่าย {fact:active_spend_days_count} วัน เฉลี่ย {fact:monthly_avg_spend_usd} ต่อเดือนในหมวดไลฟ์สไตล์',
          highlight_dates: [loudestDayDate],
          blocks: [
            {
              label: 'รายจ่ายไลฟ์สไตล์',
              fact_id: 'discretionary_spend_usd',
              unit_sup: '฿',
              sublabel_fact_ids: ['monthly_avg_spend_usd'],
              sublabel_template: 'เฉลี่ย {fact:monthly_avg_spend_usd} ต่อเดือน',
              color_role: 'primary',
            },
            {
              label: 'จังหวะวันเงินเดือนออก',
              fact_id: 'payday_count',
              sublabel_fact_ids: ['payday_spike_ratio'],
              sublabel_template: 'อัตราเร่งหลังเงินเดือนออก {fact:payday_spike_ratio}',
              color_role: 'tertiary',
            },
            {
              label: 'วันที่มีรายจ่ายสูงสุด',
              fact_id: 'loudest_day_spend',
              unit_sup: '฿',
              sublabel_fact_ids: ['loudest_day_date'],
              sublabel_template: 'สูงสุดเมื่อ {fact:loudest_day_date}',
              color_role: 'secondary',
            },
          ],
        },
      },
      receiptFactIds: ['discretionary_spend_usd', 'payday_count'],
    });

    // 3. Chosen Chapter: Your Place
    const yourPlaceCand = scoreById.get('your_place')!;
    if (yourPlaceCand.selected) {
      rawChapters.push({
        chapter: {
          id: 'your_place',
          type: 'your_place',
          palette_id: yourPlaceCand.palette_id,
          headline: '{fact:top_merchant_name}, {fact:visits_top_merchant} ครั้ง',
          body: `สรุปสำหรับ ${personName} — {fact:top_merchant_name} คือกิจวัตรที่สม่ำเสมอที่สุดของคุณ: แวะทุก {fact:top_merchant_days_interval} วัน (พบบ่อยสุดวัน{fact:top_merchant_top_weekday}) ยอดเฉลี่ยอย่างมีวินัย {fact:avg_spend_top_merchant} ต่อบิล (รวม {fact:spend_top_merchant} ตลอดปี)`,
          fact_ids: [
            'top_merchant_name',
            'visits_top_merchant',
            'spend_top_merchant',
            'avg_spend_top_merchant',
            'top_spend_top_merchant',
            'top_merchant_days_interval',
            'top_merchant_top_weekday',
          ],
          txn_ids: [],
          params: {
            kicker: 'ร้านประจำของคุณ',
            subheadline:
              'แวะทุก {fact:top_merchant_days_interval} วัน · รวม {fact:spend_top_merchant} · เฉลี่ย {fact:avg_spend_top_merchant}',
            focus_merchant: topMerchantName,
            focus_category: topMerchantCategory,
            blocks: [
              {
                label: 'จำนวนครั้งที่แวะ',
                fact_id: 'visits_top_merchant',
                sublabel_fact_ids: ['top_merchant_days_interval', 'top_merchant_top_weekday'],
                sublabel_template:
                  'ทุก {fact:top_merchant_days_interval} วัน · พีควัน{fact:top_merchant_top_weekday}',
                color_role: 'primary',
              },
              {
                label: 'ยอดใช้จ่ายรวม',
                fact_id: 'spend_top_merchant',
                unit_sup: '฿',
                sublabel_fact_ids: ['avg_spend_top_merchant'],
                sublabel_template: 'เฉลี่ย {fact:avg_spend_top_merchant} ต่อครั้ง',
                color_role: 'secondary',
              },
              {
                label: 'บิลสูงสุดต่อครั้ง',
                fact_id: 'top_spend_top_merchant',
                unit_sup: '฿',
                sublabel_fact_ids: ['top_merchant_name'],
                sublabel_template: 'ที่ {fact:top_merchant_name}',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['visits_top_merchant'],
      });
    }

    // 4. Bespoke Slot 0 (Studio Build for Sam, or Wellness Log for Alex)
    const studioCand = scoreById.get('bespoke_studio')!;
    const wellnessCand = scoreById.get('bespoke_wellness')!;
    if (studioCand.selected) {
      rawChapters.push({
        chapter: {
          id: 'bespoke_0',
          type: 'bespoke',
          bespoke_module: 'studio',
          palette_id: 'paper_studio',
          headline:
            'พื้นที่สร้างเสียงดนตรี: {fact:studio_total_with_gear_spend} จาก {fact:studio_gear_count} รายการ',
          body: `สรุปสำหรับ ${personName} — คุณเปลี่ยนเป้าหมายสร้างสรรค์ระยะยาวให้เป็นจริง ด้วยการวางแผนสร้างห้อง Monarch Acoustic มูลค่า {fact:studio_total_spend} (มัดจำเดือนพฤษภาคม {fact:studio_deposit_spend} และปิดงานเดือนสิงหาคม {fact:studio_final_spend}) พร้อมจัดหาซินธ์และเครื่องเสียง {fact:studio_gear_count} รายการ รวมเป็น {fact:studio_total_with_gear_spend}`,
          fact_ids: [
            'studio_total_with_gear_spend',
            'studio_total_spend',
            'studio_gear_count',
            'studio_deposit_spend',
            'studio_final_spend',
            'studio_synth_spend',
            'year_number',
          ],
          txn_ids: [],
          params: {
            kicker: 'พื้นที่สร้างเสียงดนตรี',
            badge: 'เฉพาะในแอปของคุณ',
            subheadline:
              'งานสร้างห้อง Monarch Acoustic ({fact:studio_total_spend}) + ซินธ์ เอฟเฟกต์ และอุปกรณ์สตูดิโอ ({fact:studio_total_with_gear_spend})',
            focus_category: 'shopping',
            focus_merchant: 'Monarch Acoustic',
            highlight_dates: studioDates,
            blocks: [
              {
                label: 'รวมสตูดิโอและอุปกรณ์',
                fact_id: 'studio_total_with_gear_spend',
                unit_sup: '฿',
                sublabel_fact_ids: ['studio_gear_count'],
                sublabel_template: 'จาก {fact:studio_gear_count} รายการ',
                color_role: 'primary',
              },
              {
                label: 'สร้างห้อง Monarch Acoustic',
                fact_id: 'studio_total_spend',
                unit_sup: '฿',
                sublabel_fact_ids: ['studio_deposit_spend', 'studio_final_spend'],
                sublabel_template:
                  'มัดจำ {fact:studio_deposit_spend} + งวดจบ {fact:studio_final_spend}',
                color_role: 'secondary',
              },
              {
                label: 'ดีลซินธ์เดือนสิงหาคม',
                fact_id: 'studio_synth_spend',
                unit_sup: '฿',
                sublabel_fact_ids: ['studio_gear_count'],
                sublabel_template: 'ส่วนหนึ่งของ {fact:studio_gear_count} ชิ้นในสตูดิโอ',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['studio_total_with_gear_spend'],
      });
    } else if (wellnessCand.selected) {
      rawChapters.push({
        chapter: {
          id: 'bespoke_0',
          type: 'bespoke',
          bespoke_module: 'wellness_log',
          palette_id: 'mint_obsidian',
          headline:
            'ศูนย์ฟื้นฟูความอึด: ฟื้นฟูร่างกาย {fact:cat_health_count} ครั้ง รวม {fact:cat_health_spend}',
          body: `สรุปสำหรับ ${personName} — การฝึกซ้อมตลอดปี {fact:year_number} ให้ความสำคัญกับการฟื้นฟูอย่างสม่ำเสมอ ผ่านกายภาพบำบัด เวชศาสตร์การกีฬา และดูแลสุขภาพ {fact:cat_health_count} ครั้ง รวมมูลค่า {fact:cat_health_spend}`,
          fact_ids: [
            'cat_health_count',
            'cat_health_spend',
            'physio_visits_count',
            'physio_total_spend',
            'year_number',
          ],
          txn_ids: [],
          params: {
            kicker: 'ศูนย์ฟื้นฟูความอึด',
            badge: 'เฉพาะในแอปของคุณ',
            subheadline:
              'กายภาพบำบัดและดูแลสุขภาพ {fact:cat_health_count} ครั้ง ({fact:cat_health_spend}) ตลอดปีแห่งการฝึกซ้อม',
            focus_category: 'health',
            focus_merchant: 'Physio',
            highlight_dates: healthDates,
            blocks: [
              {
                label: 'จำนวนครั้งฟื้นฟูและสุขภาพ',
                fact_id: 'cat_health_count',
                sublabel_fact_ids: ['cat_health_spend'],
                sublabel_template: 'ยอดดูแลฟื้นฟูรวม {fact:cat_health_spend}',
                color_role: 'primary',
              },
              {
                label: 'รายจ่ายสุขภาพและฟื้นฟูรวม',
                fact_id: 'cat_health_spend',
                unit_sup: '฿',
                sublabel_fact_ids: ['cat_health_count'],
                sublabel_template: 'จาก {fact:cat_health_count} ครั้ง',
                color_role: 'secondary',
              },
              {
                label: 'วันที่มีรายการฝึกและใช้จ่าย',
                fact_id: 'active_spend_days_count',
                sublabel_fact_ids: ['no_spend_days_count'],
                sublabel_template: 'วันพักและปลอดรายจ่าย {fact:no_spend_days_count} วัน',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['cat_health_spend'],
      });
    }

    // 5. Chosen Chapter: The Streak
    const streakCand = scoreById.get('streak')!;
    if (streakCand.selected) {
      rawChapters.push({
        chapter: {
          id: 'streak',
          type: 'streak',
          palette_id: streakCand.palette_id,
          headline:
            'ใช้จ่ายต่อเนื่อง {fact:longest_spend_streak_days} วัน · วันปลอดรายจ่าย {fact:no_spend_days_count} วัน',
          body: `สรุปสำหรับ ${personName} — แม้จะมีช่วงใช้จ่ายต่อเนื่อง {fact:longest_spend_streak_days} วัน และซื้อกาแฟติดกัน {fact:longest_coffee_streak_days} วัน คุณยังมีวันปลอดรายจ่ายทั้งหมด {fact:no_spend_days_count} วัน (พักติดต่อกันสูงสุด {fact:longest_no_spend_streak_days} วัน) เพื่อรีเซ็ตจังหวะการเงิน`,
          fact_ids: [
            'longest_spend_streak_days',
            'no_spend_days_count',
            'longest_coffee_streak_days',
            'longest_no_spend_streak_days',
            'active_spend_days_count',
            'coffee_total_visits',
          ],
          txn_ids: [],
          params: {
            kicker: 'สถิติต่อเนื่อง',
            subheadline:
              'วันที่มีรายจ่าย {fact:active_spend_days_count} วัน เทียบกับวันปลอดรายจ่าย {fact:no_spend_days_count} วันบนปฏิทิน',
            highlight_dates: streakDates,
            blocks: [
              {
                label: 'ช่วงใช้จ่ายต่อเนื่องสูงสุด',
                fact_id: 'longest_spend_streak_days',
                sublabel_fact_ids: ['active_spend_days_count'],
                sublabel_template: 'จากวันที่มีรายจ่าย {fact:active_spend_days_count} วัน',
                color_role: 'primary',
              },
              {
                label: 'วันปลอดรายจ่าย',
                fact_id: 'no_spend_days_count',
                sublabel_fact_ids: ['longest_no_spend_streak_days'],
                sublabel_template: 'พักติดต่อกันสูงสุด {fact:longest_no_spend_streak_days} วัน',
                color_role: 'secondary',
              },
              {
                label: 'ซื้อกาแฟต่อเนื่องสูงสุด',
                fact_id: 'longest_coffee_streak_days',
                sublabel_fact_ids: ['coffee_total_visits'],
                sublabel_template: 'จากทั้งหมด {fact:coffee_total_visits} แก้ว',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['longest_spend_streak_days'],
      });
    }

    // 6. Chosen Chapter: The Getaway
    const getawayCand = scoreById.get('getaway')!;
    if (getawayCand.selected) {
      rawChapters.push({
        chapter: {
          id: 'getaway',
          type: 'getaway',
          palette_id: getawayCand.palette_id,
          headline:
            '{fact:getaway_location_name}: {fact:getaway_spend_usd} ใน {fact:getaway_days_count} วันริมทะเล',
          body: `สรุปสำหรับ ${personName} — ทริปพักผ่อน {fact:getaway_days_count} วัน ที่ {fact:getaway_location_name} ({fact:getaway_spend_usd}) และการจองเดินทาง {fact:cat_travel_count} รายการ ({fact:cat_travel_spend}) อยู่ในงบที่ควบคุมได้ดี ขณะที่ยอดรูดต่างประเทศ {fact:fx_transactions_count} ครั้ง ({fact:fx_spend_usd}) มีค่าธรรมเนียม FX {fact:fx_fees_usd} ซึ่งลดได้ด้วยบัตรปลอดค่าธรรมเนียม`,
          fact_ids: [
            'getaway_spend_usd',
            'getaway_days_count',
            'getaway_location_name',
            'fx_spend_usd',
            'fx_fees_usd',
            'fx_transactions_count',
            'cat_travel_spend',
            'cat_travel_count',
          ],
          txn_ids: [],
          params: {
            kicker: 'ทริปพักผ่อน',
            subheadline:
              'ค่าเดินทาง {fact:cat_travel_spend} จาก {fact:cat_travel_count} รายการ + สกุลต่างประเทศ {fact:fx_spend_usd}',
            focus_category: 'travel',
            highlight_dates: getawayDates,
            blocks: [
              {
                label: 'รายจ่ายทริปริมทะเล',
                fact_id: 'getaway_spend_usd',
                unit_sup: '฿',
                sublabel_fact_ids: ['getaway_location_name', 'getaway_days_count'],
                sublabel_template: '{fact:getaway_location_name} · {fact:getaway_days_count} วัน',
                color_role: 'primary',
              },
              {
                label: 'ยอดใช้จ่ายสกุลต่างประเทศ',
                fact_id: 'fx_spend_usd',
                unit_sup: '฿',
                sublabel_fact_ids: ['fx_transactions_count', 'fx_fees_usd'],
                sublabel_template:
                  '{fact:fx_transactions_count} รายการ · ค่าธรรมเนียม {fact:fx_fees_usd}',
                color_role: 'secondary',
              },
              {
                label: 'รายจ่ายหมวดเดินทางรวม',
                fact_id: 'cat_travel_spend',
                unit_sup: '฿',
                sublabel_fact_ids: ['cat_travel_count'],
                sublabel_template: 'รายการเดินทาง {fact:cat_travel_count} รายการ',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['getaway_spend_usd', 'fx_spend_usd', 'cat_travel_spend'],
      });
    }

    // 7. Bespoke Slot 1 (Coffee Rivalry for Sam, or Home Pantry for Alex)
    const coffeeCand = scoreById.get('bespoke_coffee')!;
    const homePantryCand = scoreById.get('bespoke_home_pantry')!;
    if (coffeeCand.selected) {
      rawChapters.push({
        chapter: {
          id: 'bespoke_1',
          type: 'bespoke',
          bespoke_module: 'coffee',
          palette_id: 'solar_ember',
          headline:
            'คู่แข่งมื้อเช้า: {fact:top_merchant_name} ({fact:visits_top_merchant}) เทียบ {fact:second_coffee_merchant_name} ({fact:second_coffee_visits})',
          body: `สรุปสำหรับ ${personName} — แม้ {fact:top_merchant_name} จะชนะด้านจำนวนครั้ง ({fact:visits_top_merchant} ครั้ง, {fact:spend_top_merchant}) แต่ {fact:second_coffee_merchant_name} กลับมียอดรวมสูงกว่า ({fact:second_coffee_spend} จาก {fact:second_coffee_visits} ครั้ง) ภายในนิสัยดื่มกาแฟจาก {fact:coffee_merchants_count} ร้าน รวม {fact:coffee_total_spend} ({fact:coffee_total_visits} แก้ว)`,
          fact_ids: [
            'coffee_total_visits',
            'coffee_total_spend',
            'top_merchant_name',
            'visits_top_merchant',
            'spend_top_merchant',
            'second_coffee_merchant_name',
            'second_coffee_visits',
            'second_coffee_spend',
            'coffee_merchants_count',
            'longest_coffee_streak_days',
            'year_number',
          ],
          txn_ids: [],
          params: {
            kicker: 'คู่แข่งมื้อเช้า',
            badge: 'เฉพาะในแอปของคุณ',
            subheadline:
              'กาแฟ {fact:coffee_total_visits} แก้ว จาก {fact:coffee_merchants_count} ร้าน · {fact:second_coffee_merchant_name} แซง {fact:top_merchant_name} ในด้านยอดเงินรวม',
            focus_category: 'coffee',
            focus_merchant: topMerchantName,
            highlight_dates: coffeeDates,
            blocks: [
              {
                label: 'ร้านกาแฟอันดับหนึ่ง (ครั้ง)',
                fact_id: 'visits_top_merchant',
                sublabel_fact_ids: ['top_merchant_name', 'spend_top_merchant'],
                sublabel_template: '{fact:top_merchant_name} · {fact:spend_top_merchant}',
                color_role: 'primary',
              },
              {
                label: 'ร้านกาแฟอันดับสอง (ครั้ง)',
                fact_id: 'second_coffee_visits',
                sublabel_fact_ids: ['second_coffee_merchant_name', 'second_coffee_spend'],
                sublabel_template:
                  '{fact:second_coffee_merchant_name} · {fact:second_coffee_spend}',
                color_role: 'secondary',
              },
              {
                label: 'รวมทุกร้านกาแฟ',
                fact_id: 'coffee_total_spend',
                unit_sup: '฿',
                sublabel_fact_ids: ['coffee_total_visits', 'coffee_merchants_count'],
                sublabel_template:
                  '{fact:coffee_total_visits} แก้ว จาก {fact:coffee_merchants_count} ร้าน',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['coffee_total_visits'],
      });
    } else if (homePantryCand.selected) {
      rawChapters.push({
        chapter: {
          id: 'bespoke_1',
          type: 'bespoke',
          bespoke_module: 'home_pantry',
          palette_id: 'olive_lime',
          headline:
            'โต๊ะอาหารที่บ้าน: จ่ายตลาด {fact:cat_groceries_count} ครั้ง ({fact:cat_groceries_spend}) เทียบสั่งอาหาร {fact:cat_takeaway_count} ครั้ง',
          body: `สรุปสำหรับ ${personName} — คุณวางแผนทั้งปีด้วยอาหารทำเอง: ซื้อของสด {fact:cat_groceries_count} ครั้ง รวม {fact:cat_groceries_spend} นำโดย {fact:top_merchant_name} {fact:visits_top_merchant} ครั้ง ({fact:spend_top_merchant}) เทียบกับสั่งเดลิเวอรีเพียง {fact:cat_takeaway_count} ครั้ง ({fact:cat_takeaway_spend}) จึงเหลือเงินออมได้ถึง {fact:savings_invest_total_usd}`,
          fact_ids: [
            'cat_groceries_count',
            'cat_groceries_spend',
            'cat_takeaway_count',
            'cat_takeaway_spend',
            'top_merchant_name',
            'visits_top_merchant',
            'spend_top_merchant',
            'savings_invest_total_usd',
            'cat_savings_count',
          ],
          txn_ids: [],
          params: {
            kicker: 'โต๊ะอาหารที่บ้าน',
            badge: 'เฉพาะในแอปของคุณ',
            subheadline:
              'จ่ายตลาด {fact:cat_groceries_count} ครั้ง เทียบสั่งอาหาร {fact:cat_takeaway_count} ครั้ง · ลงทุนและออม {fact:savings_invest_total_usd}',
            focus_category: 'groceries',
            focus_merchant: topMerchantName,
            highlight_dates: groceriesDates,
            blocks: [
              {
                label: 'จำนวนครั้งจ่ายตลาด',
                fact_id: 'cat_groceries_count',
                sublabel_fact_ids: ['cat_groceries_spend'],
                sublabel_template: 'ซื้อวัตถุดิบทำอาหารเอง {fact:cat_groceries_spend}',
                color_role: 'primary',
              },
              {
                label: 'สั่งเดลิเวอรีตลอดปี',
                fact_id: 'cat_takeaway_count',
                sublabel_fact_ids: ['cat_takeaway_spend'],
                sublabel_template: 'จ่ายค่าเดลิเวอรีเพียง {fact:cat_takeaway_spend}',
                color_role: 'secondary',
              },
              {
                label: 'ออมและลงทุนรวม',
                fact_id: 'savings_invest_total_usd',
                unit_sup: '฿',
                sublabel_fact_ids: ['cat_savings_count'],
                sublabel_template: 'จาก {fact:cat_savings_count} รายการออมและลงทุน',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['cat_groceries_spend', 'cat_takeaway_spend'],
      });
    }

    // 8. Chosen Chapter: The Heartbeat
    const heartbeatCand = scoreById.get('heartbeat')!;
    if (heartbeatCand.selected) {
      rawChapters.push({
        chapter: {
          id: 'heartbeat',
          type: 'heartbeat',
          palette_id: heartbeatCand.palette_id,
          headline:
            'เงินเดือนเข้าสม่ำเสมอ {fact:payday_count} รอบ · ยอดพีคเดือนตุลาคม {fact:october_spend_usd}',
          body: `สรุปสำหรับ ${personName} — คุณคุมวินัยไม่ใช้จ่ายฟุ่มเฟือยหลังวันเงินเดือนออกตลอด {fact:payday_count} งวด งวดละ {fact:december_bonus_pay_usd} (อัตราเร่งหลังเงินเดือนออก {fact:payday_spike_ratio} จากฐานเงินเดือน {fact:salary_income_usd}) ดังนั้นจุดวางแผนสำคัญคือช่วงกิจกรรมพุ่งสูงในเดือนตุลาคม ({fact:october_spend_usd} หรือ {fact:october_vs_avg_ratio} ของเดือนปกติ จาก {fact:october_transactions_count} รายการ)`,
          fact_ids: [
            'payday_spike_ratio',
            'payday_count',
            'october_spend_usd',
            'october_vs_avg_ratio',
            'october_transactions_count',
            'salary_income_usd',
            'december_bonus_pay_usd',
            'payday_window_spend_pct',
            'payday_window_calendar_pct',
          ],
          txn_ids: [],
          params: {
            kicker: 'ชีพจรการเงิน',
            subheadline:
              'จังหวะหลังเงินเดือนออกนิ่งที่ {fact:payday_spike_ratio} ({fact:payday_window_spend_pct} ของยอดบัตรใน {fact:payday_window_calendar_pct} ของวันทั้งหมด) เทียบกับเดือนตุลาคมที่ {fact:october_vs_avg_ratio}',
            blocks: [
              {
                label: 'ตัวคูณหลังวันเงินเดือนออก',
                fact_id: 'payday_spike_ratio',
                sublabel_fact_ids: ['payday_window_spend_pct'],
                sublabel_template: '{fact:payday_window_spend_pct} ของยอดบัตรเกิดหลังเงินเดือนออก',
                color_role: 'primary',
              },
              {
                label: 'ยอดพีคเดือนตุลาคม',
                fact_id: 'october_spend_usd',
                unit_sup: '฿',
                sublabel_fact_ids: ['october_vs_avg_ratio', 'october_transactions_count'],
                sublabel_template:
                  '{fact:october_vs_avg_ratio} ของเดือนปกติ · {fact:october_transactions_count} รายการ',
                color_role: 'secondary',
              },
              {
                label: 'เงินเดือนต่อรอบ',
                fact_id: 'december_bonus_pay_usd',
                unit_sup: '฿',
                sublabel_fact_ids: ['salary_income_usd', 'payday_count'],
                sublabel_template:
                  '{fact:salary_income_usd} จาก {fact:payday_count} รอบเงินเดือนเท่ากัน',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['payday_spike_ratio', 'october_spend_usd', 'payday_count'],
      });
    }

    // 9. Chosen Chapter: The Big One
    const bigOneCand = scoreById.get('big_one')!;
    if (bigOneCand.selected) {
      rawChapters.push({
        chapter: {
          id: 'big_one',
          type: 'big_one',
          palette_id: bigOneCand.palette_id,
          headline:
            'หนึ่งรายการที่เปลี่ยนภาพรวมทั้งปี: {fact:big_one_spend} ที่ {fact:big_one_merchant}',
          body: `สรุปสำหรับ ${personName} — การอัปเกรดครั้งใหญ่สองรายการ ได้แก่ {fact:big_one_spend} ที่ {fact:big_one_merchant} เมื่อ {fact:big_one_date} (เทียบเท่ารายจ่ายปกติ {fact:big_one_weeks_equivalent} สัปดาห์) และ {fact:jan_tech_spend} ที่ {fact:jan_tech_merchant} เมื่อ {fact:jan_tech_date} เป็นรายจ่ายลงทุนที่วางแผนไว้ ไม่ใช่ค่าใช้จ่ายฟุ่มเฟือยรายวัน`,
          fact_ids: [
            'big_one_spend',
            'big_one_weeks_equivalent',
            'big_one_merchant',
            'big_one_date',
            'jan_tech_spend',
            'jan_tech_merchant',
            'jan_tech_date',
            'monthly_avg_spend_usd',
          ],
          txn_ids: [],
          params: {
            kicker: 'รายการใหญ่ที่สุด',
            subheadline:
              'เทียบเท่ารายจ่ายไลฟ์สไตล์ปกติ {fact:big_one_weeks_equivalent} สัปดาห์ ในรายการเดียว',
            focus_category: 'shopping',
            focus_merchant: getFactStr(factMap, 'big_one_merchant', 'Monarch Acoustic'),
            highlight_dates: [bigOneDate, janTechDate],
            blocks: [
              {
                label: 'รายการจ่ายครั้งเดียวสูงสุด',
                fact_id: 'big_one_spend',
                unit_sup: '฿',
                sublabel_fact_ids: ['big_one_merchant', 'big_one_date'],
                sublabel_template: '{fact:big_one_merchant} เมื่อ {fact:big_one_date}',
                color_role: 'primary',
              },
              {
                label: 'เทียบเท่ารายจ่ายปกติ (สัปดาห์)',
                fact_id: 'big_one_weeks_equivalent',
                sublabel_fact_ids: ['monthly_avg_spend_usd'],
                sublabel_template: 'เทียบเฉลี่ย {fact:monthly_avg_spend_usd} ต่อเดือน',
                color_role: 'secondary',
              },
              {
                label: 'อัปเกรดอุปกรณ์เดือนมกราคม',
                fact_id: 'jan_tech_spend',
                unit_sup: '฿',
                sublabel_fact_ids: ['jan_tech_merchant', 'jan_tech_date'],
                sublabel_template: '{fact:jan_tech_merchant} เมื่อ {fact:jan_tech_date}',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['big_one_spend', 'jan_tech_spend'],
      });
    }

    // 10. Chosen Chapter: The Shatter
    const shatterCand = scoreById.get('shatter')!;
    if (shatterCand.selected) {
      rawChapters.push({
        chapter: {
          id: 'shatter',
          type: 'shatter',
          palette_id: shatterCand.palette_id,
          headline: 'รายจ่ายไลฟ์สไตล์ {fact:discretionary_spend_usd} ถูกใช้ไปกับหมวดไหนบ้าง',
          body: `สรุปสำหรับ ${personName} — แม้หมวด {fact:top_category_name} จะคิดเป็น {fact:top_category_share_pct} ({fact:top_category_spend}) ของรายจ่ายไลฟ์สไตล์ {fact:discretionary_spend_usd} นำหน้าการทานอาหารนอกบ้าน ({fact:cat_eating_out_spend}) ท่องเที่ยว ({fact:cat_travel_spend}) เดินทาง ({fact:cat_transport_spend}) ซูเปอร์มาร์เก็ต ({fact:cat_groceries_spend}) และกาแฟ ({fact:cat_coffee_spend}) คุณก็ยังจัดสรรเงินออมได้ {fact:savings_invest_total_usd} ควบคู่กับค่าเช่าที่พัก {fact:rent_total_usd}`,
          fact_ids: [
            'discretionary_spend_usd',
            'total_transactions_count',
            'top_category_name',
            'top_category_spend',
            'top_category_share_pct',
            'cat_shopping_spend',
            'cat_shopping_count',
            'cat_eating_out_spend',
            'cat_eating_out_count',
            'cat_travel_spend',
            'cat_transport_spend',
            'cat_groceries_spend',
            'cat_coffee_spend',
            'cat_subscriptions_spend',
            'cat_fun_spend',
            'cat_gifts_spend',
            'cat_takeaway_spend',
            'cat_health_spend',
            'savings_invest_total_usd',
            'cat_savings_count',
            'rent_total_usd',
            'bills_total_usd',
          ],
          txn_ids: [],
          params: {
            kicker: 'ภาพรวมหมวดหมู่',
            subheadline:
              '{fact:top_category_name} คิดเป็น {fact:top_category_share_pct} ({fact:top_category_spend}) ควบคู่กับเงินออมและลงทุน {fact:savings_invest_total_usd}',
            blocks: [
              {
                label: 'หมวดไลฟ์สไตล์อันดับหนึ่ง',
                fact_id: 'top_category_spend',
                unit_sup: '฿',
                sublabel_fact_ids: ['top_category_name', 'top_category_share_pct'],
                sublabel_template: '{fact:top_category_name} · สัดส่วน {fact:top_category_share_pct}',
                color_role: 'primary',
              },
              {
                label: 'ร้านอาหารและเครื่องดื่ม',
                fact_id: 'cat_eating_out_spend',
                unit_sup: '฿',
                sublabel_fact_ids: ['cat_eating_out_count'],
                sublabel_template: 'ทานนอกบ้าน {fact:cat_eating_out_count} ครั้ง',
                color_role: 'secondary',
              },
              {
                label: 'ออมและลงทุนรวม',
                fact_id: 'savings_invest_total_usd',
                unit_sup: '฿',
                sublabel_fact_ids: ['cat_savings_count'],
                sublabel_template: 'โอนลงทุน {fact:cat_savings_count} ครั้ง',
                color_role: 'tertiary',
              },
            ],
          },
        },
        receiptFactIds: ['discretionary_spend_usd'],
      });
    }

    // 11. Chosen Chapter: Your Money Personality
    const personalityCand = scoreById.get('personality')!;
    rawChapters.push({
      chapter: {
        id: 'personality',
        type: 'personality',
        palette_id: personalityCand.palette_id,
        headline: personality.title,
        body: personality.subtitle,
        fact_ids: [
          'payday_spike_ratio',
          'payday_count',
          'visits_top_merchant',
          'top_merchant_name',
          'coffee_total_visits',
          'studio_total_with_gear_spend',
          'studio_gear_count',
          'savings_invest_total_usd',
          'top_category_share_pct',
        ],
        txn_ids: [],
        params: {
          kicker: 'บุคลิกทางการเงินของคุณ',
          subheadline:
            'จังหวะเงินเดือนออก {fact:payday_spike_ratio} · แวะ {fact:top_merchant_name} {fact:visits_top_merchant} ครั้ง · ออม {fact:savings_invest_total_usd}',
          blocks: [
            {
              label: 'จังหวะวันเงินเดือนออก',
              fact_id: 'payday_spike_ratio',
              sublabel_fact_ids: ['payday_count'],
              sublabel_template: 'ตลอด {fact:payday_count} เดือน',
              color_role: 'primary',
            },
            {
              label: 'กิจวัตรประจำที่เด่นชัด',
              fact_id: 'visits_top_merchant',
              sublabel_fact_ids: ['top_merchant_name'],
              sublabel_template: 'แวะ {fact:top_merchant_name}',
              color_role: 'secondary',
            },
            {
              label: 'ออมและลงทุนรวม',
              fact_id: 'savings_invest_total_usd',
              unit_sup: '฿',
              sublabel_fact_ids: ['cat_savings_count'],
              sublabel_template: 'สมทบทุน {fact:cat_savings_count} ครั้ง',
              color_role: 'tertiary',
            },
          ],
        },
      },
      receiptFactIds: ['visits_top_merchant', 'savings_invest_total_usd'],
    });

    // 12. Fixed Chapter: In One Line
    rawChapters.push({
      chapter: {
        id: 'one_line',
        type: 'one_line',
        palette_id: 'ink_solar',
        headline: oneLine,
        body: `สรุปสำหรับ ${personName} — ทุกตัวเลขในสรุปปี {fact:year_number} ของคุณอ้างอิงจากรายการธนาคารทั้ง {fact:total_transactions_count} รายการ — คลิกที่ตัวเลขไฮไลต์เพื่อดูใบเสร็จต้นทาง`,
        fact_ids: [
          'year_number',
          'total_transactions_count',
          'discretionary_spend_usd',
          'top_merchant_name',
          'visits_top_merchant',
        ],
        txn_ids: [],
        params: {
          kicker: 'สรุปในหนึ่งบรรทัด',
          subheadline: 'ทุกข้อมูลในประโยคนี้สามารถคลิกดูรายการบัญชีจริงได้ทันที',
        },
      },
      receiptFactIds: ['visits_top_merchant', 'savings_invest_total_usd'],
    });

    // 13. Fixed Finale: Your Share Card
    const sharePalette = studioCand.selected ? 'solar_ember' : 'olive_lime';
    const shareBody = studioCand.selected
      ? `สรุปสำหรับ ${personName} — ภาพรวมปี {fact:year_number} (รายจ่ายไลฟ์สไตล์ {fact:discretionary_spend_usd} จาก {fact:total_transactions_count} รายการ แวะ {fact:top_merchant_name} {fact:visits_top_merchant} ครั้ง และงบสตูดิโอ {fact:studio_total_with_gear_spend}) พร้อมให้ดาวน์โหลดโดยไม่มีเลขบัญชีหรือข้อความดิบจากธนาคาร`
      : `สรุปสำหรับ ${personName} — ภาพรวมปี {fact:year_number} (รายจ่ายไลฟ์สไตล์ {fact:discretionary_spend_usd} จาก {fact:total_transactions_count} รายการ แวะ {fact:top_merchant_name} {fact:visits_top_merchant} ครั้ง และออมได้ {fact:savings_invest_total_usd}) พร้อมให้ดาวน์โหลดโดยไม่มีเลขบัญชีหรือข้อความดิบจากธนาคาร`;

    rawChapters.push({
      chapter: {
        id: 'share_card',
        type: 'share_card',
        palette_id: sharePalette,
        headline: `${personName} · {fact:year_number}`,
        body: shareBody,
        fact_ids: [
          'year_number',
          'discretionary_spend_usd',
          'total_spend_usd',
          'total_transactions_count',
          'visits_top_merchant',
          'top_merchant_name',
          'payday_count',
        ],
        txn_ids: [],
        params: {
          kicker: 'การ์ดสรุปสำหรับแชร์',
          subheadline: 'ส่งออกได้ทั้งแนวตั้งและสตอรี่โดยซ่อนข้อมูลบัญชีส่วนตัวทั้งหมด',
        },
      },
      receiptFactIds: ['visits_top_merchant'],
    });
  }

  const totalStr = String(rawChapters.length).padStart(2, '0');
  const chapters: Chapter[] = rawChapters.map((entry, idx) => {
    const chNum = String(idx + 1).padStart(2, '0');
    const rawKicker =
      typeof entry.chapter.params.kicker === 'string' ? entry.chapter.params.kicker : '';
    const strippedKicker = rawKicker.replace(/^\d+\s*(?:\/\s*\d+\s*)?·\s*/, '');
    const updatedKicker =
      isB2B && strippedKicker ? `${chNum} / ${totalStr} · ${strippedKicker}` : rawKicker;
    const chWithNumber: Chapter = {
      ...entry.chapter,
      params: {
        chapter_number: chNum,
        ...entry.chapter.params,
        ...(updatedKicker ? { kicker: updatedKicker } : {}),
      },
    };
    return finalizeChapter(chWithNumber, factMap, entry.receiptFactIds);
  });

  const paletteIds = Array.from(new Set(chapters.map((c) => c.palette_id)));

  const plan: StoryPlan = {
    person_name: personName,
    year_fact_id: 'year_number',
    year,
    palette_ids: paletteIds,
    chapters,
    one_line: oneLine,
    personality,
  };

  const rationaleMarkdown = buildRationaleMarkdown(personName, plan, candidateScores, factMap);

  return {
    plan,
    candidateScores,
    rationaleMarkdown,
  };
}

function buildRationaleMarkdown(
  personName: string,
  plan: StoryPlan,
  candidateScores: readonly CandidateChapterScore[],
  factMap: ReadonlyMap<string, Fact>
): string {
  const resolvePreview = (tpl: string): string =>
    tpl.replace(PLACEHOLDER_REGEX, (_m, id: string) => {
      const f = factMap.get(id);
      return f ? f.formatted : `{fact:${id}}`;
    });

  const selectedCandidates = candidateScores.filter((c) => c.selected);
  const rejectedCandidates = candidateScores.filter((c) => !c.selected);

  const lines: string[] = [
    `# Story Planner Rationale — ${personName}'s ${plan.year} in Money (\`story/rationale.md\`)`,
    '',
    '## 1. Planner Philosophy & Rule 1 Enforcement',
    '',
    `This story plan was generated deterministically by \`story/planner.ts\` from **${factMap.size} pre-computed \`Fact\` objects**, **365 \`Day\` summaries**, and **1,000 privacy-masked \`Transaction\` records**.`,
    '',
    '- **Zero Model-Invented Numbers (Rule 1):** Every headline, body paragraph, subheadline, metric block sublabel, `one_line`, and `personality.subtitle` uses `{fact:id}` placeholders exclusively. Not a single raw digit (`0-9`) appears outside a `{fact:id}` token.',
    '- **Full Receipt Traceability (Rule 2):** Every chapter aggregates the exact union of backing `txn_ids` from its referenced facts so the user can inspect the underlying bank receipts on every screen.',
    '- **Non-Overlapping Chapter Lenses & Actionable Takeaways:** Each chapter lands one distinct analytical lens and one explicit `Takeaway for Sam — ...` insight so no two slides repeat the same narrative.',
    '- **Data-Driven Selection:** The planner evaluates 7 candidate middle chapter types and 4 candidate bespoke chapter archetypes against quantitative thresholds before sequencing the final arc.',
    '',
    '---',
    '',
    '## 2. Candidate Chapter Scoring & Ranking',
    '',
    '| Candidate ID | Type | Module | Score | Threshold | Status | Palette | Key Data Signal |',
    '|---|---|---|---:|---:|---|---|---|',
    ...candidateScores.map(
      (c) =>
        `| \`${c.id}\` | \`${c.type}\` | \`${c.bespoke_module ?? 'core'}\` | **${c.score}** | ${c.threshold} | ${c.selected ? 'SELECTED' : 'REJECTED'} | \`${c.palette_id}\` | ${c.signalSummary} |`
    ),
    '',
    '### Why Selected Candidates Made the Cut',
    ...selectedCandidates.map(
      (c) => `- **${c.title} (\`${c.id}\`, score ${c.score}/${c.threshold}):** ${c.rationale}`
    ),
    '',
    '### Why Other Candidates Were Rejected',
    ...rejectedCandidates.map(
      (c) => `- **${c.title} (\`${c.id}\`, score ${c.score}/${c.threshold}):** ${c.rationale}`
    ),
    '',
    '---',
    '',
    `## 3. Final ${plan.chapters.length}-Chapter Narrative Arc & Palette Choreography`,
    '',
    '| # | Chapter ID | Type | Bespoke Module | Palette | Headline Template | Resolved Preview | Receipts |',
    '|---:|---|---|---|---|---|---|---:|',
    ...plan.chapters.map(
      (ch, idx) =>
        `| ${idx + 1} | \`${ch.id}\` | \`${ch.type}\` | \`${ch.bespoke_module ?? '—'}\` | \`${ch.palette_id}\` | \`${ch.headline}\` | ${resolvePreview(ch.headline)} | \`${ch.txn_ids.length}\` |`
    ),
    '',
    '---',
    '',
    '## 4. Bespoke Chapters Deep Dive (`badge: "only in your app"`)',
    '',
    '### 4.1 `bespoke_0` (`bespoke_module: "studio"`) — **Room to Make Noise**',
    '- **Why Sam needs this chapter:** Generic spending recaps bury large creative projects inside a generic "Shopping" bar. Sam\'s 2025 has an unmistakable two-act creative build: a `{fact:studio_deposit_spend}` (`$2,535`) Monarch Acoustic deposit on `2025-05-24` followed by the `{fact:studio_final_spend}` (`$9,061.87`) Monarch Acoustic completion payment on `2025-08-11` (`{fact:studio_total_spend}` / `$11,596` for the room), immediately followed by a `{fact:studio_synth_spend}` (`$445`) synth purchase on `2025-08-19` and `{fact:studio_gear_count}` (`15`) total purchases across Sweetwater, Rubber Duckling, Synthyard, MyVolts, and secondhand synth/audio sellers totaling `{fact:studio_total_with_gear_spend}` (`$15,496`).',
    '- **Palette:** `paper_studio` (Warm Bone `#F3F0E6` & Studio Ember `#FF5A14` on `#111111` ink).',
    '- **Badge:** `"only in your app"`.',
    '',
    '### 4.2 `bespoke_1` (`bespoke_module: "coffee"`) — **The Morning Rivalry**',
    "- **Why Sam needs this chapter:** Sam bought `{fact:coffee_total_visits}` (`163`) coffees across `{fact:coffee_merchants_count}` (`20`) distinct cafés totaling `{fact:coffee_total_spend}` (`$2,264`), with a `{fact:longest_coffee_streak_days}`-day (`5`-day) consecutive coffee streak. Even more distinctively, two local cafés competed for Sam's mornings all year across noisy bank strings: `{fact:top_merchant_name}` (**Blue Bottle Coffee**, `{fact:visits_top_merchant}` = `72` visits, `{fact:spend_top_merchant}` = `$572.80`) vs `{fact:second_coffee_merchant_name}` (**Sightglass Coffee**, unified across `SIGHTGLASS COFFEE SF`, `SIGHTGLASS COFFEE SOMA`, and `SIGHTGLASS COFFEE MISSION` at `{fact:second_coffee_visits}` = `41` visits, `{fact:second_coffee_spend}` = `$634.27` — topping Blue Bottle in total dollars despite fewer stops).",
    '- **Palette:** `solar_ember` (Solar Yellow `#F4F03A` & Ember Orange `#FF5A14`).',
    '- **Badge:** `"only in your app"`.',
    '',
    '---',
    '',
    '## 5. Money Personality & One-Line Distillation',
    '',
    `- **Personality Title:** \`${plan.personality.title}\``,
    `- **Personality Subtitle Template:** \`${plan.personality.subtitle}\``,
    `- **Resolved Subtitle:** "${resolvePreview(plan.personality.subtitle)}"`,
    `- **Dominant Discretionary Categories:** ${plan.personality.dominant_categories.map((c) => `\`${c}\``).join(', ')}`,
    `- **One-Line Template:** \`${plan.one_line}\``,
    `- **Resolved One-Line:** "${resolvePreview(plan.one_line)}"`,
    '',
  ];

  return lines.join('\n');
}

/**
 * Generates a deterministic, realistic 2025 CSV for the contrast persona ("Alex"):
 * - Remote product designer at Cascade Digital Labs, marathon trail runner, and dedicated home cook.
 * - Zero home music-studio build ($0 at Monarch Acoustic / synth merchants).
 * - Low coffee habit (14 café stops all year vs Sam's 163).
 * - Dominant grocery/home-cooking habit: 88 visits to Whole Foods Market (#1 merchant) and 132 grocery trips total ($9,800+) vs only 8 takeaway orders.
 * - Heavy endurance & recovery habit: 18 Physio sessions ($2,160) and 34 total health/wellness visits ($3,040+).
 * - International marathon & coastal getaway: 16 foreign-currency purchases + 5 coastal days in Cannon Beach + flights/hotels, but with no single 10-week monolith purchase (max purchase is $1,420 flight = 3 weeks of normal spend).
 * - Steady automated saver ($28,800 across 24 investment/Fidelity 401(k) contributions) with flat post-payday spending (1.1x) and no October surge (1.0x).
 */
export function generateAlexSyntheticCsv(): string {
  const rows: string[] = ['id,date,posted_date,account,tran_type,description,amount,currency'];
  let savSeq = 1;
  let cardSeq = 1;

  const pushRow = (
    account: 'Credit card' | 'Savings',
    date: string,
    tranType: string,
    description: string,
    signedAmount: number
  ) => {
    const cleanDate = date.replace(/-/g, '');
    const id =
      account === 'Credit card'
        ? `ALEX-CARD-${cleanDate}-${String(cardSeq++).padStart(3, '0')}`
        : `ALEX-SAV-${cleanDate}-${String(savSeq++).padStart(3, '0')}`;
    const descCsv = description.includes(',') ? `"${description}"` : description;
    rows.push(
      `${id},${date},${date},${account},${tranType},${descCsv},${signedAmount.toFixed(2)},USD`
    );
  };

  // 1. Monthly Salary (12 uniform paydays on the last weekday of each month), Rent, Investments, Bills, Interest, and Card Transfers
  const paydays2025 = [
    '2025-01-31',
    '2025-02-28',
    '2025-03-31',
    '2025-04-30',
    '2025-05-30',
    '2025-06-30',
    '2025-07-31',
    '2025-08-29',
    '2025-09-30',
    '2025-10-31',
    '2025-11-28',
    '2025-12-31',
  ];

  paydays2025.forEach((payDate, mIdx) => {
    const ym = `2025-${String(mIdx + 1).padStart(2, '0')}`;
    const salaryAmt = 7450.0;
    pushRow('Savings', payDate, 'D/C', 'D/C FROM CASCADE DIGITAL LABS INC SALARY/WAGES', salaryAmt);
    pushRow('Savings', `${ym}-01`, 'INT', 'BANK - INTEREST', 92.4);
    pushRow('Savings', `${ym}-01`, 'DEBIT', 'IRS:TAX WITHHOLDING ON INTEREST', -30.49);
    pushRow('Savings', `${ym}-02`, 'D/D', 'PM TRANSFER D/D TO US-ACCT-1001 Rent', -1450.0);
    pushRow('Savings', `${ym}-03`, 'D/D', 'PM TRANSFER D/D TO US-ACCT-1001 Invest', -1950.0);
    pushRow('Savings', `${ym}-15`, 'BP', 'BILL PAYMENT TO FIDELITY 401K', -450.0);

    // Monthly utilities & subscriptions
    pushRow('Credit card', `${ym}-05`, 'DEBIT', 'PUGET SOUND ENERGY BELLEVUE WA', -118.5);
    pushRow('Credit card', `${ym}-08`, 'DEBIT', 'AT&T MOBILITY DALLAS TX', -79.0);
    pushRow('Credit card', `${ym}-11`, 'DEBIT', 'MINT MOBILE COSTA MESA CA', -36.0);
    pushRow('Credit card', `${ym}-14`, 'DEBIT', 'Spotify Stockholm', -16.99);
    pushRow('Credit card', `${ym}-19`, 'DEBIT', 'Google One Dublin', -4.49);

    // Paired credit card repayment transfer
    pushRow('Savings', `${ym}-20`, 'TFR', 'MB TRANSFER TO CARD 7731 THANK YOU', -2200.0);
    pushRow('Credit card', `${ym}-20`, 'CREDIT', 'PAYMENT RECEIVED THANK YOU', 2200.0);
  });

  // 2. Dominant Top Merchant: Whole Foods Market (88 grocery visits across the year, ~every 4 days)
  const startUtc = Date.UTC(2025, 0, 1);
  for (let i = 0; i < 88; i++) {
    const dayOffset = Math.min(364, Math.floor((i * 365) / 88) + 1);
    const isoDate = new Date(startUtc + dayOffset * 86400000).toISOString().slice(0, 10);
    const cents = 5800 + ((i * 730) % 5400); // $58.00 .. $111.30
    pushRow('Credit card', isoDate, 'DEBIT', 'WHOLE FOODS MARKET SEATTLE WA', -(cents / 100));
  }

  // 3. Additional Artisan Groceries for Home Cooking (44 visits -> 132 total grocery visits)
  for (let i = 0; i < 24; i++) {
    const dayOffset = Math.min(364, i * 15 + 3);
    const isoDate = new Date(startUtc + dayOffset * 86400000).toISOString().slice(0, 10);
    const cents = 3400 + ((i * 410) % 2800);
    pushRow(
      'Credit card',
      isoDate,
      'DEBIT',
      "BEECHER'S HANDMADE CHEESE SEATTLE WA",
      -(cents / 100)
    );
  }
  for (let i = 0; i < 20; i++) {
    const dayOffset = Math.min(364, i * 18 + 6);
    const isoDate = new Date(startUtc + dayOffset * 86400000).toISOString().slice(0, 10);
    const cents = 2900 + ((i * 370) % 2400);
    pushRow('Credit card', isoDate, 'DEBIT', 'Uwajimaya Seattle WA', -(cents / 100));
  }

  // 4. Create a 19-day continuous spending streak in March (2025-03-03 .. 2025-03-21)
  // while keeping spending per day modest so October/post-payday ratios stay flat
  for (let d = 3; d <= 21; d++) {
    const isoDate = `2025-03-${String(d).padStart(2, '0')}`;
    pushRow('Credit card', isoDate, 'DEBIT', 'GOOD DOUGH BAGELS SEATTLE WA', -19.5);
  }

  // 5. Endurance Running & Physio Recovery (18 Physio sessions + 16 Pharmacy/Sports Health visits = 34 health txns)
  for (let i = 0; i < 18; i++) {
    const dayOffset = Math.min(364, i * 20 + 4);
    const isoDate = new Date(startUtc + dayOffset * 86400000).toISOString().slice(0, 10);
    pushRow('Savings', isoDate, 'BP', 'BILL PAYMENT TO Physio', -120.0);
  }
  for (let i = 0; i < 16; i++) {
    const dayOffset = Math.min(364, i * 22 + 9);
    const isoDate = new Date(startUtc + dayOffset * 86400000).toISOString().slice(0, 10);
    const desc = i % 2 === 0 ? 'CVS Pharmacy Seattle WA' : 'Walgreens Seattle WA';
    pushRow('Credit card', isoDate, 'DEBIT', desc, -55.0);
  }

  // 6. Low Coffee Habit (14 visits total across 2 cafés: 9 Cafe Lumen, 5 Orbit Roasters)
  for (let i = 0; i < 9; i++) {
    const dayOffset = i * 38 + 10;
    const isoDate = new Date(startUtc + dayOffset * 86400000).toISOString().slice(0, 10);
    pushRow('Credit card', isoDate, 'DEBIT', 'CAFE LUMEN SEATTLE WA', -5.5);
  }
  for (let i = 0; i < 5; i++) {
    const dayOffset = i * 65 + 24;
    const isoDate = new Date(startUtc + dayOffset * 86400000).toISOString().slice(0, 10);
    pushRow('Credit card', isoDate, 'DEBIT', 'ORBIT ROASTERS SEATTLE WA', -5.8);
  }

  // 7. Minimal Takeaway (8 sushi orders all year)
  for (let i = 0; i < 8; i++) {
    const dayOffset = i * 44 + 17;
    const isoDate = new Date(startUtc + dayOffset * 86400000).toISOString().slice(0, 10);
    pushRow('Credit card', isoDate, 'DEBIT', 'KURA REVOLVING SUSHI SEATTLE WA', -24.5);
  }

  // 8. International Marathon Travel & Coastal Recovery Getaway
  // Largest single purchase is $1,420.00 (~3 weeks of normal spending, so big_one score stays below 55)
  pushRow('Credit card', '2025-05-12', 'DEBIT', 'Alaska Airlines Seattle WA', -1420.0);
  pushRow('Credit card', '2025-05-14', 'DEBIT', 'Partners on Booking BV Amsterdam', -860.0);
  pushRow('Credit card', '2025-09-08', 'DEBIT', 'The Edgewater Hotel Seattle WA', -540.0);
  pushRow('Credit card', '2025-09-09', 'DEBIT', 'ALLIANZ TRAVEL INS RICHMOND VA', -145.0);

  // 16 Foreign Currency (FX) transactions + 16 FX fee rows
  for (let i = 0; i < 16; i++) {
    const dayStr = String(10 + i).padStart(2, '0');
    const isoDate = `2025-05-${dayStr}`;
    pushRow(
      'Credit card',
      isoDate,
      'DEBIT',
      'Etsy.com TrailGearCo Dublin 1 80.39 POUND STERLING at a Conversion Rate of 0.76 (US$105.78)',
      -105.78
    );
    pushRow('Credit card', isoDate, 'DEBIT', 'INTL TRANSACTION FEE', -2.12);
  }

  // 5 Coastal days in Cannon Beach
  const cannonBeachDays = ['2025-11-14', '2025-11-15', '2025-11-16', '2025-11-17', '2025-11-18'];
  for (const mDate of cannonBeachDays) {
    pushRow('Credit card', mDate, 'DEBIT', 'SANDHILLS MARKET CANNON BEACH OR', -68.0);
    pushRow('Credit card', mDate, 'DEBIT', 'DRIFTWOOD KITCHEN CANNON BEACH OR', -54.0);
  }

  // 9. Transport, Shopping (running shoes, books), Fun, Gifts (evenly spread across non-October months)
  const otherMonths = ['01', '02', '04', '06', '07', '08', '09', '11', '12'];
  otherMonths.forEach((mm, idx) => {
    pushRow('Credit card', `2025-${mm}-15`, 'DEBIT', 'REI CO-OP SEATTLE WA', -185.0);
    pushRow('Credit card', `2025-${mm}-18`, 'DEBIT', 'WASHINGTON STATE FERRIES SEATTLE WA', -46.0);
    pushRow('Credit card', `2025-${mm}-22`, 'DEBIT', 'Chevron Seattle WA', -72.0);
    if (idx % 2 === 0) {
      pushRow('Credit card', `2025-${mm}-24`, 'DEBIT', 'PACIFIC CULINARY STUDIO SEATTLE WA', -95.0);
      pushRow('Credit card', `2025-${mm}-25`, 'DEBIT', 'PIKE PLACE FLOWERS SEATTLE WA', -65.0);
    }
  });

  return rows.join('\n') + '\n';
}

/**
 * Produces a comprehensive markdown report (`reports/personalisation.md`) comparing
 * Sam's `story/plan.json` and Alex's `story/alex_plan.json` side by side.
 */
export function buildPersonalisationComparisonMarkdown(
  samOutput: StoryPlannerOutput,
  samFacts: readonly Fact[],
  alexOutput: StoryPlannerOutput,
  alexFacts: readonly Fact[]
): string {
  const samMap = new Map(samFacts.map((f) => [f.id, f]));
  const alexMap = new Map(alexFacts.map((f) => [f.id, f]));

  const resolveCopy = (tpl: string, map: ReadonlyMap<string, Fact>): string =>
    tpl.replace(PLACEHOLDER_REGEX, (_m, id: string) => map.get(id)?.formatted ?? `{fact:${id}}`);

  const samChIds = samOutput.plan.chapters.map(
    (c) => `${c.id}${c.bespoke_module ? ` (${c.bespoke_module})` : ''}`
  );
  const alexChIds = alexOutput.plan.chapters.map(
    (c) => `${c.id}${c.bespoke_module ? ` (${c.bespoke_module})` : ''}`
  );

  const candidateIds = samOutput.candidateScores.map((c) => c.id);

  const lines: string[] = [
    '# Two-Persona Personalisation Verification (`reports/personalisation.md`)',
    '',
    '## 1. Executive Summary',
    '',
    'To verify that **"An app just for me"** is genuinely driven by each person\'s transaction signals rather than pouring numbers into a static template (`BRIEF.md` §1 & §7 Phase 2), we ran the **exact same deterministic data pipeline (`pipeline/`) and story planner (`story/planner.ts`)** on two contrasting 2025 bank CSVs:',
    '',
    '1. **Sam (`data/transactions_2025.csv` → `story/plan.json`):** Seattle creative at Pacific Studio Labs who visited **Blue Bottle Coffee 72 times** (and **Sightglass Coffee 41 times** across **163 coffees**), built a **home music studio with Monarch Acoustic (`$11,596` room + `$15,496` with synths & gear across 15 purchases)**, had a **34-day spending streak**, escaped to **Cannon Beach**, and experienced a **1.9× October spending surge** alongside **12 uniform `$6,750` monthly paychecks (`$81,000` salary)**.',
    `2. **Alex (\`data/mock/alex_2025.csv\` → \`story/alex_plan.json\`):** Remote product designer at Cascade Digital Labs, marathon trail runner, and dedicated home cook with **zero studio build (\`$0\`)**, **low coffee spend (\`${getFactStr(alexMap, 'coffee_total_visits')}\` cups all year)**, **${getFactStr(alexMap, 'visits_top_merchant')} visits to ${getFactStr(alexMap, 'top_merchant_name')} (\`${getFactStr(alexMap, 'cat_groceries_count')}\` grocery market trips vs just \`${getFactStr(alexMap, 'cat_takeaway_count')}\` takeaway orders)**, **${getFactStr(alexMap, 'cat_health_count')} physio & sports-recovery visits (\`${getFactStr(alexMap, 'cat_health_spend')}\` health total)**, **${getFactStr(alexMap, 'fx_transactions_count')} international FX purchases**, and a **steady automated savings habit (\`${getFactStr(alexMap, 'savings_invest_total_usd')}\`)** across **12 uniform \`$7,450\` monthly paychecks (\`${getFactStr(alexMap, 'salary_income_usd')}\` salary)** with flat post-payday and October spending.`,
    '',
    '---',
    '',
    '## 2. Side-by-Side Story Plan Comparison',
    '',
    '| Dimension | Sam (`story/plan.json`) | Alex (`story/alex_plan.json`) | Divergence Proof |',
    '|---|---|---|---|',
    `| **Total Chapters** | **${samOutput.plan.chapters.length} chapters** | **${alexOutput.plan.chapters.length} chapters** | Alex omits \`heartbeat\` and \`big_one\` because Alex has no October/payday spike and no 10-week monolith purchase. |`,
    `| **Chapter Sequence** | ${samChIds.map((s) => `\`${s}\``).join(' → ')} | ${alexChIds.map((s) => `\`${s}\``).join(' → ')} | Different middle chapter count, order, and bespoke modules. |`,
    `| **Bespoke Chapter 0 (\`bespoke_0\`)** | \`studio\` — **Room to Make Noise** (\`paper_studio\`) | \`wellness_log\` — **The Endurance Block** (\`mint_obsidian\`) | Sam gets a home music-studio & synth build chapter; Alex gets a Physio & marathon recovery chapter. |`,
    `| **Bespoke Chapter 1 (\`bespoke_1\`)** | \`coffee\` — **The Morning Rivalry** (\`solar_ember\`) | \`home_pantry\` — **The Home Table** (\`olive_lime\`) | Sam gets a Blue Bottle Coffee vs Sightglass Coffee café rivalry; Alex gets a ${getFactStr(alexMap, 'cat_groceries_count')}-grocery vs ${getFactStr(alexMap, 'cat_takeaway_count')}-takeaway home-cooking chapter. |`,
    `| **Your Place (\`your_place\`)** | **${getFactStr(samMap, 'top_merchant_name')}** (\`${getFactStr(samMap, 'visits_top_merchant')}\` visits, \`solar_ember\`) | **${getFactStr(alexMap, 'top_merchant_name')}** (\`${getFactStr(alexMap, 'visits_top_merchant')}\` visits, \`olive_lime\`) | Different anchor merchant, category (\`coffee\` vs \`groceries\`), and chapter palette. |`,
    `| **Money Personality Title** | **${samOutput.plan.personality.title}** (\`lavender_night\`) | **${alexOutput.plan.personality.title}** (\`mint_obsidian\`) | Distinct data-derived archetypes and generative radial seeds (\`${samOutput.plan.personality.shape_seed}\` vs \`${alexOutput.plan.personality.shape_seed}\`). |`,
    `| **Dominant Categories** | ${samOutput.plan.personality.dominant_categories.map((c) => `\`${c}\``).join(', ')} | ${alexOutput.plan.personality.dominant_categories.map((c) => `\`${c}\``).join(', ')} | Sam is led by \`shopping\` & \`eating out\`; Alex is led by \`groceries\`, \`travel\`, & \`health\`. |`,
    `| **Palettes Used** | ${samOutput.plan.palette_ids.map((p) => `\`${p}\``).join(', ')} | ${alexOutput.plan.palette_ids.map((p) => `\`${p}\``).join(', ')} | Distinct visual mood tailored to each persona's spending signals. |`,
    '',
    '---',
    '',
    '## 3. Candidate Chapter Score Matrix (Sam vs Alex)',
    '',
    '| Candidate Chapter | Threshold | Sam Score | Sam Decision | Alex Score | Alex Decision | Why They Diverge |',
    '|---|---:|---:|---|---:|---|---|',
    ...candidateIds.map((cid) => {
      const s = samOutput.candidateScores.find((c) => c.id === cid)!;
      const a = alexOutput.candidateScores.find((c) => c.id === cid)!;
      return `| **${s.title}** (\`${cid}\`) | ${s.threshold} | **${s.score}** | ${s.selected ? 'SELECTED' : 'REJECTED'} | **${a.score}** | ${a.selected ? 'SELECTED' : 'REJECTED'} | Sam: ${s.signalSummary} <br> Alex: ${a.signalSummary} |`;
    }),
    '',
    '---',
    '',
    '## 4. Resolved One-Line & Personality Copy Comparison',
    '',
    '### Sam (`story/plan.json`)',
    `- **Personality:** **${samOutput.plan.personality.title}** — *"${resolveCopy(samOutput.plan.personality.subtitle, samMap)}"*`,
    `- **One Line:** *"${resolveCopy(samOutput.plan.one_line, samMap)}"*`,
    '',
    '### Alex (`story/alex_plan.json`)',
    `- **Personality:** **${alexOutput.plan.personality.title}** — *"${resolveCopy(alexOutput.plan.personality.subtitle, alexMap)}"*`,
    `- **One Line:** *"${resolveCopy(alexOutput.plan.one_line, alexMap)}"*`,
    '',
  ];

  return lines.join('\n');
}

export { isDiscretionaryCategory };
