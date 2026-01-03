// ============================================
// Leads App OCR Capture Module
// Captures quote screens from Leads/LMS app
// ============================================

import { pipe, ContentItem, OCRContent } from "@screenpipe/js";
import { CapturedInteraction } from "../types";
import { extractPhoneNumbers, selectPrimaryPhone } from "../extraction/phone";
import { extractWithAI } from "../extraction/intelligence";
import { LaserAwaySettings } from "../types";

/**
 * Capture Leads app screen content from the specified time window
 */
export async function captureLeads(
  startTime: Date,
  endTime: Date,
  settings?: LaserAwaySettings
): Promise<CapturedInteraction[]> {

  try {
    // Try multiple Leads app URLs
    // Wrap URLs in quotes to handle special characters in FTS5 search
    const urls = [
      '"leads.laseraway.com"',
      '"lms.mylaseraway.com"'
    ];

    const allItems: ContentItem[] = [];

    for (const url of urls) {
      const response = await pipe.queryScreenpipe({
        contentType: "ocr",
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        browserUrl: url,
        limit: 100,
      });

      if (response && response.data.length > 0) {
        allItems.push(...response.data);
      }
    }

    if (allItems.length === 0) {
      return [];
    }

    // Deduplicate
    const uniqueItems = deduplicateOCR(allItems);

    return processLeadsResults(uniqueItems, settings);

  } catch (error) {
    console.error('Error capturing Leads:', error);
    return [];
  }
}

/**
 * Process Leads OCR results
 */
async function processLeadsResults(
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

    // Check if this looks like a client/lead screen
    if (!looksLikeLeadScreen(text)) continue;

    // Extract phone from client info section
    const phoneNumbers = extractPhoneNumbers(text, 'ocr_leads');

    // Extract quote amount directly
    const quoteAmount = extractQuoteAmount(text);

    // Get AI extraction for other fields
    const extracted = await extractWithAI(text, 'ocr_leads', settings);

    const interaction: CapturedInteraction = {
      id: `leads-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: ocrContent.timestamp,
      source: 'ocr_leads',
      phoneNumbers,
      primaryPhone: selectPrimaryPhone(phoneNumbers),
      rawContent: text,
      clientName: extracted.clientName,
      treatment: extracted.treatment,
      treatmentArea: extracted.treatmentArea,
      quoteAmount: quoteAmount || extracted.quoteAmount,
      dateQuoted: new Date().toISOString().split('T')[0],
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
      isClientInteraction: true,  // Leads app is always client-related
      extractionConfidence: extracted.extractionConfidence,
    };

    interactions.push(interaction);
  }

  return interactions;
}

/**
 * Check if OCR text looks like a lead/client screen
 */
function looksLikeLeadScreen(text: string): boolean {
  const indicators = [
    // Client/lead indicators
    /lead|client|prospect|customer/i,
    // Contact info
    /phone|mobile|email|contact/i,
    // Treatment mentions
    /treatment|quote|consultation|appointment/i,
    // Status indicators
    /status|stage|follow.?up/i,
  ];

  const matchCount = indicators.filter(pattern => pattern.test(text)).length;

  // At least 2 indicators
  return matchCount >= 2;
}

/**
 * Extract quote amount from OCR text
 */
function extractQuoteAmount(text: string): number | null {
  const priceMatches = text.match(/\$[\d,]+\.\d{2}/g);

  if (!priceMatches || priceMatches.length === 0) {
    return null;
  }

  const prices = priceMatches.map(p =>
    parseFloat(p.replace(/[$,]/g, ''))
  ).filter(p => !isNaN(p) && p > 0);

  if (prices.length === 0) return null;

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
