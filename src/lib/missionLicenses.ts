import { Timestamp } from 'firebase/firestore';
import type { PrintableReport } from './pdfReport';
import { localDateTime } from './adminData';
import { formatCurrencyRM } from './exportUtils';

export interface MissionLicense {
  missionId: string; plan: 'standard' | 'premium'; status: 'trial' | 'active' | 'expired' | 'cancelled';
  billingCycle: 'monthly' | 'annual'; churchCountAtBilling: number; monthlyAmount: number; currency: string;
  setupFee: number; setupFeePaid: boolean; billingEmail: string; startDate: string; expiresAt: string; notes: string;
  sourceData: Record<string, unknown> | null;
}
const day = (v: unknown) => localDateTime(v).slice(0, 10);
export function readMissionLicense(missionId: string, raw: Record<string, unknown> | null): MissionLicense {
  return { missionId, plan: raw?.plan === 'premium' ? 'premium' : 'standard', status: ['active', 'expired', 'cancelled'].includes(String(raw?.status)) ? raw!.status as MissionLicense['status'] : 'trial',
    billingCycle: raw?.billingCycle === 'annual' ? 'annual' : 'monthly', churchCountAtBilling: Number(raw?.churchCountAtBilling) || 0,
    monthlyAmount: Number(raw?.monthlyAmount) || 0, setupFee: Number(raw?.setupFee) || 0, setupFeePaid: raw?.setupFeePaid === true,
    currency: String(raw?.currency || 'MYR'), billingEmail: String(raw?.billingEmail || ''), startDate: day(raw?.startDate), expiresAt: day(raw?.expiresAt), notes: String(raw?.notes || ''), sourceData: raw };
}
export function suggestedLicenseAmount(plan: MissionLicense['plan'], churches: number, cycle: MissionLicense['billingCycle']) {
  const monthly = Math.min(plan === 'premium' ? 1400 : 800, Math.max(plan === 'premium' ? 250 : 150, churches * (plan === 'premium' ? 5 : 3)));
  return Math.round(monthly * (cycle === 'annual' ? 12 * .85 : 1) * 100) / 100;
}
export const suggestedSetupFee = (churches: number) => churches < 20 ? 1500 : 4000;
export function licenseFields(license: MissionLicense, actor: string) {
  if (![license.monthlyAmount, license.setupFee].every(n => Number.isFinite(n) && n >= 0 && n <= 10000000)) throw new Error('Amounts must be finite, non-negative values below RM 10,000,000.');
  if (license.currency !== 'MYR') throw new Error('This editor supports MYR. Preserve the existing currency and ask the operator to review this record.');
  if (license.billingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(license.billingEmail)) throw new Error('Enter a valid billing email.');
  if (license.startDate && license.expiresAt && license.expiresAt < license.startDate) throw new Error('Expiry must be on or after the start date.');
  return { plan: license.plan, status: license.status, billingCycle: license.billingCycle, churchCountAtBilling: license.churchCountAtBilling,
    monthlyAmount: Math.round(license.monthlyAmount * 100) / 100, currency: license.currency, setupFee: Math.round(license.setupFee * 100) / 100, setupFeePaid: license.setupFeePaid,
    billingEmail: license.billingEmail.trim(), notes: license.notes.trim(), startDate: license.startDate ? day(license.sourceData?.startDate) === license.startDate ? license.sourceData!.startDate : Timestamp.fromDate(new Date(`${license.startDate}T00:00:00`)) : null,
    expiresAt: license.expiresAt ? day(license.sourceData?.expiresAt) === license.expiresAt ? license.sourceData!.expiresAt : Timestamp.fromDate(new Date(`${license.expiresAt}T23:59:59`)) : null, updatedBy: actor };
}
export function licenseInvoice(name: string, license: MissionLicense, issued = new Date()): PrintableReport {
  const date = issued.toISOString().slice(0, 10), number = `INV-${license.missionId.slice(0, 6).toUpperCase()}-${date.replaceAll('-', '')}`;
  const setup = license.setupFeePaid ? 0 : license.setupFee;
  return { title: 'Mission License Invoice', subtitle: name, filename: number,
    metadata: [['Invoice', number], ['Issued', date], ['Mission', name], ['Billing contact', license.billingEmail || 'Not supplied'], ['Currency', license.currency], ['Billing cycle', license.billingCycle]],
    sections: [{ title: 'Charges', columns: ['Description', 'Amount (MYR)'], rows: [
      [`${license.plan === 'premium' ? 'Premium' : 'Standard'} license · one ${license.billingCycle === 'annual' ? 'annual' : 'monthly'} cycle`, formatCurrencyRM(license.monthlyAmount)],
      ...(setup > 0 ? [['One-time setup fee (unpaid)', formatCurrencyRM(setup)]] : []), ['Total due', formatCurrencyRM(license.monthlyAmount + setup)]] },
      { title: 'Payment information', text: 'Payment details must be confirmed with the operator. This document records the selected billing cycle; it does not collect payment, send email, or confirm a payment has been received.' },
      ...(license.notes ? [{ title: 'Notes', text: license.notes }] : [])] };
}
