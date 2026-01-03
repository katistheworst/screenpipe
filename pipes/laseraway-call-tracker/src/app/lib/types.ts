// ============================================
// LaserAway Call Tracker - Type Definitions
// ============================================

// ============================================
// Sentiment Analysis Types
// ============================================

export type SentimentLabel = 'very_negative' | 'negative' | 'neutral' | 'positive' | 'very_positive';

export interface SentimentAnalysis {
  label: SentimentLabel;
  score: number;           // -1 to +1
  confidence: number;      // 0-100
  keyPhrases: string[];    // Phrases that indicate sentiment
}

// ============================================
// Intent Detection Types
// ============================================

export type IntentType =
  | 'purchase_intent'      // Ready to buy
  | 'inquiry'              // Asking questions
  | 'complaint'            // Expressing dissatisfaction
  | 'objection'            // Raising concerns
  | 'scheduling_request'   // Wants to book
  | 'pricing_inquiry'      // Asking about cost
  | 'competitor_comparison'// Comparing with others
  | 'cancellation'         // Wants to cancel
  | 'referral';            // Referring someone

export interface DetectedIntent {
  type: IntentType;
  confidence: number;      // 0-100
  evidence: string;        // Text that indicates this intent
}

// ============================================
// Speaker Metrics Types
// ============================================

export interface SpeakerMetrics {
  totalSpeakers: number;
  agentTalkTimeSeconds: number;
  customerTalkTimeSeconds: number;
  talkToListenRatio: number;      // Agent talk / Customer talk
  agentWordsPerMinute: number;
  customerWordsPerMinute: number;
  silencePercentage: number;       // 0-100
  interruptionCount: number;
  averageSpeakerTurnSeconds: number;
}

// ============================================
// Predictive Insights Types
// ============================================

export interface PredictiveInsights {
  dealRiskScore: number;           // 0-100, higher = more risk
  successProbability: number;      // 0-100, higher = more likely to close
  churnRisk: 'low' | 'medium' | 'high';
  recommendedNextAction: string;
  riskFactors: string[];           // Why risk is high
  positiveSignals: string[];       // Why success is likely
}

// ============================================
// Lead Classification Types
// ============================================

export type LeadTemperature = 'hot' | 'warm' | 'cold';

export interface LeadClassification {
  temperature: LeadTemperature;
  isCompetitorMention: boolean;
  isPriceShopper: boolean;
  isReadyToBook: boolean;
  bookingLikelihood: number;       // 0-100
}

// ============================================
// Action Items Types
// ============================================

export type ActionItemType =
  | 'follow_up_call'
  | 'send_information'
  | 'schedule_appointment'
  | 'send_quote'
  | 'schedule_consultation'
  | 'address_objection'
  | 'competitor_comparison'
  | 'requote';

export interface ActionItem {
  id: string;
  type: ActionItemType;
  description: string;
  priority: 'high' | 'medium' | 'low';
  dueDate: string | null;
  completed: boolean;
  createdAt: string;
}

// ============================================
// Keyword Detection Types
// ============================================

export interface DetectedKeyword {
  keyword: string;
  category: 'competitor' | 'treatment' | 'pricing' | 'buying_signal' | 'pain_point' | 'objection';
  count: number;
  contexts: string[];              // Surrounding text
}

// ============================================
// Phone number with source tracking
// ============================================

export interface PhoneNumber {
  raw: string;              // Original format: "(555) 123-4567"
  normalized: string;       // Cleaned: "5551234567"
  source: 'ocr_8x8' | 'ocr_commerce' | 'ocr_leads' | 'audio';
  confidence: number;       // 0-100
  context: string;          // Surrounding text for debugging
}

// Name with multi-source verification
export interface VerifiedName {
  value: string | null;
  sources: Array<{
    from: string;
    confidence: number;
    context: string;
  }>;
  verified: boolean;        // 2+ sources agree
  confidence: number;       // Overall score
  needsReview: boolean;
}

// Individual captured interaction (before linking)
export interface CapturedInteraction {
  id: string;
  timestamp: string;
  source: 'audio' | 'ocr_8x8' | 'ocr_commerce' | 'ocr_leads';

  // Identifiers
  phoneNumbers: PhoneNumber[];
  primaryPhone: string | null;
  clientName: VerifiedName | null;

  // Raw content
  rawContent: string;

  // Extracted data
  treatment: string[];
  treatmentArea: string | null;
  quoteAmount: number | null;
  dateQuoted: string | null;
  clinicLocation: 'Novato' | 'Corte Madera' | 'Other' | null;

  // Conversation intelligence
  objections: string[];
  competitiveMentions: string[];
  urgencyLevel: 'High' | 'Medium' | 'Low' | null;
  nextSteps: string | null;
  followUpDateMentioned: string | null;
  conversationSummary: string | null;

  // Advanced analytics (new)
  sentiment: SentimentAnalysis | null;
  detectedIntents: DetectedIntent[];
  speakerMetrics: SpeakerMetrics | null;
  predictiveInsights: PredictiveInsights | null;
  leadClassification: LeadClassification | null;
  actionItems: ActionItem[];
  detectedKeywords: DetectedKeyword[];

  // Quality metadata
  isClientInteraction: boolean;
  extractionConfidence: number;
}

// Linked group (after phone-based grouping)
export interface LinkedInteractionGroup {
  id: string;
  primaryPhone: string;
  interactions: CapturedInteraction[];

  // Merged data from all sources
  mergedData: {
    clientName: VerifiedName;
    phoneNumber: string;
    treatments: string[];
    treatmentAreas: string[];
    highestQuote: number | null;
    allQuotes: number[];
    location: string | null;
    objections: string[];
    competitiveMentions: string[];
    urgencyLevel: 'High' | 'Medium' | 'Low';
    nextSteps: string;
    followUpDate: string | null;
    conversationSummary: string;

    // Advanced analytics (merged)
    overallSentiment: SentimentAnalysis | null;
    allIntents: DetectedIntent[];
    aggregateSpeakerMetrics: SpeakerMetrics | null;
    predictiveInsights: PredictiveInsights | null;
    leadClassification: LeadClassification | null;
    actionItems: ActionItem[];
    allKeywords: DetectedKeyword[];
  };

  // Linking metadata
  linkingMethod: 'phone_exact' | 'name_fallback' | 'manual';
  linkingConfidence: number;
  source: 'Phone Call' | 'Text Message' | 'Both';

  // Sync status
  syncedToNotion: boolean;
  notionPageId: string | null;
  needsReview: boolean;
  lastUpdated: string;
}

// Settings structure
export interface LaserAwaySettings {
  // AI Configuration
  ollamaBaseUrl: string;
  aiModel: string;

  // Notion Configuration
  notionApiKey: string;
  notionDatabaseId: string;

  // Notion Sync Controls
  notionSyncEnabled: boolean;
  notionDryRun: boolean;

  // Work Hours
  workHoursStart: string;  // "08:00"
  workHoursEnd: string;    // "18:00"

  // Confidence Thresholds
  phoneMatchConfidenceThreshold: number;  // Default: 70
  autoSyncThreshold: number;              // Default: 80
  reviewQueueThreshold: number;           // Default: 50

  // Feature Flags
  autoSyncPhoneMatched: boolean;
  requireReviewForNameMatched: boolean;
}

// AI Extraction result
export interface AIExtractionResult {
  clientName: VerifiedName | null;
  treatment: string[];
  treatmentArea: string | null;
  quoteAmount: number | null;
  clinicLocation: 'Novato' | 'Corte Madera' | 'Other' | null;
  objections: string[];
  competitiveMentions: string[];
  urgencyLevel: 'High' | 'Medium' | 'Low' | null;
  nextSteps: string | null;
  followUpDateMentioned: string | null;
  conversationSummary: string | null;
  isClientInteraction: boolean;
  extractionConfidence: number;

  // Advanced analytics
  sentiment: SentimentAnalysis | null;
  detectedIntents: DetectedIntent[];
  speakerMetrics: SpeakerMetrics | null;
  predictiveInsights: PredictiveInsights | null;
  leadClassification: LeadClassification | null;
  actionItems: ActionItem[];
  detectedKeywords: DetectedKeyword[];
}

// Review queue item
export interface ReviewQueueItem {
  id: string;
  group: LinkedInteractionGroup;
  reason: string;
  createdAt: string;
  reviewed: boolean;
  reviewedAt?: string;
  action?: 'approved' | 'rejected' | 'merged';
}

// Capture result for API response
export interface CaptureResult {
  captured: number;
  relevant: number;
  autoSynced: number;
  sentToReview: number;
  unlinked: number;
}
