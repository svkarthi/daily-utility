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
    regex: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i,
  },
  {
    category: 'account',
    label: 'Card / Account #',
    // 13-19 digit cards (4-4-4-4 etc.) or 11-19 digit standalone bank accounts (excluding plain 12-digit IDs)
    regex: /(?<![A-Za-z0-9-])(?:\d{4}[\s-]){3}\d{1,4}(?![A-Za-z0-9-])|(?<![A-Za-z0-9])\d{13,19}(?![A-Za-z0-9])|(?<![A-Za-z0-9])\d{11}(?![A-Za-z0-9])/,
  },
  {
    category: 'aadhaar',
    label: '12-Digit ID',
    regex: /(?<![A-Za-z0-9-])\d{4}[\s-]\d{4}[\s-]\d{4}(?![\s-]?\d)|(?<![A-Za-z0-9])\d{12}(?![A-Za-z0-9])/,
  },
  {
    category: 'phone',
    label: 'Phone',
    regex: /(?<![A-Za-z0-9-])(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}|\d{5}[\s.-]\d{5}|\d{3,4}[\s.-]\d{3}[\s.-]\d{3,4}|\d{10})(?![A-Za-z0-9])/,
  },
  {
    category: 'dob',
    label: 'Date / DOB',
    regex: /\b(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})\b/,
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

    const matchedCategories = new Set<PiiCategory>();
    const pushCandidate = (category: PiiCategory, label: string) => {
      if (matchedCategories.has(category)) return;
      matchedCategories.add(category);
      const padX = 0.006;
      const padY = 0.004;
      const x = Math.max(0, box.x - padX);
      const y = Math.max(0, box.y - padY);
      results.push({
        id: `pii_${idx}_${category}`,
        category,
        label,
        text,
        x,
        y,
        width: Math.min(1 - x, Math.max(0.03, box.width + padX * 2)),
        height: Math.min(1 - y, Math.max(0.02, box.height + padY * 2)),
      });
    };

    for (const rule of PII_RULES) {
      const m = rule.regex.exec(text);
      if (!m) continue;
      const tokenDigits = m[0].replace(/\D/g, '').length;
      if (rule.category === 'account' && tokenDigits < 11) {
        continue;
      }
      if (rule.category === 'phone' && (tokenDigits < 10 || tokenDigits > 15)) {
        continue;
      }
      // Avoid double-flagging a 12-digit ID or 16-digit card as a 10-digit phone number
      if (
        rule.category === 'phone' &&
        (matchedCategories.has('aadhaar') || matchedCategories.has('account'))
      ) {
        const stripped = text
          .replace(/(?<![A-Za-z0-9-])(?:\d{4}[\s-]){2,3}\d{1,4}(?![A-Za-z0-9-])|(?<![A-Za-z0-9])\d{11,19}(?![A-Za-z0-9])/g, ' ');
        const phoneRetry = rule.regex.exec(stripped);
        if (!phoneRetry) continue;
        const retryDigits = phoneRetry[0].replace(/\D/g, '').length;
        if (retryDigits < 10 || retryDigits > 15) continue;
      }
      pushCandidate(rule.category, rule.label);
    }

    if (cleanedKeywords.length > 0) {
      const lower = text.toLowerCase();
      const kw = cleanedKeywords.find((k) => lower.includes(k));
      if (kw) {
        pushCandidate('keyword', `Keyword: ${kw}`);
      }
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
