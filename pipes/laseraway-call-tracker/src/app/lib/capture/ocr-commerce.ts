// ============================================
// Commerce App OCR Capture Module
// Captures quote screens from Commerce app
// ============================================

import { pipe, ContentItem, OCRContent } from "@screenpipe/js";
import { CapturedInteraction } from "../types";
import { extractPhoneNumbers, selectPrimaryPhone } from "../extraction/phone";
import { extractWithAI } from "../extraction/intelligence";
import { LaserAwaySettings } from "../types";

/**
 * Capture Commerce app screen content from the specified time window
 */
export async function captureCommerce(
  startTime: Date,
  endTime: Date,
  settings?: LaserAwaySettings
): Promise<CapturedInteraction[]> {

  try {
    // Query for Commerce app via browser URL
    // Wrap URL in quotes to handle special characters in FTS5 search
    const response = await pipe.queryScreenpipe({
      contentType: "ocr",
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      browserUrl: '"commerce.laseraway.com"',
      limit: 100,
    });

    if (!response || response.data.length === 0) {
      return [];
    }

    // Deduplicate
    const uniqueItems = deduplicateOCR(response.data);

    return processCommerceResults(uniqueItems, settings);

  } catch (error) {
    console.error('Error capturing Commerce:', error);
    return [];
  }
}

/**
 * Process Commerce OCR results
 */
async function processCommerceResults(
  items: ContentItem[],
  settings?: LaserAwaySettings
): Promise<CapturedInteraction[]> {

  const interactions: CapturedInteraction[] = [];

  for (const item of items) {
    if (item.type !== "OCR") continue;

    const ocrContent = item.content as OCRContent;
    const text = ocrContent.text;

    // Skip if too short
    if (text.length < 30) continue;

    // Check if this looks like a quote or client screen
    if (!looksLikeQuoteScreen(text)) continue;

    // Extract phone from client info section
    const phoneNumbers = extractPhoneNumbers(text, 'ocr_commerce');

    // Extract quote amount directly (high priority)
    const quoteAmount = extractQuoteAmount(text);

    // Get AI extraction for other fields
    const extracted = await extractWithAI(text, 'ocr_commerce', settings);

    const interaction: CapturedInteraction = {
      id: `commerce-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: ocrContent.timestamp,
      source: 'ocr_commerce',
      phoneNumbers,
      primaryPhone: selectPrimaryPhone(phoneNumbers),
      rawContent: text,
      clientName: extracted.clientName,
      treatment: extracted.treatment,
      treatmentArea: extracted.treatmentArea,
      // Prefer directly extracted quote over AI extraction
      quoteAmount: quoteAmount || extracted.quoteAmount,
      dateQuoted: new Date().toISOString().split('T')[0],  // Today
      clinicLocation: extracted.clinicLocation,
      objections: extracted.objections,
      competitiveMentions: extracted.competitiveMentions,
      urgencyLevel: extracted.urgencyLevel,
      nextSteps: extracted.nextSteps,
      followUpDateMentioned: extracted.followUpDateMentioned,
      conversationSummary: extracted.conversationSummary,
      // Advanced analytics
      sentiment: extracted.sentiment,
      detectedIntents: extracted.detectedIntents,
      speakerMetrics: null,  // No speaker metrics for OCR
      predictiveInsights: extracted.predictiveInsights,
      leadClassification: extracted.leadClassification,
      actionItems: extracted.actionItems,
      detectedKeywords: extracted.detectedKeywords,
      // Metadata
      isClientInteraction: true,  // Commerce app is always client-related
      extractionConfidence: extracted.extractionConfidence,
    };

    interactions.push(interaction);
  }

  return interactions;
}

/**
 * Check if OCR text looks like a quote screen
 */
function looksLikeQuoteScreen(text: string): boolean {
  // Check for price patterns: $X,XXX.XX
  const hasPrice = /\$[\d,]+\.\d{2}/.test(text);

  // Check for treatment keywords
  const hasTreatment = /laser|coolsculpting|botox|treatment|quote|package|session/i.test(text);

  // Check for client info
  const hasClientInfo = /client|customer|name|phone|email|contact/i.test(text);

  // At least one strong indicator
  return hasPrice || (hasTreatment && hasClientInfo);
}

/**
 * Extract quote amount from OCR text
 */
function extractQuoteAmount(text: string): number | null {
  // Look for dollar amounts
  const priceMatches = text.match(/\$[\d,]+\.\d{2}/g);

  if (!priceMatches || priceMatches.length === 0) {
    return null;
  }

  // Parse all prices
  const prices = priceMatches.map(p =>
    parseFloat(p.replace(/[$,]/g, ''))
  ).filter(p => !isNaN(p) && p > 0);

  if (prices.length === 0) return null;

  // Return highest price (likely the total)
  // Filter out very small amounts (likely taxes) and very large (likely typos)
  const validPrices = prices.filter(p => p >= 50 && p <= 50000);

  if (validPrices.length === 0) return Math.max(...prices);

  return Math.max(...validPrices);
}

/**
 * Deduplicate OCR results
 */
function deduplicateOCR(items: ContentItem[]): ContentItem[] {
  const seen = new Map<string, ContentItem>();

  for (const item of items) {
    if (item.type !== "OCR") continue;

    const text = (item.content as OCRContent).text;
    const key = text.substring(0, 100).toLowerCase().replace(/\s+/g, ' ').trim();

    if (!seen.has(key)) {
      seen.set(key, item);
    }
  }

  return Array.from(seen.values());
}
