import gsap from 'gsap';
import type {
  ChapterContext,
  ChapterModule,
  Fact,
  TimelineController,
} from '../../../contracts/index.js';
import { formatMoneyMinor } from '../../../contracts/index.js';
import { GRID_PRESETS, RGB_PALETTE, hexToRgb } from '../../grid/interactive-grid.js';
import {
  enterStageGroup,
  initOdometers,
  type PlayerTimelineController,
} from '../../player/timeline-controller.js';
import type { ExtendedChapterContext } from '../core/pour-chapter.js';

function pickCoffeeFact(
  ctx: ChapterContext,
  preferredIds: string[],
  fallbackIndex = 0,
  fallbackLabel = 'ตัวชี้วัดกาแฟ'
): Fact {
  for (const id of preferredIds) {
    if (ctx.facts.has(id)) {
      return ctx.getFact(id);
    }
  }
  const fbId = ctx.chapter.fact_ids[fallbackIndex] ?? ctx.chapter.fact_ids[0];
  if (fbId && ctx.facts.has(fbId)) {
    return ctx.getFact(fbId);
  }
  const first = ctx.facts.values().next().value;
  if (first) return first;
  return {
    id: preferredIds[0] ?? 'coffee_fallback',
    label: fallbackLabel,
    value: 0,
    unit: 'count',
    formatted: '0',
    txn_ids: ctx.chapter.txn_ids,
    computation: 'ตัวชี้วัดกาแฟสำรอง',
  };
}

function stripCurrencyPrefix(formatted: string): { hasDollar: boolean; rawDigits: string } {
  const hasDollar = /^(?:US\$|€|£|¥|₹|CA\$|A\$|CHF\s*|THB\s*|฿|บาท\s*|\$)/.test(formatted);
  const rawDigits = formatted.replace(/^(?:US\$|€|£|¥|₹|CA\$|A\$|CHF\s*|THB\s*|฿|บาท\s*|\$)/, '');
  return { hasDollar, rawDigits };
}

function formatBespokeBadge(badgeParam?: string, isB2B = false): string {
  if (isB2B) return '';
  const raw = (badgeParam ?? 'เฉพาะในแอปของคุณ').trim();
  if (raw.includes('เฉพาะในแอปของคุณ') && raw.includes('บทพิเศษ')) {
    return raw;
  }
  if (raw.includes('เฉพาะในแอปของคุณ') || /only in your app/i.test(raw)) {
    return 'เฉพาะในแอปของคุณ · บทพิเศษ';
  }
  return `เฉพาะในแอปของคุณ · ${raw}`;
}

export class CoffeeChapter implements ChapterModule {
  private container: HTMLElement | null = null;
  private ctx: ExtendedChapterContext | null = null;
  private topCafeDates = new Set<string>();
  private secondCafeDates = new Set<string>();
  private otherCoffeeDates = new Set<string>();

  public mount(container: HTMLElement, ctx: ChapterContext): void {
    this.container = container;
    this.ctx = ctx as ExtendedChapterContext;

    const isSam = ctx.plan.person_name === 'Sam' && !ctx.plan.business_meta;
    const isB2B = Boolean(ctx.plan.business_meta);
    const rawCurrency = ctx.plan.business_meta?.currency_symbol ?? '฿';
    const resolvedCurrency = rawCurrency === 'US$' || rawCurrency === '$' ? '฿' : rawCurrency;
    const currencySup = this.escapeHtml(resolvedCurrency);
    const toDisp = (f: string) =>
      resolvedCurrency === '฿' ? f.replace(/^(?:US\$|\$)/, '฿') : f;
    const takeawayPrefix = isB2B
      ? ''
      : `สรุปสำคัญสำหรับ ${this.escapeHtml(ctx.plan.person_name)} ·`;

    let totalVisitsFact = pickCoffeeFact(
      ctx,
      ['coffee_total_visits', 'visits_top_merchant', 'total_transactions_count'],
      0,
      'จำนวนครั้งซื้อกาแฟทั้งหมด'
    );
    let totalSpendFact = pickCoffeeFact(
      ctx,
      ['coffee_total_spend', 'spend_top_merchant', 'total_spend_usd'],
      1,
      'ยอดใช้จ่ายกาแฟรวม'
    );
    let topMerchantFact = pickCoffeeFact(ctx, ['top_merchant_name'], 2, 'ร้านยอดนิยมอันดับ 1');
    let topVisitsFact = pickCoffeeFact(
      ctx,
      ['visits_top_merchant', 'coffee_total_visits'],
      3,
      'จำนวนครั้งร้านอันดับ 1'
    );
    let topSpendFact = pickCoffeeFact(
      ctx,
      ['spend_top_merchant', 'coffee_total_spend'],
      4,
      'ยอดใช้จ่ายร้านอันดับ 1'
    );
    let secondMerchantFact = pickCoffeeFact(
      ctx,
      ['second_coffee_merchant_name', 'top_merchant_name'],
      5,
      'ร้านกาแฟอันดับ 2'
    );
    let secondVisitsFact = pickCoffeeFact(
      ctx,
      ['second_coffee_visits', 'visits_top_merchant'],
      6,
      'จำนวนครั้งร้านอันดับ 2'
    );
    let secondSpendFact = pickCoffeeFact(
      ctx,
      ['second_coffee_spend', 'spend_top_merchant'],
      7,
      'ยอดใช้จ่ายร้านอันดับ 2'
    );
    let merchantsCountFact = pickCoffeeFact(
      ctx,
      ['coffee_merchants_count', 'payday_count'],
      8,
      'จำนวนร้านกาแฟทั้งหมด'
    );
    const streakDaysFact = pickCoffeeFact(
      ctx,
      ['longest_coffee_streak_days', 'payday_count'],
      9,
      'สถิติซื้อกาแฟต่อเนื่องสูงสุด'
    );

    const headlineText = ctx.resolveCopy(ctx.chapter.headline);
    const bodyText = ctx
      .resolveCopy(ctx.chapter.body)
      .replace(/^(?:(?:Executive\s+)?Takeaway for |สรุป(?:สำคัญ)?สำหรับ\s+)[^—–-]+\s*[—–-]\s*/i, '');
    const kickerText = ctx.chapter.params.kicker ?? '06 · คู่แข่งยามเช้า';
    const badgeText = formatBespokeBadge(ctx.chapter.params.badge, isB2B);

    // Dynamically compute top 2 merchants from chapter transactions if not Sam
    const chapterPool =
      ctx.transactions.length > 0
        ? ctx.transactions
        : ctx.allTransactions.filter((t) => t.direction === 'out' && !t.is_transfer);

    if (!isSam && chapterPool.length > 0) {
      const byMerch = new Map<
        string,
        { name: string; count: number; spend: number; txnIds: string[] }
      >();
      chapterPool.forEach((t) => {
        const cur = byMerch.get(t.merchant) ?? {
          name: t.merchant,
          count: 0,
          spend: 0,
          txnIds: [],
        };
        cur.count += 1;
        cur.spend += t.amount_minor;
        cur.txnIds.push(t.id);
        byMerch.set(t.merchant, cur);
      });
      const ranked = Array.from(byMerch.values()).sort(
        (a, b) => b.count - a.count || b.spend - a.spend
      );
      const m1 = ranked[0];
      const m2 = ranked[1] ?? ranked[0];
      const poolSpend = chapterPool.reduce((acc, t) => acc + t.amount_minor, 0);

      if (m1 && !ctx.facts.has('top_merchant_name')) {
        topMerchantFact = {
          id: topMerchantFact.id,
          label: 'คู่สัญญาอันดับ 1',
          value: m1.name,
          unit: 'text',
          formatted: m1.name,
          txn_ids: m1.txnIds,
          computation: 'Top merchant in chapter pool',
        };
      }
      if (m1 && !ctx.facts.has('visits_top_merchant')) {
        topVisitsFact = {
          id: topVisitsFact.id,
          label: `รายการ ${m1.name}`,
          value: m1.count,
          unit: 'count',
          formatted: String(m1.count),
          txn_ids: m1.txnIds,
          computation: 'Top merchant count',
        };
      }
      if (m1 && !ctx.facts.has('spend_top_merchant')) {
        topSpendFact = {
          id: topSpendFact.id,
          label: `รายจ่าย ${m1.name}`,
          value: m1.spend,
          unit: 'usd_cents',
          formatted: formatMoneyMinor(m1.spend, { showCents: false, prefix: resolvedCurrency }),
          txn_ids: m1.txnIds,
          computation: 'Top merchant spend',
        };
      }
      if (
        m2 &&
        (!ctx.facts.has('second_coffee_merchant_name') ||
          secondMerchantFact.formatted === topMerchantFact.formatted)
      ) {
        secondMerchantFact = {
          id: secondMerchantFact.id,
          label: 'คู่สัญญาอันดับ 2',
          value: m2.name,
          unit: 'text',
          formatted: m2.name,
          txn_ids: m2.txnIds,
          computation: 'Second merchant in chapter pool',
        };
        secondVisitsFact = {
          id: secondVisitsFact.id,
          label: `รายการ ${m2.name}`,
          value: m2.count,
          unit: 'count',
          formatted: String(m2.count),
          txn_ids: m2.txnIds,
          computation: 'Second merchant count',
        };
        secondSpendFact = {
          id: secondSpendFact.id,
          label: `รายจ่าย ${m2.name}`,
          value: m2.spend,
          unit: 'usd_cents',
          formatted: formatMoneyMinor(m2.spend, { showCents: false, prefix: resolvedCurrency }),
          txn_ids: m2.txnIds,
          computation: 'Second merchant spend',
        };
      }
      if (!ctx.facts.has('coffee_total_visits')) {
        totalVisitsFact = {
          id: totalVisitsFact.id,
          label: 'จำนวนรายการรวม',
          value: chapterPool.length,
          unit: 'count',
          formatted: String(chapterPool.length),
          txn_ids: chapterPool.map((t) => t.id),
          computation: 'Chapter transaction count',
        };
      }
      if (!ctx.facts.has('coffee_total_spend')) {
        totalSpendFact = {
          id: totalSpendFact.id,
          label: 'รายจ่ายรวมตามจังหวะ',
          value: poolSpend,
          unit: 'usd_cents',
          formatted: formatMoneyMinor(poolSpend, { showCents: false, prefix: resolvedCurrency }),
          txn_ids: chapterPool.map((t) => t.id),
          computation: 'Chapter total spend',
        };
      }
      if (!ctx.facts.has('coffee_merchants_count')) {
        merchantsCountFact = {
          id: merchantsCountFact.id,
          label: 'จำนวนคู่สัญญาทั้งหมด',
          value: ranked.length,
          unit: 'count',
          formatted: String(ranked.length),
          txn_ids: chapterPool.map((t) => t.id),
          computation: 'Distinct merchants in chapter pool',
        };
      }
    }

    // Map transactions to #1 merchant, #2 merchant, and other chapter transactions
    const topTxnIdSet = new Set(topVisitsFact.txn_ids);
    const secondTxnIdSet = new Set(secondVisitsFact.txn_ids);
    const allCoffeeTxnIdSet = new Set([
      ...totalVisitsFact.txn_ids,
      ...topVisitsFact.txn_ids,
      ...secondVisitsFact.txn_ids,
      ...ctx.chapter.txn_ids,
    ]);

    const topName = topMerchantFact.formatted;
    const secondName = secondMerchantFact.formatted;

    this.topCafeDates.clear();
    this.secondCafeDates.clear();
    this.otherCoffeeDates.clear();

    const topWeekly = new Array<number>(53).fill(0);
    const secondWeekly = new Array<number>(53).fill(0);
    const otherWeekly = new Array<number>(53).fill(0);

    const dateToWeekIdx = new Map<string, number>();
    ctx.days.forEach((d) => {
      dateToWeekIdx.set(d.date, d.week_index);
    });
    const yearStartStr = ctx.days[0]?.date ?? `${ctx.plan.year}-01-01`;
    const firstWeekday = ctx.days[0]?.weekday ?? 2;

    const sourceTxns =
      !isSam && ctx.transactions.length > 0
        ? ctx.transactions
        : ctx.allTransactions.length > 0
          ? ctx.allTransactions
          : ctx.transactions;

    sourceTxns.forEach((t) => {
      const isTop = topTxnIdSet.has(t.id) || t.merchant === topName;
      const isSecond = !isTop && (secondTxnIdSet.has(t.id) || t.merchant === secondName);
      const isOtherCoffee =
        !isTop &&
        !isSecond &&
        (allCoffeeTxnIdSet.has(t.id) ||
          t.category === (ctx.chapter.params.focus_category ?? 'coffee'));

      if (!isTop && !isSecond && !isOtherCoffee) return;

      let weekIdx = dateToWeekIdx.get(t.date);
      if (weekIdx === undefined) {
        const dayOfYear = Math.max(
          0,
          Math.floor(
            (Date.parse(`${t.date}T00:00:00Z`) - Date.parse(`${yearStartStr}T00:00:00Z`)) / 86400000
          )
        );
        weekIdx = Math.max(0, Math.min(52, Math.floor((dayOfYear + firstWeekday) / 7)));
      }

      if (isTop) {
        this.topCafeDates.add(t.date);
        topWeekly[weekIdx] = (topWeekly[weekIdx] ?? 0) + 1;
      } else if (isSecond) {
        this.secondCafeDates.add(t.date);
        secondWeekly[weekIdx] = (secondWeekly[weekIdx] ?? 0) + 1;
      } else if (isOtherCoffee) {
        this.otherCoffeeDates.add(t.date);
        otherWeekly[weekIdx] = (otherWeekly[weekIdx] ?? 0) + 1;
      }
    });

    const isPhone = ctx.viewport === 'phone';
    const rivalrySvg = this.buildRivalrySvg(
      ctx,
      topMerchantFact,
      topVisitsFact,
      topSpendFact,
      secondMerchantFact,
      secondVisitsFact,
      secondSpendFact,
      totalVisitsFact,
      totalSpendFact,
      merchantsCountFact,
      topWeekly,
      secondWeekly,
      otherWeekly,
      isPhone ? 330 : 984,
      isPhone ? 190 : 392,
      isSam
    );

    const totalVisitsNum = stripCurrencyPrefix(totalVisitsFact.formatted);
    const topVisitsNum = stripCurrencyPrefix(topVisitsFact.formatted);
    const secondVisitsNum = stripCurrencyPrefix(secondVisitsFact.formatted);
    const totalSpendNum = stripCurrencyPrefix(totalSpendFact.formatted);

    const entityPlural = isSam ? 'ร้าน' : isB2B ? 'คู่สัญญา' : 'ร้านค้า';
    const blkTotalVisitsTitle = isSam
      ? 'จำนวนแก้วกาแฟรวม'
      : this.escapeHtml(
          ctx.chapter.params.blocks?.[0]?.label ??
            (isB2B ? 'การชำระกับคู่สัญญา' : 'จำนวนครั้งการใช้จ่ายรวม')
        );
    const blkTopTitle = isSam
      ? this.escapeHtml(topMerchantFact.formatted)
      : this.escapeHtml(
          ctx.chapter.params.blocks?.[1]?.label ??
            `คู่สัญญา #1 · ${topMerchantFact.formatted}`
        );
    const blkSecondTitle = isSam
      ? this.escapeHtml(secondMerchantFact.formatted)
      : this.escapeHtml(
          ctx.chapter.params.blocks?.[2]?.label ??
            `คู่สัญญา #2 · ${secondMerchantFact.formatted}`
        );
    const blkTotalSpendTitle = isSam
      ? 'ยอดจ่ายค่ากาแฟรวม'
      : this.escapeHtml(
          ctx.chapter.params.blocks?.[3]?.label ??
            (isB2B ? 'ยอดชำระคู่สัญญารวม' : 'ยอดใช้จ่ายหมวดหลักรวม')
        );

    const badgeDisplayStyle = badgeText ? 'inline-flex' : 'none';
    const takeawayPrefixHtml = takeawayPrefix
      ? `<span style="font-family:'Sarabun',sans-serif;font-size:${isPhone ? '10px' : '12px'};font-weight:700;letter-spacing:0.02em;color:#FF85C8;margin-right:${isPhone ? '6px' : '8px'};">${takeawayPrefix}</span>`
      : '';
    const countNounCap = isB2B ? 'รายการชำระ' : 'ครั้ง';
    const spendSuffixCap = isB2B ? 'ยอดชำระ' : 'ใช้จ่ายรวม';
    const totalSpendSuffixCap = isB2B ? 'ยอดชำระรวม' : 'ใช้จ่ายรวม';
    const twistBodyHtml = isB2B
      ? `${this.escapeHtml(topMerchantFact.formatted)} ครองความถี่สูงสุด (${this.escapeHtml(topVisitsFact.formatted)} รายการ, ${this.escapeHtml(toDisp(topSpendFact.formatted))}) ขณะที่ ${this.escapeHtml(secondMerchantFact.formatted)} มียอดชำระรวม ${this.escapeHtml(toDisp(secondSpendFact.formatted))} จาก ${this.escapeHtml(secondVisitsFact.formatted)} ใบแจ้งหนี้`
      : `${this.escapeHtml(topMerchantFact.formatted)} ชนะด้านความถี่ (${this.escapeHtml(topVisitsFact.formatted)} ครั้ง, ${this.escapeHtml(toDisp(topSpendFact.formatted))}) ขณะที่ ${this.escapeHtml(secondMerchantFact.formatted)} มียอดใช้จ่ายรวมสูงกว่าที่ ${this.escapeHtml(toDisp(secondSpendFact.formatted))} จาก ${this.escapeHtml(secondVisitsFact.formatted)} ครั้ง`;

    if (isPhone) {
      container.innerHTML = `
        <div class="coffee-phone-stage" data-testid="coffee-chapter-stage" data-viewport="phone" style="position:relative;width:390px;height:844px;overflow:hidden;">
          <div class="tx" style="position:absolute;left:16px;top:48px;right:16px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span class="badge-bespoke" data-testid="bespoke-badge" style="display:${badgeDisplayStyle};align-items:center;gap:6px;padding:4px 8px;background:#111111;color:#FF85C8;border:1.5px solid #FF85C8;font-family:'Sarabun',sans-serif;font-size:10px;font-weight:600;">${this.escapeHtml(badgeText)}</span>
            <span class="lab" style="position:static;font-size:11px;color:#D9BAC7;">${this.escapeHtml(kickerText)}</span>
          </div>

          <div class="ch-header-stack" style="left:16px;right:16px;top:74px;max-height:126px;gap:6px;">
            <div class="split tx" data-testid="chapter-headline" style="width:358px;font-size:22px;font-weight:400;letter-spacing:-0.02em;line-height:1.12;color:var(--bone);">${this.escapeHtml(headlineText)}</div>
            <div class="tx" data-testid="chapter-body" style="width:358px;padding:6px 10px;background:#1F1419;border-left:3px solid #FF85C8;font-family:'Sarabun',sans-serif;font-size:12.5px;line-height:1.35;color:var(--bone);">
              ${takeawayPrefixHtml}${this.escapeHtml(bodyText)}
            </div>
          </div>

          <div class="blk ia" data-ax="b" id="coffee-rivalry-blk" data-testid="coffee-rivalry-block" style="position:absolute;left:16px;top:206px;width:358px;height:232px;background:#1F1419;color:var(--bone);border:1.5px solid #3F2A34;transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:14px;top:10px;right:14px;font-size:10.5px;display:flex;justify-content:space-between;align-items:center;">
              <span>${isSam ? 'เปรียบเทียบสัดส่วนร้านกาแฟ &amp; ตาราง 53×7' : 'สัดส่วนคู่สัญญา &amp; ตารางความถี่ 53×7'}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(totalVisitsFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:10px;font-weight:600;padding:3px 6px;border:1px solid #FF85C8;color:#FF85C8;background:#111;cursor:pointer;">ใบเสร็จ (${totalVisitsFact.txn_ids.length})</button>
            </div>
            <div class="dt" style="position:absolute;left:14px;top:38px;width:330px;height:186px;">${rivalrySvg}</div>
          </div>

          <div class="blk ia" data-ax="b" data-testid="coffee-block-total-visits" style="position:absolute;left:16px;top:448px;width:174px;height:176px;background:var(--c1);color:var(--ink);transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:12px;top:10px;right:10px;font-size:10px;display:flex;justify-content:space-between;align-items:center;">
              <span>${blkTotalVisitsTitle}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(totalVisitsFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:9.5px;font-weight:600;padding:2px 5px;border:1px solid #111;cursor:pointer;">ใบเสร็จ (${totalVisitsFact.txn_ids.length})</button>
            </div>
            <div class="num tx" style="position:absolute;left:12px;top:48px;font-size:52px;"><span class="od" data-v="${this.escapeHtml(totalVisitsNum.rawDigits)}">${this.escapeHtml(totalVisitsNum.rawDigits)}</span></div>
            <div class="lab dt" style="position:absolute;left:12px;bottom:10px;font-size:10px;">${this.escapeHtml(merchantsCountFact.formatted)} ${entityPlural} · ต่อเนื่อง ${this.escapeHtml(streakDaysFact.formatted)} วัน</div>
          </div>

          <div class="blk ia" data-ax="b" data-testid="coffee-block-top-cafe" style="position:absolute;left:200px;top:448px;width:174px;height:176px;background:var(--bone);color:var(--ink);transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:12px;top:10px;right:10px;font-size:10px;display:flex;justify-content:space-between;align-items:center;">
              <span>${blkTopTitle}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(topSpendFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:9.5px;font-weight:600;padding:2px 5px;border:1px solid #111;cursor:pointer;">ใบเสร็จ (${topSpendFact.txn_ids.length})</button>
            </div>
            <div class="num tx" style="position:absolute;left:12px;top:48px;font-size:52px;"><span class="od" data-v="${this.escapeHtml(topVisitsNum.rawDigits)}">${this.escapeHtml(topVisitsNum.rawDigits)}</span></div>
            <div class="lab dt" style="position:absolute;left:12px;bottom:10px;font-size:10px;">${countNounCap} · ${this.escapeHtml(toDisp(topSpendFact.formatted))} ${spendSuffixCap}</div>
          </div>

          <div class="blk ia" data-ax="b" data-testid="coffee-block-second-cafe" style="position:absolute;left:16px;top:636px;width:174px;height:176px;background:#FF5C9D;color:var(--ink);transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:12px;top:10px;right:10px;font-size:10px;display:flex;justify-content:space-between;align-items:center;">
              <span>${blkSecondTitle}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(secondSpendFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:9.5px;font-weight:600;padding:2px 5px;border:1px solid #111;cursor:pointer;">ใบเสร็จ (${secondSpendFact.txn_ids.length})</button>
            </div>
            <div class="num tx" style="position:absolute;left:12px;top:48px;font-size:52px;"><span class="od" data-v="${this.escapeHtml(secondVisitsNum.rawDigits)}">${this.escapeHtml(secondVisitsNum.rawDigits)}</span></div>
            <div class="lab dt" style="position:absolute;left:12px;bottom:10px;font-size:10px;">${countNounCap} · ${this.escapeHtml(toDisp(secondSpendFact.formatted))} ${spendSuffixCap}</div>
          </div>

          <div class="blk ia" data-ax="b" data-testid="coffee-block-total-spend" style="position:absolute;left:200px;top:636px;width:174px;height:176px;background:var(--c2);color:var(--ink);transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:12px;top:10px;right:10px;font-size:10px;display:flex;justify-content:space-between;align-items:center;">
              <span>${blkTotalSpendTitle}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(totalSpendFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:9.5px;font-weight:600;padding:2px 5px;border:1px solid #111;cursor:pointer;">ใบเสร็จ (${totalSpendFact.txn_ids.length})</button>
            </div>
            <div class="num tx" style="position:absolute;left:12px;top:52px;font-size:42px;">${totalSpendNum.hasDollar ? `<sup>${currencySup}</sup>` : ''}<span class="od" data-v="${this.escapeHtml(totalSpendNum.rawDigits)}">${this.escapeHtml(totalSpendNum.rawDigits)}</span></div>
            <div class="lab dt" style="position:absolute;left:12px;bottom:10px;font-size:10px;">กระจายใน ${this.escapeHtml(merchantsCountFact.formatted)} ${entityPlural}</div>
          </div>
        </div>
      `;
    } else {
      container.innerHTML = `
        <div class="coffee-desktop-stage" data-testid="coffee-chapter-stage" data-viewport="desktop" style="position:absolute;inset:0;">
          <div class="ch-header-stack" style="left:60px;top:76px;max-width:1030px;max-height:260px;">
            <div class="tx" style="display:flex;align-items:center;gap:16px;">
              <span class="badge-bespoke" data-testid="bespoke-badge" style="display:${badgeDisplayStyle};align-items:center;gap:8px;padding:6px 12px;background:#111111;color:#FF85C8;border:1.5px solid #FF85C8;font-family:'Sarabun',sans-serif;font-size:13px;font-weight:600;">${this.escapeHtml(badgeText)}</span>
              <span class="lab" style="position:static;color:#D9BAC7;">${this.escapeHtml(kickerText)}</span>
            </div>

            <div class="split tx" data-testid="chapter-headline" style="font-size:52px;font-weight:400;letter-spacing:-0.02em;line-height:1.12;color:var(--bone);">${this.escapeHtml(headlineText)}</div>
            <div class="tx" data-testid="chapter-body" style="padding:12px 18px;background:#1F1419;border:1px solid #3F2A34;border-left:4px solid #FF85C8;font-family:'Sarabun',sans-serif;font-size:14pt;font-weight:400;line-height:1.45;color:var(--bone);">
              ${takeawayPrefixHtml}${this.escapeHtml(bodyText)}
            </div>
          </div>

          <div class="blk ia" data-ax="b" id="coffee-rivalry-blk" data-testid="coffee-rivalry-block" style="position:absolute;left:64px;top:346px;width:1040px;height:464px;background:#1F1419;color:var(--bone);border:1.5px solid #3F2A34;transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:28px;top:20px;right:28px;display:flex;justify-content:space-between;align-items:center;">
              <span>${isSam ? `สัดส่วนเปรียบเทียบ &amp; ตารางความถี่ 53 สัปดาห์ · ${this.escapeHtml(topMerchantFact.formatted)} ปะทะ ${this.escapeHtml(secondMerchantFact.formatted)}` : `ความถี่คู่สัญญา &amp; ตาราง 53 สัปดาห์ · ${this.escapeHtml(topMerchantFact.formatted)} เทียบ ${this.escapeHtml(secondMerchantFact.formatted)}`}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(totalVisitsFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:12px;font-weight:600;padding:5px 10px;border:1.5px solid #FF85C8;background:#111111;color:#FF85C8;cursor:pointer;">ใบเสร็จ (${totalVisitsFact.txn_ids.length})</button>
            </div>
            <div class="dt" style="position:absolute;left:28px;top:60px;width:984px;height:392px;">${rivalrySvg}</div>
          </div>

          <div class="blk ia" data-ax="b" data-testid="coffee-block-total-visits" style="position:absolute;left:1128px;top:76px;width:356px;height:348px;background:var(--c1);color:var(--ink);transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:26px;top:22px;right:22px;display:flex;justify-content:space-between;align-items:center;">
              <span>${blkTotalVisitsTitle}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(totalVisitsFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:12px;font-weight:600;padding:4px 8px;border:1px solid #111;cursor:pointer;">ใบเสร็จ (${totalVisitsFact.txn_ids.length})</button>
            </div>
            <div class="num tx" style="position:absolute;left:22px;bottom:76px;font-size:128px;"><span class="od" data-v="${this.escapeHtml(totalVisitsNum.rawDigits)}">${this.escapeHtml(totalVisitsNum.rawDigits)}</span></div>
            <div class="lab dt" style="position:absolute;left:26px;bottom:24px;right:22px;font-size:13px;">${this.escapeHtml(merchantsCountFact.formatted)} ${entityPlural} · ต่อเนื่องสูงสุด ${this.escapeHtml(streakDaysFact.formatted)} วัน</div>
          </div>

          <div class="blk ia" data-ax="b" data-testid="coffee-block-top-cafe" style="position:absolute;left:1500px;top:76px;width:356px;height:348px;background:var(--bone);color:var(--ink);transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:26px;top:22px;right:22px;display:flex;justify-content:space-between;align-items:center;">
              <span>${blkTopTitle}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(topSpendFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:12px;font-weight:600;padding:4px 8px;border:1px solid #111;cursor:pointer;">ใบเสร็จ (${topSpendFact.txn_ids.length})</button>
            </div>
            <div class="num tx" style="position:absolute;left:22px;bottom:84px;font-size:128px;"><span class="od" data-v="${this.escapeHtml(topVisitsNum.rawDigits)}">${this.escapeHtml(topVisitsNum.rawDigits)}</span></div>
            <div class="lab dt" style="position:absolute;left:26px;bottom:24px;right:22px;font-size:13px;">${countNounCap} · ${totalSpendSuffixCap} ${this.escapeHtml(toDisp(topSpendFact.formatted))}</div>
          </div>

          <div class="blk ia" data-ax="b" data-testid="coffee-block-second-cafe" style="position:absolute;left:1128px;top:448px;width:356px;height:356px;background:#FF5C9D;color:var(--ink);transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:26px;top:22px;right:22px;display:flex;justify-content:space-between;align-items:center;">
              <span>${blkSecondTitle}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(secondSpendFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:12px;font-weight:600;padding:4px 8px;border:1px solid #111;cursor:pointer;">ใบเสร็จ (${secondSpendFact.txn_ids.length})</button>
            </div>
            <div class="num tx" style="position:absolute;left:22px;bottom:84px;font-size:128px;"><span class="od" data-v="${this.escapeHtml(secondVisitsNum.rawDigits)}">${this.escapeHtml(secondVisitsNum.rawDigits)}</span></div>
            <div class="lab dt" style="position:absolute;left:26px;bottom:24px;right:22px;font-size:13px;">${countNounCap} · ${spendSuffixCap} ${this.escapeHtml(toDisp(secondSpendFact.formatted))}${isSam ? ' (ยอดจ่ายสูงกว่า!)' : ''}</div>
          </div>

          <div class="blk ia" data-ax="b" data-testid="coffee-block-total-spend" style="position:absolute;left:1500px;top:448px;width:356px;height:356px;background:var(--c2);color:var(--ink);transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:26px;top:22px;right:22px;display:flex;justify-content:space-between;align-items:center;">
              <span>${blkTotalSpendTitle}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(totalSpendFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:12px;font-weight:600;padding:4px 8px;border:1px solid #111;cursor:pointer;">ใบเสร็จ (${totalSpendFact.txn_ids.length})</button>
            </div>
            <div class="num tx" style="position:absolute;left:22px;bottom:84px;font-size:104px;">${totalSpendNum.hasDollar ? `<sup>${currencySup}</sup>` : ''}<span class="od" data-v="${this.escapeHtml(totalSpendNum.rawDigits)}">${this.escapeHtml(totalSpendNum.rawDigits)}</span></div>
            <div class="lab dt" style="position:absolute;left:26px;bottom:24px;right:22px;font-size:13px;">รวมทั้งหมด ${this.escapeHtml(merchantsCountFact.formatted)} ${entityPlural}</div>
          </div>

          <div class="blk ia" data-ax="b" data-testid="coffee-block-twist" style="position:absolute;left:1128px;top:824px;width:728px;height:180px;background:var(--lav);color:var(--ink);transform-origin:50% 100%;pointer-events:auto;">
            <div class="lab tx" style="position:absolute;left:28px;top:20px;right:28px;display:flex;justify-content:space-between;align-items:center;">
              <span>${isSam ? 'จุดหักมุมสำคัญ · ความถี่ ปะทะ ยอดจ่ายต่อบิล' : 'ความถี่คู่สัญญา · จำนวนรายการเทียบขนาดบิล'}</span>
              <button type="button" class="receipt-trigger" data-fact-id="${this.escapeHtml(streakDaysFact.id)}" style="font-family:'Sarabun',sans-serif;font-size:12px;font-weight:600;padding:5px 10px;background:#111111;color:#FDF0F4;cursor:pointer;">ใบเสร็จสถิติต่อเนื่อง (${streakDaysFact.txn_ids.length}) →</button>
            </div>
            <div class="tx" style="position:absolute;left:28px;top:60px;right:28px;display:flex;justify-content:space-between;align-items:baseline;">
              <div style="font-size:14pt;font-weight:400;max-width:500px;line-height:1.4;">
                ${twistBodyHtml}
              </div>
              <div class="lab" style="position:static;font-size:12px;text-align:right;">
                ต่อเนื่องสูงสุด<br><b style="font-size:20px;">${this.escapeHtml(streakDaysFact.formatted)} วัน</b>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    initOdometers(container);

    container.querySelectorAll<HTMLButtonElement>('.receipt-trigger').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const fid = btn.dataset.factId;
        if (fid && ctx.facts.has(fid)) {
          const f = ctx.getFact(fid);
          ctx.openReceipts(`${f.label} (${toDisp(f.formatted)})`, f.txn_ids);
        } else {
          ctx.openReceipts(headlineText, ctx.chapter.txn_ids);
        }
      });
    });
  }

  private buildRivalrySvg(
    ctx: ChapterContext,
    topMerchantFact: Fact,
    topVisitsFact: Fact,
    topSpendFact: Fact,
    secondMerchantFact: Fact,
    secondVisitsFact: Fact,
    secondSpendFact: Fact,
    totalVisitsFact: Fact,
    totalSpendFact: Fact,
    merchantsCountFact: Fact,
    topWeekly: readonly number[],
    secondWeekly: readonly number[],
    otherWeekly: readonly number[],
    width: number,
    height: number,
    isSam: boolean
  ): string {
    const isB2B = Boolean(ctx.plan.business_meta);
    const totalVisitsVal = Math.max(1, Number(totalVisitsFact.value) || 163);
    const topVisitsVal = Math.max(1, Number(topVisitsFact.value) || 72);
    const secondVisitsVal = Math.max(1, Number(secondVisitsFact.value) || 41);
    const otherVisitsVal = Math.max(0, totalVisitsVal - topVisitsVal - secondVisitsVal);

    const totalSpendVal = Math.max(1, Number(totalSpendFact.value) || 226488);
    const topSpendVal = Math.max(1, Number(topSpendFact.value) || 57280);
    const secondSpendVal = Math.max(1, Number(secondSpendFact.value) || 63427);

    const barWidth = width - 16;
    const x0 = 8;

    // 1) Head-to-Head Visits Split Bar
    const vTopW = (topVisitsVal / totalVisitsVal) * barWidth;
    const vSecW = (secondVisitsVal / totalVisitsVal) * barWidth;
    const vOthW = Math.max(0, barWidth - vTopW - vSecW);

    // 2) Head-to-Head Spend Split Bar
    const sTopW = (topSpendVal / totalSpendVal) * barWidth;
    const sSecW = (secondSpendVal / totalSpendVal) * barWidth;
    const sOthW = Math.max(0, barWidth - sTopW - sSecW);

    const isCompact = height < 240;
    const barH = isCompact ? 20 : 32;
    const vBarY = isCompact ? 18 : 22;
    const sBarY = isCompact ? 62 : 90;

    // 3) 53-Week Dual-Track Matrix + 53×7 Calendar Rivalry Grid
    const matrixY = isCompact ? 102 : 162;
    const colPitch = barWidth / 53;
    const cellW = Math.max(2.5, colPitch * 0.78);

    let dualTracksSvg = '';
    const trackH = isCompact ? 14 : 26;
    const trackGap = isCompact ? 4 : 8;

    for (let w = 0; w < 53; w++) {
      const cx = x0 + w * colPitch;
      const cTop = topWeekly[w] ?? 0;
      const cSec = secondWeekly[w] ?? 0;
      const cOth = otherWeekly[w] ?? 0;

      const topFill = cTop > 0 ? '#FF85C8' : '#2F2229';
      const topOp = cTop > 0 ? Math.min(1, 0.55 + cTop * 0.22).toFixed(2) : '1';
      const secFill = cSec > 0 ? '#FF5C9D' : '#2F2229';
      const secOp = cSec > 0 ? Math.min(1, 0.55 + cSec * 0.22).toFixed(2) : '1';

      dualTracksSvg += `<rect class="rivalry-week-cell" data-track="top" x="${cx.toFixed(1)}" y="${matrixY}" width="${cellW.toFixed(1)}" height="${trackH}" fill="${topFill}" fill-opacity="${topOp}"/>`;
      dualTracksSvg += `<rect class="rivalry-week-cell" data-track="second" x="${cx.toFixed(1)}" y="${matrixY + trackH + trackGap}" width="${cellW.toFixed(1)}" height="${trackH}" fill="${secFill}" fill-opacity="${secOp}"/>`;
      if (!isCompact) {
        const othFill = cOth > 0 ? '#DDA6FF' : '#241B20';
        dualTracksSvg += `<rect class="rivalry-week-cell" data-track="other" x="${cx.toFixed(1)}" y="${matrixY + (trackH + trackGap) * 2}" width="${cellW.toFixed(1)}" height="12" fill="${othFill}"/>`;
      }
    }

    // 4) 53×7 Mini Calendar Matrix at bottom of SVG (desktop)
    let calendarMatrixSvg = '';
    if (!isCompact) {
      const calTop = matrixY + (trackH + trackGap) * 2 + 28;
      const rowPitch = 14.5;
      const dotH = 11.5;
      ctx.days.forEach((d) => {
        const x = x0 + d.week_index * colPitch;
        const y = calTop + d.weekday * rowPitch;
        const hasTop = this.topCafeDates.has(d.date);
        const hasSec = this.secondCafeDates.has(d.date);
        const hasOth = this.otherCoffeeDates.has(d.date);
        const fill = hasTop ? '#FF85C8' : hasSec ? '#FF5C9D' : hasOth ? '#DDA6FF' : '#2F2229';
        calendarMatrixSvg += `<rect class="coffee-cal-dot" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cellW.toFixed(1)}" height="${dotH}" fill="${fill}"/>`;
      });
    }

    const rawCurrency = ctx.plan.business_meta?.currency_symbol ?? '฿';
    const resolvedCurrency = rawCurrency === 'US$' || rawCurrency === '$' ? '฿' : rawCurrency;
    const toDisp = (f: string) =>
      resolvedCurrency === '฿' ? f.replace(/^(?:US\$|\$)/, '฿') : f;

    const otherEntitiesLabel = isSam ? 'ร้านอื่น ๆ' : 'คู่สัญญาอื่น';
    const totalEntitiesLabel = isSam ? 'ร้านรวม' : 'คู่สัญญารวม';
    const cadenceTitle = isSam ? 'ความถี่คู่ขนาน 53 สัปดาห์' : 'ความถี่คู่สัญญา 53 สัปดาห์';
    const truncMerch = (name: string) => {
      return name.length > 22 ? `${name.slice(0, 21)}…` : name;
    };
    const topSvgName = this.escapeHtml(truncMerch(topMerchantFact.formatted));
    const secSvgName = this.escapeHtml(truncMerch(secondMerchantFact.formatted));
    const countSuffix = isCompact ? '' : isB2B ? ' รายการ' : ' ครั้ง';

    const vTopLabelLen =
      (topSvgName.length + topVisitsFact.formatted.length + countSuffix.length + 3) *
      (isCompact ? 5.2 : 6.4);
    const vStaggerBelow = !isCompact && (vTopW < vTopLabelLen + 12 || x0 + vTopW > width - 260);
    const vSecX = vStaggerBelow
      ? Math.min(width - 220, Math.max(x0 + 140, x0 + vTopW))
      : x0 + vTopW + (isCompact ? 2 : 6);
    const vSecY = vStaggerBelow ? vBarY + barH + 13 : vBarY - 6;

    const topSpendDisp = toDisp(topSpendFact.formatted);
    const secondSpendDisp = toDisp(secondSpendFact.formatted);
    const totalSpendDisp = toDisp(totalSpendFact.formatted);

    const sTopLabelLen =
      (topSvgName.length + topSpendDisp.length + 3) * (isCompact ? 5.2 : 6.4);
    const sStaggerBelow = !isCompact && (sTopW < sTopLabelLen + 12 || x0 + sTopW > width - 290);
    const sSecX = sStaggerBelow
      ? Math.min(width - 240, Math.max(x0 + 140, x0 + sTopW))
      : x0 + sTopW + (isCompact ? 18 : 6);
    const sSecY = sStaggerBelow ? sBarY + barH + 13 : sBarY - 6;

    return `
      <svg data-testid="coffee-rivalry-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg" style="display:block;overflow:visible;">
        <!-- Track 1: Visits Split -->
        <text x="${x0}" y="${vBarY - 6}" fill="#FF85C8" font-family="Sarabun, sans-serif" font-size="${isCompact ? '9.5' : '11.5'}" font-weight="600">${topSvgName} (${this.escapeHtml(topVisitsFact.formatted)}${countSuffix})</text>
        <text x="${vSecX.toFixed(1)}" y="${vSecY}" fill="#FF5C9D" font-family="Sarabun, sans-serif" font-size="${isCompact ? '9.5' : '11.5'}" font-weight="600">${secSvgName} (${this.escapeHtml(secondVisitsFact.formatted)}${countSuffix})</text>
        ${!isCompact ? `<text x="${width - 8}" y="${vBarY - 6}" fill="#D9BAC7" font-family="Sarabun, sans-serif" font-size="11.5" text-anchor="end">${otherEntitiesLabel} (${otherVisitsVal})</text>` : ''}

        <rect class="rivalry-split-bar" data-bar="visits-top" x="${x0}" y="${vBarY}" width="${vTopW.toFixed(1)}" height="${barH}" fill="#FF85C8"/>
        <rect class="rivalry-split-bar" data-bar="visits-second" x="${(x0 + vTopW).toFixed(1)}" y="${vBarY}" width="${vSecW.toFixed(1)}" height="${barH}" fill="#FF5C9D"/>
        <rect class="rivalry-split-bar" data-bar="visits-other" x="${(x0 + vTopW + vSecW).toFixed(1)}" y="${vBarY}" width="${vOthW.toFixed(1)}" height="${barH}" fill="#5A3D4B"/>

        <!-- Track 2: Spend Split -->
        <text x="${x0}" y="${sBarY - 6}" fill="#FF85C8" font-family="Sarabun, sans-serif" font-size="${isCompact ? '9.5' : '11.5'}" font-weight="600">${topSvgName} (${this.escapeHtml(topSpendDisp)})</text>
        <text x="${sSecX.toFixed(1)}" y="${sSecY}" fill="#FF5C9D" font-family="Sarabun, sans-serif" font-size="${isCompact ? '9.5' : '11.5'}" font-weight="600">${secSvgName} (${this.escapeHtml(secondSpendDisp)}${isCompact || !isSam ? '' : ' · ยอดจ่ายสูงกว่า!'})</text>
        ${!isCompact ? `<text x="${width - 8}" y="${sBarY - 6}" fill="#DDA6FF" font-family="Sarabun, sans-serif" font-size="11.5" text-anchor="end">${this.escapeHtml(merchantsCountFact.formatted)} ${totalEntitiesLabel} (${this.escapeHtml(totalSpendDisp)})</text>` : ''}

        <rect class="rivalry-split-bar" data-bar="spend-top" x="${x0}" y="${sBarY}" width="${sTopW.toFixed(1)}" height="${barH}" fill="#FF85C8"/>
        <rect class="rivalry-split-bar" data-bar="spend-second" x="${(x0 + sTopW).toFixed(1)}" y="${sBarY}" width="${sSecW.toFixed(1)}" height="${barH}" fill="#FF5C9D"/>
        <rect class="rivalry-split-bar" data-bar="spend-other" x="${(x0 + sTopW + sSecW).toFixed(1)}" y="${sBarY}" width="${sOthW.toFixed(1)}" height="${barH}" fill="#DDA6FF"/>

        <!-- Track 3: 53-Week Dual-Track Matrix -->
        <text x="${x0}" y="${matrixY - 6}" fill="#D9BAC7" font-family="Sarabun, sans-serif" font-size="${isCompact ? '9.5' : '11'}">${cadenceTitle}${isCompact ? '' : ` (ชมพูซากุระ = ${topSvgName} · ชมพูเข้ม = ${secSvgName})`}</text>
        ${dualTracksSvg}
        ${calendarMatrixSvg}
      </svg>
    `;
  }

  public play(timeline: TimelineController): void {
    if (!this.container || !this.ctx) return;
    const tl = (timeline as PlayerTimelineController).gsapTimeline ?? gsap.timeline();
    const rm = timeline.isReducedMotion();
    const grid = this.ctx.grid;

    if (grid) {
      grid.hideAllParticles();
      const preset = this.ctx.viewport === 'phone' ? GRID_PRESETS.phone : GRID_PRESETS.mini;
      grid.setGridGeometry(preset, { dur: rm ? 0 : 0.45, instant: rm });
      const solarRgb = RGB_PALETTE.c1;
      const emberRgb = hexToRgb('#FF5C9D');
      const lavRgb = RGB_PALETTE.lav;

      grid.days.forEach((v) => {
        if (this.topCafeDates.has(v.day.date)) {
          grid.tweenColor(v, solarRgb, 0.25, 0.04);
          grid.popVisual(v, 0.42, 0.04);
        } else if (this.secondCafeDates.has(v.day.date)) {
          grid.tweenColor(v, emberRgb, 0.25, 0.06);
          grid.popVisual(v, 0.46, 0.06);
        } else if (this.otherCoffeeDates.has(v.day.date)) {
          grid.tweenColor(v, lavRgb, 0.25, 0.08);
        } else {
          grid.tweenColor(v, RGB_PALETTE.dim, 0.25);
        }
      });
    }

    enterStageGroup(this.container, tl, 0, rm);

    if (!rm) {
      const splitBars = Array.from(
        this.container.querySelectorAll<SVGRectElement>('.rivalry-split-bar')
      );
      if (splitBars.length > 0) {
        tl.fromTo(
          splitBars,
          { scaleX: 0, transformOrigin: '0% 50%' },
          { scaleX: 1, duration: 0.48, stagger: 0.05, ease: 'power3.out' },
          0.32
        );
      }
    }

    timeline.logEvent('bespoke.coffee.play', {
      topDays: this.topCafeDates.size,
      secondDays: this.secondCafeDates.size,
      viewport: this.ctx.viewport,
    });
  }

  public explore(): void {
    this.ctx?.openExplore(this.ctx.chapter.params.focus_category ?? 'coffee');
  }

  public unmount(): void {
    if (this.ctx?.grid) {
      this.ctx.grid.resetToBaseColors(true);
    }
    if (this.container) {
      this.container.innerHTML = '';
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

export function createCoffeeChapter(): ChapterModule {
  return new CoffeeChapter();
}
