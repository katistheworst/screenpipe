// ============================================
// 8x8 OCR Capture Module
// Captures text messages from 8x8 app via OCR
// ============================================

import { pipe, ContentItem, OCRContent } from "@screenpipe/js";
import { CapturedInteraction } from "../types";
import { extractPhoneNumbers, selectPrimaryPhone } from "../extraction/phone";
import { extractWithAI } from "../extraction/intelligence";
import { LaserAwaySettings } from "../types";

/**
 * Capture 8x8 app screen content from the specified time window
 */
export async function capture8x8(
  startTime: Date,
  endTime: Date,
  settings?: LaserAwaySettings
): Promise<CapturedInteraction[]> {

  try {
    // Try multiple query strategies to catch 8x8 app
    const responses = await Promise.all([
      // Strategy 1: Filter by app name containing "8x8"
      pipe.queryScreenpipe({
        contentType: "ocr",
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        appName: "8x8",
        limit: 100,
      }),
      // Strategy 2: Filter by window name
      pipe.queryScreenpipe({
        contentType: "ocr",
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        windowName: "8x8 Work",
        limit: 100,
      }),
    ]);

    // Combine results
    const allItems: ContentItem[] = [];
    for (const response of responses) {
      if (response && response.data.length > 0) {
        allItems.push(...response.data);
      }
    }

    if (allItems.length === 0) {
      return [];
    }

    // Deduplicate OCR results
    const uniqueItems = deduplicateOCR(allItems);

    return processOCRResults(uniqueItems, 'ocr_8x8', settings);

  } catch (error) {
    console.error('Error capturing 8x8:', error);
    return [];
  }
}

/**
 * Process OCR results into structured interactions
 */
async function processOCRResults(
  items: ContentItem[],
  source: 'ocr_8x8',
  settings?: LaserAwaySettings
): Promise<CapturedInteraction[]> {

  const interactions: CapturedInteraction[] = [];

  for (const item of items) {
    if (item.type !== "OCR") continue;

    const ocrContent = item.content as OCRContent;
    const text = ocrContent.text;

    // Skip if too short to be meaningful
    if (text.length < 20) continue;

    // Skip if doesn't look like a messaging UI
    if (!looksLikeMessagingUI(text)) continue;

    // Extract phone numbers (8x8 UI shows phone clearly)
    const phoneNumbers = extractPhoneNumbers(text, 'ocr_8x8');

    // Get AI extraction
    const extracted = await extractWithAI(text, 'ocr_8x8', settings);

    // Skip if not a client interaction
    if (!extracted.isClientInteraction) continue;

    const interaction: CapturedInteraction = {
      id: `ocr_8x8-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: ocrContent.timestamp,
      source: 'ocr_8x8',
      phoneNumbers,
      primaryPhone: selectPrimaryPhone(phoneNumbers),
      rawContent: text,
      clientName: extracted.clientName,
      treatment: extracted.treatment,
      treatmentArea: extracted.treatmentArea,
      quoteAmount: extracted.quoteAmount,
      dateQuoted: extracted.quoteAmount ? new Date().toISOString().split('T')[0] : null,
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
      speakerMetrics: null,  // No speaker metrics for text messages
      predictiveInsights: extracted.predictiveInsights,
      leadClassification: extracted.leadClassification,
      actionItems: extracted.actionItems,
      detectedKeywords: extracted.detectedKeywords,
      // Metadata
      isClientInteraction: extracted.isClientInteraction,
      extractionConfidence: extracted.extractionConfidence,
    };

    interactions.push(interaction);
  }

  return interactions;
}

/**
 * Check if OCR text looks like a messaging UI
 */
function looksLikeMessagingUI(text: string): boolean {
  const messagingIndicators = [
    // Message indicators
    /sent|received|delivered|read/i,
    // Contact info
    /contact:|to:|from:|phone:|mobile:/i,
    // Time patterns
    /\d{1,2}:\d{2}\s*(am|pm)?/i,
    // Message actions
    /reply|send|message|chat/i,
    // 8x8 specific
    /8x8|8\s*x\s*8/i,
  ];

  return messagingIndicators.some(pattern => pattern.test(text));
}

/**
 * Deduplicate OCR results by content similarity
 */
function deduplicateOCR(items: ContentItem[]): ContentItem[] {
  const seen = new Map<string, ContentItem>();

  for (const item of items) {
    if (item.type !== "OCR") continue;

    const text = (item.content as OCRContent).text;

    // Create a key from first 100 chars (normalized)
    const key = text.substring(0, 100).toLowerCase().replace(/\s+/g, ' ').trim();

    if (!seen.has(key)) {
      seen.set(key, item);
    }
  }

  return Array.from(seen.values());
}
