// ============================================
// Phone Number Extraction - PRIMARY KEY MODULE
// ============================================
// This is the MOST CRITICAL module.
// Phone numbers are the primary key for linking interactions.

import { PhoneNumber } from "../types";

/**
 * Extract phone numbers from content with source-specific confidence scoring
 */
export function extractPhoneNumbers(
  content: string,
  source: 'audio' | 'ocr_8x8' | 'ocr_commerce' | 'ocr_leads'
): PhoneNumber[] {
  const phones: PhoneNumber[] = [];

  // Standard US phone patterns
  const standardPatterns = [
    // (555) 123-4567
    /\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g,
    // +1 555 123 4567
    /\+1[-.\s]?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g,
  ];

  // Source-specific patterns
  if (source === 'audio') {
    // Spoken patterns for audio transcripts
    phones.push(...extractSpokenPhoneNumbers(content));
  }

  if (source === 'ocr_8x8') {
    // 8x8-specific UI patterns
    phones.push(...extract8x8PhoneNumbers(content));
  }

  if (source === 'ocr_commerce' || source === 'ocr_leads') {
    // Commerce/Leads app form field patterns
    phones.push(...extractFormFieldPhoneNumbers(content, source));
  }

  // General patterns (all sources)
  for (const pattern of standardPatterns) {
    const matches = content.matchAll(pattern);

    for (const match of matches) {
      const raw = match[0];
      const normalized = normalizePhone(raw);

      if (isValidPhone(normalized)) {
        // Confidence based on source
        const confidence = getBaseConfidence(source);

        phones.push({
          raw,
          normalized,
          source,
          confidence,
          context: getContext(content, match.index || 0)
        });
      }
    }
  }

  return deduplicatePhones(phones);
}

/**
 * Extract phone numbers from spoken content in audio transcripts
 */
function extractSpokenPhoneNumbers(content: string): PhoneNumber[] {
  const phones: PhoneNumber[] = [];

  const spokenPatterns = [
    // "my number is..."
    /(?:my\s+(?:phone\s+)?number\s+is|number\s+is)\s*([+\d\s\-().]+)/gi,
    // "call me at..."
    /(?:call\s+me\s+at|call\s+at)\s*([+\d\s\-().]+)/gi,
    // "text me at..."
    /(?:text\s+me\s+at|text\s+at)\s*([+\d\s\-().]+)/gi,
    // "reach me at..."
    /(?:reach\s+me\s+at|reach\s+at|contact\s+me\s+at)\s*([+\d\s\-().]+)/gi,
    // "best number is..."
    /(?:best\s+number\s+(?:is|to\s+reach))\s*([+\d\s\-().]+)/gi,
    // "you can reach me at..."
    /(?:you\s+can\s+(?:reach|call|text)\s+me\s+at)\s*([+\d\s\-().]+)/gi,
  ];

  for (const pattern of spokenPatterns) {
    const matches = content.matchAll(pattern);

    for (const match of matches) {
      const raw = match[1] || match[0];
      const normalized = normalizePhone(raw);

      if (isValidPhone(normalized)) {
        phones.push({
          raw,
          normalized,
          source: 'audio',
          confidence: 70,  // Audio transcription is less reliable
          context: match[0]
        });
      }
    }
  }

  return phones;
}

/**
 * Extract phone numbers from 8x8 app UI elements
 */
function extract8x8PhoneNumbers(content: string): PhoneNumber[] {
  const phones: PhoneNumber[] = [];

  // 8x8 UI patterns - phone appears in specific locations
  const uiPatterns = [
    /Contact:\s*([+\d\s\-().]+)/i,
    /To:\s*([+\d\s\-().]+)/i,
    /From:\s*([+\d\s\-().]+)/i,
    /Phone:\s*([+\d\s\-().]+)/i,
    /Mobile:\s*([+\d\s\-().]+)/i,
    /Number:\s*([+\d\s\-().]+)/i,
  ];

  for (const pattern of uiPatterns) {
    const match = content.match(pattern);
    if (match && match[1]) {
      const normalized = normalizePhone(match[1]);

      if (isValidPhone(normalized)) {
        phones.push({
          raw: match[1],
          normalized,
          source: 'ocr_8x8',
          confidence: 95,  // High confidence from structured UI field
          context: match[0]
        });
      }
    }
  }

  return phones;
}

/**
 * Extract phone numbers from Commerce/Leads app form fields
 */
function extractFormFieldPhoneNumbers(
  content: string,
  source: 'ocr_commerce' | 'ocr_leads'
): PhoneNumber[] {
  const phones: PhoneNumber[] = [];

  // Form field patterns
  const fieldPatterns = [
    /Phone:\s*([+\d\s\-().]+)/i,
    /Mobile:\s*([+\d\s\-().]+)/i,
    /Cell:\s*([+\d\s\-().]+)/i,
    /Contact:\s*([+\d\s\-().]+)/i,
    /Client\s+Phone:\s*([+\d\s\-().]+)/i,
    /Primary\s+Phone:\s*([+\d\s\-().]+)/i,
    /Home:\s*([+\d\s\-().]+)/i,
    /Work:\s*([+\d\s\-().]+)/i,
  ];

  for (const pattern of fieldPatterns) {
    const match = content.match(pattern);
    if (match && match[1]) {
      const normalized = normalizePhone(match[1]);

      if (isValidPhone(normalized)) {
        phones.push({
          raw: match[1],
          normalized,
          source,
          confidence: 90,  // High confidence from form field
          context: match[0]
        });
      }
    }
  }

  return phones;
}

/**
 * Normalize phone number to 10 digits
 */
export function normalizePhone(raw: string): string {
  // Remove all non-digits
  let digits = raw.replace(/\D/g, '');

  // Remove leading 1 (US country code)
  if (digits.length === 11 && digits.startsWith('1')) {
    digits = digits.substring(1);
  }

  return digits;
}

/**
 * Validate phone number
 */
export function isValidPhone(normalized: string): boolean {
  // Must be 10 digits
  if (normalized.length !== 10) return false;

  // Not all same digit (e.g., 1111111111)
  if (/^(\d)\1{9}$/.test(normalized)) return false;

  // Must start with valid area code (not 0 or 1)
  if (normalized[0] === '0' || normalized[0] === '1') return false;

  // Not a common test/fake number pattern
  const fakePatterns = ['5551234567', '1234567890', '0000000000'];
  if (fakePatterns.includes(normalized)) return false;

  return true;
}

/**
 * Get base confidence score by source
 */
function getBaseConfidence(source: 'audio' | 'ocr_8x8' | 'ocr_commerce' | 'ocr_leads'): number {
  switch (source) {
    case 'ocr_8x8':
      return 95;  // 8x8 UI shows phone very clearly
    case 'ocr_commerce':
      return 90;  // Commerce form fields
    case 'ocr_leads':
      return 90;  // Leads form fields
    case 'audio':
      return 65;  // Audio transcription less reliable
    default:
      return 50;
  }
}

/**
 * Get context around a match for debugging
 */
function getContext(content: string, index: number): string {
  const start = Math.max(0, index - 30);
  const end = Math.min(content.length, index + 50);
  return content.substring(start, end).replace(/\s+/g, ' ').trim();
}

/**
 * Deduplicate phones, keeping highest confidence for each number
 */
function deduplicatePhones(phones: PhoneNumber[]): PhoneNumber[] {
  const unique = new Map<string, PhoneNumber>();

  for (const phone of phones) {
    const existing = unique.get(phone.normalized);

    if (!existing || phone.confidence > existing.confidence) {
      unique.set(phone.normalized, phone);
    }
  }

  return Array.from(unique.values());
}

/**
 * Select the primary phone number from a list
 */
export function selectPrimaryPhone(phones: PhoneNumber[]): string | null {
  if (phones.length === 0) return null;

  // Deduplicate first
  const unique = deduplicatePhones(phones);

  // Sort by confidence (descending)
  unique.sort((a, b) => b.confidence - a.confidence);

  return unique[0].normalized;
}

/**
 * Format phone for display
 */
export function formatPhoneForDisplay(normalized: string): string {
  if (!normalized || normalized.length !== 10) return normalized;

  return `(${normalized.substring(0, 3)}) ${normalized.substring(3, 6)}-${normalized.substring(6)}`;
}
