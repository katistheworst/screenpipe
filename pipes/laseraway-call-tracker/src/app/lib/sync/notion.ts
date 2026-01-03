// ============================================
// Notion Sync Module
// Syncs linked interactions to Notion database
// ============================================

import { Client } from "@notionhq/client";
import { LinkedInteractionGroup, LaserAwaySettings } from "../types";
import { formatPhoneForDisplay } from "../extraction/phone";
import { updateGroupSyncStatus } from "../store/database";

const PHONE_DIGITS_PROPERTY = "Phone Digits";

/**
 * Sync a linked interaction group to Notion
 */
export async function syncToNotion(
  group: LinkedInteractionGroup,
  settings: LaserAwaySettings
): Promise<string> {

  const notion = new Client({ auth: settings.notionApiKey });
  const { mergedData } = group;

  // Check for existing entry with same phone number
  const existing = await findExistingEntry(
    notion,
    settings.notionDatabaseId,
    group.primaryPhone
  );

  const properties = buildNotionProperties(group, mergedData);

  let pageId: string;

  if (existing) {
    // Update existing entry
    await notion.pages.update({
      page_id: existing.id,
      properties
    });
    pageId = existing.id;
    console.log(`Updated existing Notion entry: ${pageId}`);
  } else {
    // Create new entry
    const response = await notion.pages.create({
      parent: { database_id: settings.notionDatabaseId },
      properties
    });
    pageId = response.id;
    console.log(`Created new Notion entry: ${pageId}`);
  }

  // Update group with Notion page ID (in memory)
  group.notionPageId = pageId;
  group.syncedToNotion = true;

  // Update sync status in SQLite database
  updateGroupSyncStatus(group.id, true, pageId);

  return `https://notion.so/${pageId.replace(/-/g, '')}`;
}

/**
 * Build Notion page properties from interaction group
 */
function buildNotionProperties(
  group: LinkedInteractionGroup,
  mergedData: LinkedInteractionGroup['mergedData']
) {

  const phoneDigits = toPhoneDigits(group.primaryPhone);

  return {
    // Title: Client Name
    "Client Name": {
      title: [{
        text: {
          content: mergedData.clientName.value || 'Unknown Client'
        }
      }]
    },

    // Phone Number (primary identifier)
    "Phone Number": {
      phone_number: group.primaryPhone !== 'UNKNOWN'
        ? formatPhoneForDisplay(group.primaryPhone)
        : null
    },

    // Canonical phone digits for idempotent upserts
    [PHONE_DIGITS_PROPERTY]: {
      rich_text: phoneDigits ? [{ text: { content: phoneDigits } }] : []
    },

    // Treatments discussed
    "Treatment": {
      multi_select: mergedData.treatments.map(t => ({ name: t }))
    },

    // Treatment areas
    "Treatment Area": {
      rich_text: [{
        text: {
          content: mergedData.treatmentAreas.join(', ') || ''
        }
      }]
    },

    // Quote amount (highest)
    "Quote Amount": mergedData.highestQuote !== null ? {
      number: mergedData.highestQuote
    } : { number: null },

    // Date quoted
    "Date Quoted": mergedData.highestQuote !== null ? {
      date: { start: new Date().toISOString().split('T')[0] }
    } : { date: null },

    // Clinic location
    "Clinic Location": mergedData.location ? {
      select: { name: mergedData.location }
    } : { select: null },

    // Follow-up date
    "Follow-up Date": mergedData.followUpDate ? {
      date: { start: mergedData.followUpDate }
    } : { date: null },

    // Objections
    "Objections": {
      rich_text: [{
        text: {
          content: mergedData.objections.join(', ').substring(0, 2000)
        }
      }]
    },

    // Competitive mentions
    "Competitive Mentions": {
      rich_text: [{
        text: {
          content: mergedData.competitiveMentions.join(', ').substring(0, 2000)
        }
      }]
    },

    // Urgency level
    "Urgency Level": {
      select: { name: mergedData.urgencyLevel }
    },

    // Next steps
    "Next Steps": {
      rich_text: [{
        text: {
          content: mergedData.nextSteps.substring(0, 2000)
        }
      }]
    },

    // Conversation summary
    "Conversation Summary": {
      rich_text: [{
        text: {
          content: mergedData.conversationSummary.substring(0, 2000)
        }
      }]
    },

    // Source (Phone Call, Text Message, Both)
    "Source": {
      select: { name: group.source }
    },

    // Linking method
    "Linking Method": {
      select: { name: group.linkingMethod }
    },

    // Match confidence
    "Match Confidence": {
      number: group.linkingConfidence
    },

    // Name confidence level
    "Name Confidence": {
      select: { name: getConfidenceLevel(mergedData.clientName.confidence) }
    },

    // Needs review flag
    "Needs Review": {
      checkbox: group.needsReview
    },

    // Auto paired flag
    "Auto Paired": {
      checkbox: group.linkingMethod === 'phone_exact'
    },

    // ============================================
    // Advanced Analytics Fields
    // ============================================

    // Lead temperature
    "Lead Temperature": mergedData.leadClassification ? {
      select: { name: mergedData.leadClassification.temperature.charAt(0).toUpperCase() + mergedData.leadClassification.temperature.slice(1) }
    } : { select: { name: "Cold" } },

    // Booking likelihood
    "Booking Likelihood": mergedData.leadClassification ? {
      number: mergedData.leadClassification.bookingLikelihood
    } : { number: null },

    // Success probability
    "Success Probability": mergedData.predictiveInsights ? {
      number: mergedData.predictiveInsights.successProbability
    } : { number: null },

    // Deal risk score
    "Deal Risk Score": mergedData.predictiveInsights ? {
      number: mergedData.predictiveInsights.dealRiskScore
    } : { number: null },

    // Sentiment
    "Overall Sentiment": mergedData.overallSentiment ? {
      select: { name: formatSentimentLabel(mergedData.overallSentiment.label) }
    } : { select: null },

    // Detected intents (as multi-select)
    "Detected Intents": {
      multi_select: (mergedData.allIntents || []).slice(0, 5).map(intent => ({
        name: formatIntentLabel(intent.type)
      }))
    },

    // Is ready to book
    "Ready to Book": mergedData.leadClassification ? {
      checkbox: mergedData.leadClassification.isReadyToBook
    } : { checkbox: false },

    // Price shopper flag
    "Price Shopper": mergedData.leadClassification ? {
      checkbox: mergedData.leadClassification.isPriceShopper
    } : { checkbox: false },

    // Competitor mention flag
    "Competitor Mentioned": mergedData.leadClassification ? {
      checkbox: mergedData.leadClassification.isCompetitorMention
    } : { checkbox: false },

    // Recommended next action
    "Recommended Action": mergedData.predictiveInsights ? {
      rich_text: [{
        text: {
          content: mergedData.predictiveInsights.recommendedNextAction.substring(0, 200)
        }
      }]
    } : { rich_text: [] },

    // Pending action items count
    "Pending Actions": {
      number: (mergedData.actionItems || []).filter(a => !a.completed).length
    },
  };
}

/**
 * Find existing entry by phone number
 */
async function findExistingEntry(
  notion: Client,
  databaseId: string,
  phoneNumber: string
): Promise<{ id: string } | null> {

  if (phoneNumber === 'UNKNOWN') return null;

  try {
    const phoneDigits = toPhoneDigits(phoneNumber);

    // Prefer canonical digits match (stable across formatting changes)
    if (phoneDigits) {
      try {
        const digitsResponse = await notion.databases.query({
          database_id: databaseId,
          filter: {
            property: PHONE_DIGITS_PROPERTY,
            rich_text: {
              equals: phoneDigits
            }
          }
        });

        if (digitsResponse.results.length > 0) {
          return { id: digitsResponse.results[0].id };
        }
      } catch (error) {
        // If the property doesn't exist (older schema), fall back to phone_number match.
        console.warn('Phone digits lookup failed, falling back to formatted phone match:', error);
      }
    }

    const formattedPhone = formatPhoneForDisplay(phoneNumber);

    const response = await notion.databases.query({
      database_id: databaseId,
      filter: {
        property: "Phone Number",
        phone_number: {
          equals: formattedPhone
        }
      }
    });

    if (response.results.length > 0) {
      return { id: response.results[0].id };
    }
  } catch (error) {
    console.error('Error finding existing entry:', error);
  }

  return null;
}

function toPhoneDigits(phoneNumber: string): string {
  if (!phoneNumber || phoneNumber === 'UNKNOWN') return '';
  return phoneNumber.replace(/\D/g, '');
}

/**
 * Get confidence level label
 */
function getConfidenceLevel(confidence: number): 'High' | 'Medium' | 'Low' {
  if (confidence >= 80) return 'High';
  if (confidence >= 60) return 'Medium';
  return 'Low';
}

/**
 * Format sentiment label for Notion display
 */
function formatSentimentLabel(label: string): string {
  const labels: Record<string, string> = {
    'very_positive': 'Very Positive',
    'positive': 'Positive',
    'neutral': 'Neutral',
    'negative': 'Negative',
    'very_negative': 'Very Negative',
  };
  return labels[label] || 'Neutral';
}

/**
 * Format intent type for Notion display
 */
function formatIntentLabel(intent: string): string {
  const labels: Record<string, string> = {
    'purchase_intent': 'Purchase Intent',
    'inquiry': 'Inquiry',
    'complaint': 'Complaint',
    'objection': 'Objection',
    'scheduling_request': 'Scheduling Request',
    'pricing_inquiry': 'Pricing Inquiry',
    'competitor_comparison': 'Competitor Comparison',
    'cancellation': 'Cancellation',
    'referral': 'Referral',
  };
  return labels[intent] || intent;
}

/**
 * Initialize/update Notion database schema
 */
export async function initializeNotionDatabase(
  settings: LaserAwaySettings
): Promise<boolean> {

  const notion = new Client({ auth: settings.notionApiKey });

  try {
    await notion.databases.update({
      database_id: settings.notionDatabaseId,
      title: [{ text: { content: "LaserAway Client Interactions" } }],
      properties: {
        "Client Name": { title: {} },
        "Phone Number": { phone_number: {} },
        [PHONE_DIGITS_PROPERTY]: { rich_text: {} },
        "Treatment": {
          multi_select: {
            options: [
              { name: "Laser Hair Removal", color: "blue" },
              { name: "CoolSculpting", color: "purple" },
              { name: "Botox", color: "pink" },
              { name: "Clear + Brilliant", color: "orange" },
              { name: "Potenza", color: "green" },
              { name: "Lip Filler", color: "red" },
              { name: "IPL Photofacial", color: "yellow" },
              { name: "Tattoo Removal", color: "gray" },
            ]
          }
        },
        "Treatment Area": { rich_text: {} },
        "Quote Amount": { number: { format: "dollar" } },
        "Date Quoted": { date: {} },
        "Clinic Location": {
          select: {
            options: [
              { name: "Novato", color: "blue" },
              { name: "Corte Madera", color: "green" },
              { name: "Other", color: "gray" },
            ]
          }
        },
        "Follow-up Date": { date: {} },
        "Objections": { rich_text: {} },
        "Competitive Mentions": { rich_text: {} },
        "Urgency Level": {
          select: {
            options: [
              { name: "High", color: "red" },
              { name: "Medium", color: "yellow" },
              { name: "Low", color: "gray" },
            ]
          }
        },
        "Next Steps": { rich_text: {} },
        "Conversation Summary": { rich_text: {} },
        "Source": {
          select: {
            options: [
              { name: "Phone Call", color: "blue" },
              { name: "Text Message", color: "green" },
              { name: "Both", color: "purple" },
            ]
          }
        },
        "Linking Method": {
          select: {
            options: [
              { name: "phone_exact", color: "green" },
              { name: "name_fallback", color: "yellow" },
              { name: "manual", color: "gray" },
            ]
          }
        },
        "Match Confidence": { number: {} },
        "Name Confidence": {
          select: {
            options: [
              { name: "High", color: "green" },
              { name: "Medium", color: "yellow" },
              { name: "Low", color: "red" },
            ]
          }
        },
        "Needs Review": { checkbox: {} },
        "Auto Paired": { checkbox: {} },

        // Advanced analytics fields
        "Lead Temperature": {
          select: {
            options: [
              { name: "Hot", color: "red" },
              { name: "Warm", color: "yellow" },
              { name: "Cold", color: "blue" },
            ]
          }
        },
        "Booking Likelihood": { number: {} },
        "Success Probability": { number: {} },
        "Deal Risk Score": { number: {} },
        "Overall Sentiment": {
          select: {
            options: [
              { name: "Very Positive", color: "green" },
              { name: "Positive", color: "blue" },
              { name: "Neutral", color: "gray" },
              { name: "Negative", color: "orange" },
              { name: "Very Negative", color: "red" },
            ]
          }
        },
        "Detected Intents": {
          multi_select: {
            options: [
              { name: "Purchase Intent", color: "green" },
              { name: "Inquiry", color: "blue" },
              { name: "Complaint", color: "red" },
              { name: "Objection", color: "orange" },
              { name: "Scheduling Request", color: "purple" },
              { name: "Pricing Inquiry", color: "yellow" },
              { name: "Competitor Comparison", color: "pink" },
              { name: "Cancellation", color: "red" },
              { name: "Referral", color: "green" },
            ]
          }
        },
        "Ready to Book": { checkbox: {} },
        "Price Shopper": { checkbox: {} },
        "Competitor Mentioned": { checkbox: {} },
        "Recommended Action": { rich_text: {} },
        "Pending Actions": { number: {} },
      }
    });

    console.log('Notion database schema initialized');
    return true;

  } catch (error) {
    console.error('Failed to initialize database schema:', error);
    return false;
  }
}

/**
 * Validate Notion credentials
 */
export async function validateNotionCredentials(
  settings: LaserAwaySettings
): Promise<boolean> {

  if (!settings.notionApiKey || !settings.notionDatabaseId) {
    return false;
  }

  try {
    const notion = new Client({ auth: settings.notionApiKey });

    await notion.databases.retrieve({
      database_id: settings.notionDatabaseId
    });

    return true;

  } catch (error) {
    console.error('Notion validation failed:', error);
    return false;
  }
}
