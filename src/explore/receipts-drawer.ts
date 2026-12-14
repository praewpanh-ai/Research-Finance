import gsap from 'gsap';
import type { Transaction } from '../../contracts/index.js';
import { formatMoneyMinor } from '../../contracts/index.js';
import { CATEGORY_COLORS } from '../grid/interactive-grid.js';

export interface ReceiptsSummary {
  transactions: Transaction[];
  count: number;
  totalOutMinor: number;
  totalInMinor: number;
  formattedTotalOut: string;
  formattedTotalIn: string;
}

/**
 * Pure deterministic filter returning transactions matching `txnIds` in deterministic order.
 */
export function filterTransactionsByIds(
  allTransactions: readonly Transaction[],
  txnIds: readonly string[]
): Transaction[] {
  if (txnIds.length === 0) return [];
  const byId = new Map<string, Transaction>();
  for (const t of allTransactions) {
    byId.set(t.id, t);
  }
  const seen = new Set<string>();
  const matched: Transaction[] = [];
  for (const id of txnIds) {
    if (seen.has(id)) continue;
    const t = byId.get(id);
    if (t) {
      seen.add(id);
      matched.push(t);
    }
  }
  return matched;
}

/**
 * Pure deterministic summary of a receipt transaction list.
 */
export function summarizeReceipts(transactions: readonly Transaction[]): ReceiptsSummary {
  let totalOutMinor = 0;
  let totalInMinor = 0;
  for (const t of transactions) {
    if (t.direction === 'out') {
      totalOutMinor += t.amount_minor;
    } else {
      totalInMinor += t.amount_minor;
    }
  }
  return {
    transactions: [...transactions],
    count: transactions.length,
    totalOutMinor,
    totalInMinor,
    formattedTotalOut: formatMoneyMinor(totalOutMinor, { showCents: true }),
    formattedTotalIn: formatMoneyMinor(totalInMinor, { showCents: true }),
  };
}

export class ReceiptsDrawer {
  public readonly backdropEl: HTMLElement;
  public readonly drawerEl: HTMLElement;
  private allTransactions: readonly Transaction[];
  public currencySymbol = '฿';
  private currentTitle = '';
  private currentTxns: Transaction[] = [];
  private sortMode: 'date' | 'amount' = 'amount';
  private searchQuery = '';
  private openState = false;
  public reducedMotion = false;
  private readonly onLogEvent?: (
    type: string,
    value?: Record<string, unknown> | string | number
  ) => void;

  constructor(
    parentContainer: HTMLElement,
    allTransactions: readonly Transaction[],
    onLogEvent?: (type: string, value?: Record<string, unknown> | string | number) => void
  ) {
    this.allTransactions = allTransactions;
    this.onLogEvent = onLogEvent;

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'receipts-backdrop';
    this.backdropEl.dataset.testid = 'receipts-backdrop';
    this.backdropEl.style.cssText =
      'position:fixed;inset:0;background:rgba(17,17,17,0.62);z-index:80;visibility:hidden;opacity:0;display:flex;justify-content:flex-end;';

    this.drawerEl = document.createElement('aside');
    this.drawerEl.id = 'receipts-drawer';
    this.drawerEl.dataset.testid = 'receipts-drawer';
    this.drawerEl.setAttribute('role', 'dialog');
    this.drawerEl.setAttribute('aria-label', 'รายการใบเสร็จ');
    this.drawerEl.style.cssText =
      'width:min(580px, 100vw);height:100%;background:var(--bone, #FDF0F4);color:var(--ink, #111111);border-left:2px solid var(--ink, #111111);display:flex;flex-direction:column;transform:translateX(100%);font-family:"Sarabun",system-ui,sans-serif;font-size:14pt;';

    this.backdropEl.appendChild(this.drawerEl);
    parentContainer.appendChild(this.backdropEl);

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) {
        this.close();
      }
    });
  }

  public setTransactions(transactions: readonly Transaction[], currencySymbol?: string): void {
    this.allTransactions = transactions;
    this.currencySymbol = currencySymbol ?? '฿';
    if (this.openState) {
      this.currentTxns = filterTransactionsByIds(
        this.allTransactions,
        this.currentTxns.map((t) => t.id)
      );
      this.render();
    }
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(title: string, txnIds: readonly string[]): void {
    this.currentTitle = title;
    this.currentTxns = filterTransactionsByIds(this.allTransactions, txnIds);
    this.searchQuery = '';
    this.openState = true;
    this.render();

    gsap.killTweensOf([this.backdropEl, this.drawerEl]);
    if (this.reducedMotion) {
      gsap.set(this.backdropEl, { autoAlpha: 1 });
      gsap.set(this.drawerEl, { xPercent: 0, x: 0 });
    } else {
      gsap.to(this.backdropEl, { autoAlpha: 1, duration: 0.2, ease: 'power2.out' });
      gsap.fromTo(this.drawerEl, { x: '100%' }, { x: '0%', duration: 0.36, ease: 'power3.out' });
    }

    this.onLogEvent?.('receipts.open', {
      title,
      count: this.currentTxns.length,
    });
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    gsap.killTweensOf([this.backdropEl, this.drawerEl]);
    if (this.reducedMotion) {
      gsap.set(this.backdropEl, { autoAlpha: 0 });
    } else {
      gsap.to(this.drawerEl, { x: '100%', duration: 0.26, ease: 'power3.in' });
      gsap.to(this.backdropEl, { autoAlpha: 0, duration: 0.26, ease: 'power2.in' });
    }
    this.onLogEvent?.('receipts.close', this.currentTitle);
  }

  private render(): void {
    const summary = summarizeReceipts(this.currentTxns);
    const outAmount = summary.formattedTotalOut.replace(/^(?:US\$|฿|\$)/, '');
    const inAmount = summary.formattedTotalIn.replace(/^(?:US\$|฿|\$)/, '');
    const primaryTotalStr =
      summary.totalOutMinor > 0 || summary.totalInMinor === 0
        ? `${this.currencySymbol}${outAmount}`
        : `+${this.currencySymbol}${inAmount}`;

    this.drawerEl.innerHTML = `
      <div style="padding:24px 28px 18px;border-bottom:2px solid #111;background:#FF85C8;color:#111">
        <div style="display:flex;justify-content:space-between;align-items:center;font-family:'Sarabun',system-ui,sans-serif;font-size:14pt;font-weight:600;">
          <span>รายการบัญชี · ตรวจสอบย้อนหลังได้</span>
          <button type="button" data-action="close-receipts" data-testid="close-receipts-btn" style="font-family:'Sarabun',system-ui,sans-serif;font-size:14pt;font-weight:600;padding:6px 14px;border:1.5px solid #111;background:#111;color:#FDF0F4;cursor:pointer;">ปิด [ESC]</button>
        </div>
        <h2 style="font-size:28px;font-weight:500;line-height:1.25;margin-top:12px">${this.escapeHtml(this.currentTitle)}</h2>
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:14px;font-family:'Sarabun',system-ui,sans-serif;font-size:14pt;">
          <span><b>${summary.count}</b> รายการ</span>
          <span style="font-size:24px;font-weight:600">${this.escapeHtml(primaryTotalStr)}</span>
        </div>
      </div>
      <div style="padding:14px 28px;border-bottom:1.5px solid #111;display:flex;gap:10px;align-items:center;background:#F7E1EA">
        <input type="search" id="receipts-search" placeholder="ค้นหาร้านค้า, หมวดหมู่, วันที่, รหัส…" value="${this.escapeHtml(this.searchQuery)}" style="flex:1;padding:8px 12px;border:1.5px solid #111;background:#FDF0F4;font-family:'Sarabun',system-ui,sans-serif;font-size:14pt;color:#111;outline:none;" />
        <button type="button" data-sort="amount" style="font-family:'Sarabun',system-ui,sans-serif;font-size:14pt;padding:8px 12px;border:1.5px solid #111;background:${this.sortMode === 'amount' ? '#111' : 'transparent'};color:${this.sortMode === 'amount' ? '#FDF0F4' : '#111'};cursor:pointer;white-space:nowrap;">ยอดเงิน ↓</button>
        <button type="button" data-sort="date" style="font-family:'Sarabun',system-ui,sans-serif;font-size:14pt;padding:8px 12px;border:1.5px solid #111;background:${this.sortMode === 'date' ? '#111' : 'transparent'};color:${this.sortMode === 'date' ? '#FDF0F4' : '#111'};cursor:pointer;white-space:nowrap;">วันที่ ↓</button>
      </div>
      <div id="receipts-list" data-testid="receipts-list" style="flex:1;overflow-y:auto;padding:12px 28px 28px"></div>
    `;

    const closeBtn = this.drawerEl.querySelector('[data-action="close-receipts"]');
    closeBtn?.addEventListener('click', () => this.close());

    const searchInput = this.drawerEl.querySelector<HTMLInputElement>('#receipts-search');
    searchInput?.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      this.renderListOnly();
    });

    const sortBtns = this.drawerEl.querySelectorAll<HTMLButtonElement>('[data-sort]');
    sortBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sortMode = (btn.dataset.sort as 'date' | 'amount') || 'amount';
        this.render();
      });
    });

    this.renderListOnly();
  }

  private renderListOnly(): void {
    const listEl = this.drawerEl.querySelector<HTMLElement>('#receipts-list');
    if (!listEl) return;

    const q = this.searchQuery.trim().toLowerCase();
    const filtered = this.currentTxns.filter((t) => {
      if (!q) return true;
      return (
        t.merchant.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.category_label?.toLowerCase().includes(q) ?? false) ||
        t.date.includes(q) ||
        t.id.toLowerCase().includes(q)
      );
    });

    filtered.sort((a, b) => {
      if (this.sortMode === 'amount') {
        return b.amount_minor - a.amount_minor || a.date.localeCompare(b.date);
      }
      return b.date.localeCompare(a.date) || b.amount_minor - a.amount_minor;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div style="padding:32px 0;font-family:'Sarabun',system-ui,sans-serif;font-size:14pt;opacity:0.65;text-align:center">ไม่พบรายการที่ตรงกัน</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((t) => {
        const swatch = CATEGORY_COLORS[t.category] ?? '#FF85C8';
        const amtFormatted = formatMoneyMinor(t.amount_minor, { showCents: true, prefix: '' });
        const prefix = t.direction === 'in' ? '+' : '';
        const catDisplay = t.category_label ?? t.category;
        return `
          <div class="receipt-item" data-txn-id="${this.escapeHtml(t.id)}" style="display:flex;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid #D9BAC7;font-family:'Sarabun',system-ui,sans-serif;font-size:14pt;">
            <span style="width:10px;height:10px;background:${swatch};outline:1px solid #111;flex:none"></span>
            <div style="flex:1;min-width:0">
              <div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap">
                <strong style="font-weight:600;color:#111;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.escapeHtml(t.merchant)}</strong>
                <span style="font-size:14pt;padding:1px 8px;border:1px solid #111;background:#F7E1EA">${this.escapeHtml(catDisplay)}</span>
                ${t.is_refund ? '<span style="font-size:14pt;padding:1px 6px;background:#FFC2E6;color:#111">คืนเงิน</span>' : ''}
              </div>
              <div style="font-size:14pt;color:#5A3D4B;margin-top:3px;display:flex;gap:12px">
                <span>${this.escapeHtml(t.date)}</span>
                <span>รหัส: ${this.escapeHtml(t.id)}</span>
              </div>
            </div>
            <div style="font-weight:600;font-size:14pt;white-space:nowrap">${prefix}${this.escapeHtml(this.currencySymbol)}${amtFormatted}</div>
          </div>
        `;
      })
      .join('');
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
