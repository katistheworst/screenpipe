// ============================================
// AI Extraction Module
// Uses Ollama to extract structured data from content
// Includes: sentiment, intents, speaker metrics, predictions
// ============================================

import { Ollama } from 'ollama';
import { v4 as uuidv4 } from 'uuid';
import {
  AIExtractionResult,
  VerifiedName,
  LaserAwaySettings,
  SentimentAnalysis,
  DetectedIntent,
  SpeakerMetrics,
  PredictiveInsights,
  LeadClassification,
  ActionItem,
  DetectedKeyword,
  IntentType,
  ActionItemType,
} from "../types";

// ============================================
// Main Extraction Prompt
// ============================================

const EXTRACTION_PROMPT = `You are an AI analyst for LaserAway, a cosmetic treatment company. Analyze this sales consultation content and extract comprehensive structured data.

CONTENT:
{content}

SOURCE TYPE: {sourceType}

Extract the following JSON (return ONLY valid JSON, no other text):

{
  "clientName": {
    "value": "Full Name or null",
    "confidence": 0-100,
    "context": "where you found the name"
  },

  "treatment": ["list of treatments discussed"],
  "treatmentArea": "specific body area or null",
  "quoteAmount": 1234.56 or null,
  "clinicLocation": "Novato" or "Corte Madera" or "Other" or null,

  "objections": ["list of specific concerns mentioned"],
  "competitiveMentions": ["competitor names: Ideal Image, Milan Laser, SEV Laser, Groupon, etc."],
  "urgencyLevel": "High" or "Medium" or "Low",
  "nextSteps": "what was agreed upon",
  "followUpDateMentioned": "YYYY-MM-DD if specific date mentioned, else null",
  "conversationSummary": "2-3 sentence summary",

  "sentiment": {
    "label": "very_negative" or "negative" or "neutral" or "positive" or "very_positive",
    "score": -1.0 to 1.0,
    "confidence": 0-100,
    "keyPhrases": ["phrases that indicate sentiment"]
  },

  "detectedIntents": [
    {
      "type": "purchase_intent" or "inquiry" or "complaint" or "objection" or "scheduling_request" or "pricing_inquiry" or "competitor_comparison" or "cancellation" or "referral",
      "confidence": 0-100,
      "evidence": "quote from text"
    }
  ],

  "leadClassification": {
    "temperature": "hot" or "warm" or "cold",
    "isCompetitorMention": true or false,
    "isPriceShopper": true or false,
    "isReadyToBook": true or false,
    "bookingLikelihood": 0-100
  },

  "predictiveInsights": {
    "dealRiskScore": 0-100,
    "successProbability": 0-100,
    "churnRisk": "low" or "medium" or "high",
    "recommendedNextAction": "specific action recommendation",
    "riskFactors": ["reasons for risk"],
    "positiveSignals": ["reasons for optimism"]
  },

  "suggestedActionItems": [
    {
      "type": "follow_up_call" or "send_information" or "schedule_appointment" or "send_quote" or "schedule_consultation" or "address_objection" or "requote",
      "description": "specific action",
      "priority": "high" or "medium" or "low"
    }
  ],

  "detectedKeywords": [
    {
      "keyword": "word or phrase",
      "category": "competitor" or "treatment" or "pricing" or "buying_signal" or "pain_point" or "objection",
      "count": 1
    }
  ],

  "isClientInteraction": true or false,
  "extractionConfidence": 0-100
}

INTENT TYPES:
- purchase_intent: Ready to buy ("I want to start", "sign me up", "let's book")
- inquiry: Asking questions ("how does it work", "what's included")
- complaint: Expressing dissatisfaction ("unhappy", "not satisfied", "disappointed")
- objection: Raising concerns ("too expensive", "worried about pain", "not sure")
- scheduling_request: Wants to book ("when can I come in", "available times")
- pricing_inquiry: Asking about cost ("how much", "price", "payment plan")
- competitor_comparison: Comparing with others ("other places", "Ideal Image charges")
- cancellation: Wants to cancel ("cancel", "refund", "changed my mind")
- referral: Referring someone ("my friend wants", "my sister asked")

SENTIMENT SCORING:
- very_positive (0.6 to 1.0): Excited, enthusiastic, ready to proceed
- positive (0.2 to 0.6): Interested, satisfied, optimistic
- neutral (-0.2 to 0.2): Just gathering info, no strong emotion
- negative (-0.6 to -0.2): Concerns, hesitation, mild frustration
- very_negative (-1.0 to -0.6): Angry, very frustrated, wants to cancel

LEAD TEMPERATURE:
- hot: Ready to book, mentioned specific dates, excited
- warm: Interested, asking details, considering options
- cold: Just browsing, no commitment, vague interest

KEYWORDS TO DETECT:
- Competitors: Ideal Image, Milan Laser, SEV Laser, Groupon, European Wax, other med spas
- Treatments: Laser Hair Removal, Botox, CoolSculpting, Fillers, Morpheus8, Clear+Brilliant, Potenza
- Pricing: expensive, discount, deal, financing, afford, budget, payment plan, cost
- Buying signals: schedule, book, appointment, ready, excited, when can I start
- Pain points: hurt, scared, nervous, pain, side effects, downtime, recovery
- Objections: expensive, think about it, not sure, talk to spouse, research more`;

// ============================================
// Speaker Metrics Prompt (for audio)
// ============================================

const SPEAKER_METRICS_PROMPT = `Analyze this audio transcript and estimate speaker metrics.

TRANSCRIPT:
{content}

Count distinct speakers and estimate talk time distribution. Look for patterns like:
- Speaker labels (Speaker 1:, Agent:, Customer:)
- Turn-taking patterns
- Question/answer flow

Return JSON only:
{
  "totalSpeakers": 2,
  "agentTalkTimePercent": 40,
  "customerTalkTimePercent": 60,
  "estimatedInterruptions": 0,
  "averageTurnLength": "medium"
}`;

/**
 * Main extraction function with all analytics
 */
export async function extractWithAI(
  content: string,
  sourceType: 'audio' | 'ocr_8x8' | 'ocr_commerce' | 'ocr_leads',
  settings?: LaserAwaySettings
): Promise<AIExtractionResult> {

  const defaultResult = getDefaultResult();

  try {
    const ollama = new Ollama({
      host: settings?.ollamaBaseUrl || 'http://localhost:11434'
    });

    const model = settings?.aiModel || 'qwen2.5:7b';

    // Main extraction
    const prompt = EXTRACTION_PROMPT
      .replace('{content}', content.substring(0, 6000))
      .replace('{sourceType}', sourceType);

    const response = await ollama.chat({
      model,
      messages: [{ role: 'user', content: prompt }],
      options: { temperature: 0 },
      format: 'json',
    });

    const extracted = JSON.parse(response.message.content);

    // Build result
    const result = buildExtractionResult(extracted, sourceType);

    // For audio, also extract speaker metrics
    if (sourceType === 'audio') {
      result.speakerMetrics = await extractSpeakerMetrics(content, ollama, model);
    }

    // Detect keywords using pattern matching (more reliable than AI for this)
    result.detectedKeywords = detectKeywords(content);

    return result;

  } catch (error) {
    console.error('AI extraction failed:', error);
    return defaultResult;
  }
}

/**
 * Build extraction result from AI response
 */
function buildExtractionResult(
  extracted: any,
  sourceType: string
): AIExtractionResult {

  // Build verified name
  const clientName: VerifiedName | null = extracted.clientName?.value ? {
    value: extracted.clientName.value,
    sources: [{
      from: sourceType,
      confidence: extracted.clientName.confidence || 50,
      context: extracted.clientName.context || ''
    }],
    verified: false,
    confidence: extracted.clientName.confidence || 50,
    needsReview: (extracted.clientName.confidence || 0) < 70
  } : null;

  // Normalize treatments
  const treatments = normalizeTreatments(extracted.treatment || []);

  // Build sentiment
  const sentiment: SentimentAnalysis | null = extracted.sentiment ? {
    label: normalizeSentimentLabel(extracted.sentiment.label),
    score: Math.max(-1, Math.min(1, extracted.sentiment.score || 0)),
    confidence: extracted.sentiment.confidence || 50,
    keyPhrases: extracted.sentiment.keyPhrases || [],
  } : null;

  // Build intents
  const detectedIntents: DetectedIntent[] = (extracted.detectedIntents || [])
    .filter((i: any) => i.type && i.confidence)
    .map((i: any) => ({
      type: normalizeIntentType(i.type),
      confidence: i.confidence,
      evidence: i.evidence || '',
    }));

  // Build lead classification
  const leadClassification: LeadClassification | null = extracted.leadClassification ? {
    temperature: normalizeTemperature(extracted.leadClassification.temperature),
    isCompetitorMention: extracted.leadClassification.isCompetitorMention || false,
    isPriceShopper: extracted.leadClassification.isPriceShopper || false,
    isReadyToBook: extracted.leadClassification.isReadyToBook || false,
    bookingLikelihood: extracted.leadClassification.bookingLikelihood || 0,
  } : null;

  // Build predictive insights
  const predictiveInsights: PredictiveInsights | null = extracted.predictiveInsights ? {
    dealRiskScore: extracted.predictiveInsights.dealRiskScore || 50,
    successProbability: extracted.predictiveInsights.successProbability || 50,
    churnRisk: normalizeChurnRisk(extracted.predictiveInsights.churnRisk),
    recommendedNextAction: extracted.predictiveInsights.recommendedNextAction || '',
    riskFactors: extracted.predictiveInsights.riskFactors || [],
    positiveSignals: extracted.predictiveInsights.positiveSignals || [],
  } : null;

  // Build action items
  const actionItems: ActionItem[] = (extracted.suggestedActionItems || [])
    .filter((a: any) => a.type && a.description)
    .map((a: any) => ({
      id: uuidv4(),
      type: normalizeActionType(a.type),
      description: a.description,
      priority: normalizePriority(a.priority),
      dueDate: calculateDueDate(a.priority),
      completed: false,
      createdAt: new Date().toISOString(),
    }));

  return {
    clientName,
    treatment: treatments,
    treatmentArea: extracted.treatmentArea || null,
    quoteAmount: typeof extracted.quoteAmount === 'number' ? extracted.quoteAmount : null,
    clinicLocation: normalizeLocation(extracted.clinicLocation),
    objections: extracted.objections || [],
    competitiveMentions: extracted.competitiveMentions || [],
    urgencyLevel: normalizeUrgency(extracted.urgencyLevel),
    nextSteps: extracted.nextSteps || null,
    followUpDateMentioned: validateDate(extracted.followUpDateMentioned),
    conversationSummary: extracted.conversationSummary || null,
    isClientInteraction: extracted.isClientInteraction ?? true,
    extractionConfidence: extracted.extractionConfidence || 50,

    // Analytics
    sentiment,
    detectedIntents,
    speakerMetrics: null,  // Set separately for audio
    predictiveInsights,
    leadClassification,
    actionItems,
    detectedKeywords: [],  // Set separately via pattern matching
  };
}

/**
 * Extract speaker metrics for audio content
 */
async function extractSpeakerMetrics(
  content: string,
  ollama: Ollama,
  model: string
): Promise<SpeakerMetrics | null> {

  try {
    const prompt = SPEAKER_METRICS_PROMPT.replace('{content}', content.substring(0, 3000));

    const response = await ollama.chat({
      model,
      messages: [{ role: 'user', content: prompt }],
      options: { temperature: 0 },
      format: 'json',
    });

    const metrics = JSON.parse(response.message.content);

    // Estimate word counts and timing
    const words = content.split(/\s+/).length;
    const estimatedDuration = words / 150 * 60;  // ~150 words per minute

    const agentPercent = metrics.agentTalkTimePercent || 40;
    const customerPercent = metrics.customerTalkTimePercent || 60;

    return {
      totalSpeakers: metrics.totalSpeakers || 2,
      agentTalkTimeSeconds: Math.round(estimatedDuration * agentPercent / 100),
      customerTalkTimeSeconds: Math.round(estimatedDuration * customerPercent / 100),
      talkToListenRatio: agentPercent / Math.max(1, customerPercent),
      agentWordsPerMinute: 150,  // Estimate
      customerWordsPerMinute: 150,
      silencePercentage: 10,  // Estimate
      interruptionCount: metrics.estimatedInterruptions || 0,
      averageSpeakerTurnSeconds: estimatedDuration / (words / 50),  // ~50 words per turn
    };

  } catch (error) {
    console.error('Speaker metrics extraction failed:', error);
    return null;
  }
}

/**
 * Detect keywords using pattern matching
 */
function detectKeywords(content: string): DetectedKeyword[] {
  const lowerContent = content.toLowerCase();
  const keywords: DetectedKeyword[] = [];

  // Competitor keywords
  const competitors = [
    'ideal image', 'milan laser', 'sev laser', 'groupon',
    'european wax', 'med spa', 'medspa', 'other place'
  ];

  // Treatment keywords
  const treatments = [
    'laser hair removal', 'laser hair', 'botox', 'dysport',
    'coolsculpting', 'cool sculpting', 'filler', 'lip filler',
    'morpheus', 'clear + brilliant', 'potenza', 'microneedling',
    'tattoo removal', 'ipl', 'photofacial'
  ];

  // Pricing keywords
  const pricing = [
    'expensive', 'cheap', 'discount', 'deal', 'financing',
    'afford', 'budget', 'payment plan', 'cost', 'price',
    'how much', 'special', 'promotion'
  ];

  // Buying signals
  const buyingSignals = [
    'schedule', 'book', 'appointment', 'ready',
    'excited', 'when can i', 'sign up', 'start',
    'let\'s do it', 'i want'
  ];

  // Pain points
  const painPoints = [
    'hurt', 'pain', 'scared', 'nervous', 'side effect',
    'downtime', 'recovery', 'bruise', 'swell'
  ];

  // Objection keywords
  const objections = [
    'think about', 'not sure', 'hesitant', 'spouse',
    'husband', 'wife', 'research', 'compare'
  ];

  const allKeywordSets: [string[], string][] = [
    [competitors, 'competitor'],
    [treatments, 'treatment'],
    [pricing, 'pricing'],
    [buyingSignals, 'buying_signal'],
    [painPoints, 'pain_point'],
    [objections, 'objection'],
  ];

  for (const [keywordList, category] of allKeywordSets) {
    for (const keyword of keywordList) {
      const regex = new RegExp(keyword, 'gi');
      const matches = lowerContent.match(regex);

      if (matches && matches.length > 0) {
        // Get context around first match
        const index = lowerContent.indexOf(keyword);
        const start = Math.max(0, index - 30);
        const end = Math.min(content.length, index + keyword.length + 30);
        const context = content.substring(start, end);

        keywords.push({
          keyword,
          category: category as any,
          count: matches.length,
          contexts: [context],
        });
      }
    }
  }

  return keywords;
}

// ============================================
// Normalization Functions
// ============================================

function normalizeTreatments(treatments: string[]): string[] {
  const treatmentMap: Record<string, string> = {
    'laser': 'Laser Hair Removal',
    'laser hair': 'Laser Hair Removal',
    'laser hair removal': 'Laser Hair Removal',
    'coolsculpting': 'CoolSculpting',
    'cool sculpting': 'CoolSculpting',
    'botox': 'Botox',
    'dysport': 'Botox',
    'clear + brilliant': 'Clear + Brilliant',
    'potenza': 'Potenza',
    'microneedling': 'Potenza',
    'lip filler': 'Lip Filler',
    'filler': 'Lip Filler',
    'juvederm': 'Lip Filler',
    'morpheus': 'Morpheus8',
    'morpheus8': 'Morpheus8',
    'ipl': 'IPL Photofacial',
    'photofacial': 'IPL Photofacial',
    'tattoo removal': 'Tattoo Removal',
  };

  const normalized: string[] = [];

  for (const treatment of treatments) {
    const lower = treatment.toLowerCase().trim();

    for (const [key, value] of Object.entries(treatmentMap)) {
      if (lower.includes(key)) {
        if (!normalized.includes(value)) {
          normalized.push(value);
        }
        break;
      }
    }
  }

  return normalized;
}

function normalizeSentimentLabel(label: string): 'very_negative' | 'negative' | 'neutral' | 'positive' | 'very_positive' {
  const lower = (label || '').toLowerCase();
  if (lower.includes('very_positive') || lower.includes('very positive')) return 'very_positive';
  if (lower.includes('very_negative') || lower.includes('very negative')) return 'very_negative';
  if (lower.includes('positive')) return 'positive';
  if (lower.includes('negative')) return 'negative';
  return 'neutral';
}

function normalizeIntentType(type: string): IntentType {
  const map: Record<string, IntentType> = {
    'purchase_intent': 'purchase_intent',
    'purchase': 'purchase_intent',
    'inquiry': 'inquiry',
    'question': 'inquiry',
    'complaint': 'complaint',
    'objection': 'objection',
    'concern': 'objection',
    'scheduling_request': 'scheduling_request',
    'scheduling': 'scheduling_request',
    'book': 'scheduling_request',
    'pricing_inquiry': 'pricing_inquiry',
    'pricing': 'pricing_inquiry',
    'price': 'pricing_inquiry',
    'competitor_comparison': 'competitor_comparison',
    'competitor': 'competitor_comparison',
    'cancellation': 'cancellation',
    'cancel': 'cancellation',
    'referral': 'referral',
  };

  return map[type.toLowerCase()] || 'inquiry';
}

function normalizeTemperature(temp: string): 'hot' | 'warm' | 'cold' {
  const lower = (temp || '').toLowerCase();
  if (lower === 'hot') return 'hot';
  if (lower === 'warm') return 'warm';
  return 'cold';
}

function normalizeChurnRisk(risk: string): 'low' | 'medium' | 'high' {
  const lower = (risk || '').toLowerCase();
  if (lower === 'high') return 'high';
  if (lower === 'medium') return 'medium';
  return 'low';
}

function normalizeActionType(type: string): ActionItemType {
  const map: Record<string, ActionItemType> = {
    'follow_up_call': 'follow_up_call',
    'follow_up': 'follow_up_call',
    'call': 'follow_up_call',
    'send_information': 'send_information',
    'send_info': 'send_information',
    'information': 'send_information',
    'schedule_appointment': 'schedule_appointment',
    'appointment': 'schedule_appointment',
    'send_quote': 'send_quote',
    'quote': 'send_quote',
    'schedule_consultation': 'schedule_consultation',
    'consultation': 'schedule_consultation',
    'address_objection': 'address_objection',
    'objection': 'address_objection',
    'competitor_comparison': 'competitor_comparison',
    'requote': 'requote',
  };

  return map[type.toLowerCase()] || 'follow_up_call';
}

function normalizePriority(priority: string): 'high' | 'medium' | 'low' {
  const lower = (priority || '').toLowerCase();
  if (lower === 'high') return 'high';
  if (lower === 'medium') return 'medium';
  return 'low';
}

function normalizeUrgency(urgency: string | null): 'High' | 'Medium' | 'Low' | null {
  if (!urgency) return null;
  const lower = urgency.toLowerCase();
  if (lower === 'high') return 'High';
  if (lower === 'medium') return 'Medium';
  if (lower === 'low') return 'Low';
  return null;
}

function normalizeLocation(location: string | null): 'Novato' | 'Corte Madera' | 'Other' | null {
  if (!location) return null;
  const lower = location.toLowerCase();
  if (lower.includes('novato')) return 'Novato';
  if (lower.includes('corte madera')) return 'Corte Madera';
  if (lower !== 'null') return 'Other';
  return null;
}

function validateDate(dateStr: string | null): string | null {
  if (!dateStr) return null;
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return null;
  return date.toISOString().split('T')[0];
}

function calculateDueDate(priority: string): string | null {
  const now = new Date();
  if (priority === 'high') {
    now.setDate(now.getDate() + 1);
  } else if (priority === 'medium') {
    now.setDate(now.getDate() + 3);
  } else {
    now.setDate(now.getDate() + 7);
  }
  return now.toISOString().split('T')[0];
}

function getDefaultResult(): AIExtractionResult {
  return {
    clientName: null,
    treatment: [],
    treatmentArea: null,
    quoteAmount: null,
    clinicLocation: null,
    objections: [],
    competitiveMentions: [],
    urgencyLevel: null,
    nextSteps: null,
    followUpDateMentioned: null,
    conversationSummary: null,
    isClientInteraction: true,
    extractionConfidence: 0,
    sentiment: null,
    detectedIntents: [],
    speakerMetrics: null,
    predictiveInsights: null,
    leadClassification: null,
    actionItems: [],
    detectedKeywords: [],
  };
}
