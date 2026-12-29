import { describe, expect, it } from 'vitest';
import { FinancialEvidenceRegistry, validateChatFinancialClaims } from '../src/services/chat/financial-evidence';

describe('chat financial evidence', () => {
  it('creates deterministic scoped evidence and accepts a known reference', () => {
    const a = new FinancialEvidenceRegistry('11111111-1111-4111-8111-111111111111', 'u', 'c');
    const b = new FinancialEvidenceRegistry('11111111-1111-4111-8111-111111111111', 'u', 'c');
    const one = a.add('getSavingsSummary', { reportingPeriod: { period: 'this_month' }, netSavings: '10.00' });
    const two = b.add('getSavingsSummary', { reportingPeriod: { period: 'this_month' }, netSavings: '10.00' });
    expect(one[0]?.id).toBe(two[0]?.id);
    expect(() => validateChatFinancialClaims(`[evidence:${one[0]!.id}]`, a)).not.toThrow();
  });
  it('rejects unsupported personalized numeric claims and unknown references', () => {
    const registry = new FinancialEvidenceRegistry('11111111-1111-4111-8111-111111111111', 'u', 'c');
    expect(() => validateChatFinancialClaims('Your savings are ₹1000', registry)).toThrow();
    expect(() => validateChatFinancialClaims('[evidence:chat.missing]', registry)).toThrow();
  });
});
