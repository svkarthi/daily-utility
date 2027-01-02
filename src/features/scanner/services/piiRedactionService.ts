import type { OcrTextBox, PageAnnotation } from '../types';

export type PiiCategory =
  | 'email'
  | 'phone'
  | 'pan'
  | 'aadhaar'
  | 'account'
  | 'dob'
  | 'keyword';

export type PiiCandidate = {
  id: string;
  category: PiiCategory;
  label: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

const PII_RULES: { category: Exclude<PiiCategory, 'keyword'>; label: string; regex: RegExp }[] = [
  {
    category: 'email',
    label: 'Email',
    regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  },
  {
    category: 'pan',
    label: 'PAN / Tax ID',
    regex: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/,
  },
  {
    category: 'aadhaar',
    label: '12-Digit ID',
    regex: /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b|\b\d{12}\b/,
  },
  {
    category: 'account',
    label: 'Card / Account #',
    regex: /\b(?:\d{4}[\s-]?){3,4}\d{0,4}\b/,
  },
  {
    category: 'phone',
    label: 'Phone',
    regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}|\d{5}[\s.-]?\d{5})\b/,
  },
  {
    category: 'dob',
    label: 'Date / DOB',
    regex: /\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2}[/-]\d{1,2})\b/,
  },
];

/**
 * Matches on-device OCR text boxes against offline PII patterns and optional custom keywords.
 */
export function detectPiiCandidates(
  boxes: OcrTextBox[],
  customKeywords: string[] = [],
): PiiCandidate[] {
  const cleanedKeywords = customKeywords
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 2);

  const results: PiiCandidate[] = [];

  boxes.forEach((box, idx) => {
    const text = box.text.trim();
    if (!text) return;

    let matchedCategory: PiiCategory | null = null;
    let matchedLabel = '';

    for (const rule of PII_RULES) {
      if (rule.regex.test(text)) {
        // Avoid classifying plain 4-digit years as phone/account
        if (rule.category === 'account' && text.replace(/\D/g, '').length < 11) {
          continue;
        }
        if (rule.category === 'phone' && text.replace(/\D/g, '').length < 10) {
          continue;
        }
        matchedCategory = rule.category;
        matchedLabel = rule.label;
        break;
      }
    }

    if (!matchedCategory && cleanedKeywords.length > 0) {
      const lower = text.toLowerCase();
      const kw = cleanedKeywords.find((k) => lower.includes(k));
      if (kw) {
        matchedCategory = 'keyword';
        matchedLabel = `Keyword: ${kw}`;
      }
    }

    if (matchedCategory) {
      const padX = 0.006;
      const padY = 0.004;
      const x = Math.max(0, box.x - padX);
      const y = Math.max(0, box.y - padY);
      results.push({
        id: `pii_${idx}_${matchedCategory}`,
        category: matchedCategory,
        label: matchedLabel,
        text,
        x,
        y,
        width: Math.min(1 - x, Math.max(0.03, box.width + padX * 2)),
        height: Math.min(1 - y, Math.max(0.02, box.height + padY * 2)),
      });
    }
  });

  return results;
}

/**
 * Converts confirmed PII candidates into standard opaque `redact` annotations
 * so they go through the existing redaction burn-in safety pipeline.
 */
export function piiCandidatesToRedactions(candidates: PiiCandidate[]): PageAnnotation[] {
  return candidates.map((c, idx) => ({
    id: `ann_pii_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    type: 'redact' as const,
    x: c.x,
    y: c.y,
    width: c.width,
    height: c.height,
  }));
}
