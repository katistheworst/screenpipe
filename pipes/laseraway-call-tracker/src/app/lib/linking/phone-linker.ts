// ============================================
// Phone-Based Linking Module
// Links interactions using phone number as primary key
// ============================================

import {
  CapturedInteraction,
  LinkedInteractionGroup,
  VerifiedName,
  SentimentAnalysis,
  DetectedIntent,
  SpeakerMetrics,
  PredictiveInsights,
  LeadClassification,
  ActionItem,
  DetectedKeyword,
} from "../types";

/**
 * Link interactions by phone number (PRIMARY LINKING METHOD)
 * This is the most reliable way to group interactions
 */
export async function linkByPhone(
  interactions: CapturedInteraction[]
): Promise<{ phoneLinked: LinkedInteractionGroup[]; unlinked: CapturedInteraction[] }> {

  const phoneIndex = new Map<string, CapturedInteraction[]>();
  const unlinked: CapturedInteraction[] = [];

  // Step 1: Index by phone number
  for (const interaction of interactions) {
    if (!interaction.primaryPhone) {
      unlinked.push(interaction);
      continue;
    }

    const existing = phoneIndex.get(interaction.primaryPhone) || [];
    existing.push(interaction);
    phoneIndex.set(interaction.primaryPhone, existing);
  }

  // Step 2: Create linked groups
  const groups: LinkedInteractionGroup[] = [];

  for (const [phone, groupInteractions] of phoneIndex.entries()) {
    const mergedData = mergeInteractionData(groupInteractions, phone);
    const source = determineSource(groupInteractions);

    groups.push({
      id: `group-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      primaryPhone: phone,
      interactions: groupInteractions,
      mergedData,
      linkingMethod: 'phone_exact',
      linkingConfidence: 95,  // High confidence - phone is definitive
      source,
      syncedToNotion: false,
      notionPageId: null,
      needsReview: false,  // Phone-linked = auto-trust
      lastUpdated: new Date().toISOString()
    });
  }

  return { phoneLinked: groups, unlinked };
}

/**
 * Fallback: Link unlinked interactions by name
 * Lower confidence than phone-based linking
 */
export async function linkByNameFallback(
  unlinked: CapturedInteraction[]
): Promise<{ nameLinked: LinkedInteractionGroup[]; stillUnlinked: CapturedInteraction[] }> {

  const nameIndex = new Map<string, CapturedInteraction[]>();
  const stillUnlinked: CapturedInteraction[] = [];

  for (const interaction of unlinked) {
    if (!interaction.clientName?.value) {
      stillUnlinked.push(interaction);
      continue;
    }

    // Normalize name for matching
    const normalizedName = normalizeName(interaction.clientName.value);

    const existing = nameIndex.get(normalizedName) || [];
    existing.push(interaction);
    nameIndex.set(normalizedName, existing);
  }

  const groups: LinkedInteractionGroup[] = [];

  for (const [_name, groupInteractions] of nameIndex.entries()) {
    // Check temporal proximity - if >1 hour apart, might be different people
    if (!areTemporallyClose(groupInteractions, 3600000)) {  // 1 hour
      stillUnlinked.push(...groupInteractions);
      continue;
    }

    const mergedData = mergeInteractionData(groupInteractions, 'UNKNOWN');
    const source = determineSource(groupInteractions);

    groups.push({
      id: `group-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      primaryPhone: 'UNKNOWN',
      interactions: groupInteractions,
      mergedData,
      linkingMethod: 'name_fallback',
      linkingConfidence: 60,  // Lower confidence - name only
      source,
      syncedToNotion: false,
      notionPageId: null,
      needsReview: true,  // Always review name-only links
      lastUpdated: new Date().toISOString()
    });
  }

  return { nameLinked: groups, stillUnlinked };
}

/**
 * Merge data from multiple interactions into a single view
 */
export function mergeInteractionData(
  interactions: CapturedInteraction[],
  phoneNumber: string
): LinkedInteractionGroup['mergedData'] {

  // Collect all values
  const allNames: VerifiedName[] = interactions
    .map(i => i.clientName)
    .filter((n): n is VerifiedName => n !== null);

  const allTreatments = [...new Set(interactions.flatMap(i => i.treatment))];
  const allAreas = [...new Set(
    interactions.map(i => i.treatmentArea).filter((a): a is string => a !== null)
  )];
  const allQuotes = interactions
    .map(i => i.quoteAmount)
    .filter((q): q is number => q !== null);
  const allLocations = interactions
    .map(i => i.clinicLocation)
    .filter((l): l is 'Novato' | 'Corte Madera' | 'Other' => l !== null);
  const allObjections = [...new Set(interactions.flatMap(i => i.objections))];
  const allCompetitors = [...new Set(interactions.flatMap(i => i.competitiveMentions))];
  const allUrgency = interactions
    .map(i => i.urgencyLevel)
    .filter((u): u is 'High' | 'Medium' | 'Low' => u !== null);
  const allNextSteps = interactions
    .map(i => i.nextSteps)
    .filter((n): n is string => n !== null);
  const allFollowUps = interactions
    .map(i => i.followUpDateMentioned)
    .filter((f): f is string => f !== null);
  const allSummaries = interactions
    .map(i => i.conversationSummary)
    .filter((s): s is string => s !== null);

  // Collect analytics data
  const allSentiments = interactions
    .map(i => i.sentiment)
    .filter((s): s is SentimentAnalysis => s !== null);
  const allIntents = interactions.flatMap(i => i.detectedIntents);
  const allSpeakerMetrics = interactions
    .map(i => i.speakerMetrics)
    .filter((m): m is SpeakerMetrics => m !== null);
  const allPredictiveInsights = interactions
    .map(i => i.predictiveInsights)
    .filter((p): p is PredictiveInsights => p !== null);
  const allLeadClassifications = interactions
    .map(i => i.leadClassification)
    .filter((l): l is LeadClassification => l !== null);
  const allActionItems = interactions.flatMap(i => i.actionItems);
  const allKeywords = interactions.flatMap(i => i.detectedKeywords);

  // Choose best/merged values
  const bestName = chooseBestName(allNames);
  const bestLocation = allLocations[0] || null;
  const highestUrgency = chooseHighestUrgency(allUrgency);
  const followUpDate = calculateFollowUpDate(allFollowUps, allQuotes);

  // Merge analytics
  const overallSentiment = mergeSentiments(allSentiments);
  const mergedIntents = mergeIntents(allIntents);
  const aggregateSpeakerMetrics = aggregateMetrics(allSpeakerMetrics);
  const mergedPredictiveInsights = mergePredictiveInsights(allPredictiveInsights);
  const mergedLeadClassification = mergeLeadClassifications(allLeadClassifications);
  const mergedActionItems = deduplicateActionItems(allActionItems);
  const mergedKeywords = mergeKeywords(allKeywords);

  return {
    clientName: bestName,
    phoneNumber,
    treatments: allTreatments,
    treatmentAreas: allAreas,
    highestQuote: allQuotes.length > 0 ? Math.max(...allQuotes) : null,
    allQuotes,
    location: bestLocation,
    objections: allObjections,
    competitiveMentions: allCompetitors,
    urgencyLevel: highestUrgency,
    nextSteps: mergeNextSteps(allNextSteps),
    followUpDate,
    conversationSummary: mergeSummaries(allSummaries),

    // Advanced analytics
    overallSentiment,
    allIntents: mergedIntents,
    aggregateSpeakerMetrics,
    predictiveInsights: mergedPredictiveInsights,
    leadClassification: mergedLeadClassification,
    actionItems: mergedActionItems,
    allKeywords: mergedKeywords,
  };
}

/**
 * Choose the best name from multiple sources
 */
function chooseBestName(names: VerifiedName[]): VerifiedName {
  if (names.length === 0) {
    return {
      value: null,
      sources: [],
      verified: false,
      confidence: 0,
      needsReview: true
    };
  }

  // Count how many times each name appears
  const nameCounts = new Map<string, number>();

  for (const name of names) {
    if (name.value) {
      const normalized = normalizeName(name.value);
      nameCounts.set(normalized, (nameCounts.get(normalized) || 0) + 1);
    }
  }

  // Find most common name
  let bestName = names[0];
  let bestCount = 0;

  for (const [normalized, count] of nameCounts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      // Find the original name object
      bestName = names.find(n =>
        n.value && normalizeName(n.value) === normalized
      ) || bestName;
    }
  }

  // Merge all sources
  const allSources = names.flatMap(n => n.sources);

  return {
    value: bestName.value,
    sources: allSources,
    verified: bestCount > 1,  // 2+ sources agree
    confidence: Math.min(100, bestName.confidence + (bestCount > 1 ? 20 : 0)),
    needsReview: bestCount < 2 && bestName.confidence < 70
  };
}

/**
 * Choose highest urgency level
 */
function chooseHighestUrgency(levels: ('High' | 'Medium' | 'Low')[]): 'High' | 'Medium' | 'Low' {
  if (levels.includes('High')) return 'High';
  if (levels.includes('Medium')) return 'Medium';
  return 'Low';
}

/**
 * Calculate follow-up date
 */
function calculateFollowUpDate(
  mentionedDates: string[],
  quotes: number[]
): string | null {

  // Priority 1: Use explicitly mentioned follow-up date
  if (mentionedDates.length > 0) {
    // Use the earliest mentioned date
    const dates = mentionedDates
      .map(d => new Date(d))
      .filter(d => !isNaN(d.getTime()))
      .sort((a, b) => a.getTime() - b.getTime());

    if (dates.length > 0) {
      return dates[0].toISOString().split('T')[0];
    }
  }

  // Priority 2: If quote given, default to 5 days from now
  // (2 days before 7-day quote expiration)
  if (quotes.length > 0) {
    const followUp = new Date();
    followUp.setDate(followUp.getDate() + 5);
    return followUp.toISOString().split('T')[0];
  }

  // No follow-up needed
  return null;
}

/**
 * Determine source type based on interactions
 */
function determineSource(
  interactions: CapturedInteraction[]
): 'Phone Call' | 'Text Message' | 'Both' {

  const hasAudio = interactions.some(i => i.source === 'audio');
  const hasText = interactions.some(i => i.source === 'ocr_8x8');

  if (hasAudio && hasText) return 'Both';
  if (hasAudio) return 'Phone Call';
  return 'Text Message';
}

/**
 * Check if interactions are temporally close
 */
function areTemporallyClose(
  interactions: CapturedInteraction[],
  maxGapMs: number
): boolean {

  if (interactions.length < 2) return true;

  const timestamps = interactions
    .map(i => new Date(i.timestamp).getTime())
    .sort((a, b) => a - b);

  for (let i = 1; i < timestamps.length; i++) {
    if (timestamps[i] - timestamps[i - 1] > maxGapMs) {
      return false;
    }
  }

  return true;
}

/**
 * Normalize name for matching
 */
function normalizeName(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * Merge next steps from multiple sources
 */
function mergeNextSteps(steps: string[]): string {
  if (steps.length === 0) return '';
  if (steps.length === 1) return steps[0];

  // Deduplicate similar steps
  const unique = [...new Set(steps.map(s => s.toLowerCase()))];

  return unique.join('; ');
}

/**
 * Merge summaries from multiple sources
 */
function mergeSummaries(summaries: string[]): string {
  if (summaries.length === 0) return '';
  if (summaries.length === 1) return summaries[0];

  // Take the longest summary (likely most detailed)
  return summaries.reduce((a, b) => a.length > b.length ? a : b);
}

// ============================================
// Analytics Merging Functions
// ============================================

/**
 * Merge sentiment analyses from multiple interactions
 * Uses weighted average based on confidence
 */
function mergeSentiments(sentiments: SentimentAnalysis[]): SentimentAnalysis | null {
  if (sentiments.length === 0) return null;
  if (sentiments.length === 1) return sentiments[0];

  // Weighted average of scores based on confidence
  let totalWeight = 0;
  let weightedScore = 0;
  const allPhrases: string[] = [];

  for (const s of sentiments) {
    weightedScore += s.score * s.confidence;
    totalWeight += s.confidence;
    allPhrases.push(...s.keyPhrases);
  }

  const avgScore = totalWeight > 0 ? weightedScore / totalWeight : 0;
  const avgConfidence = totalWeight / sentiments.length;

  // Determine label based on score
  let label: SentimentAnalysis['label'];
  if (avgScore >= 0.5) label = 'very_positive';
  else if (avgScore >= 0.1) label = 'positive';
  else if (avgScore >= -0.1) label = 'neutral';
  else if (avgScore >= -0.5) label = 'negative';
  else label = 'very_negative';

  return {
    label,
    score: avgScore,
    confidence: avgConfidence,
    keyPhrases: [...new Set(allPhrases)].slice(0, 10), // Top 10 unique phrases
  };
}

/**
 * Merge intents from multiple interactions
 * Deduplicates by type and keeps highest confidence
 */
function mergeIntents(intents: DetectedIntent[]): DetectedIntent[] {
  if (intents.length === 0) return [];

  const intentMap = new Map<string, DetectedIntent>();

  for (const intent of intents) {
    const existing = intentMap.get(intent.type);
    if (!existing || intent.confidence > existing.confidence) {
      intentMap.set(intent.type, intent);
    }
  }

  // Sort by confidence descending
  return Array.from(intentMap.values())
    .sort((a, b) => b.confidence - a.confidence);
}

/**
 * Aggregate speaker metrics from multiple audio interactions
 */
function aggregateMetrics(metrics: SpeakerMetrics[]): SpeakerMetrics | null {
  if (metrics.length === 0) return null;
  if (metrics.length === 1) return metrics[0];

  // Sum up time-based metrics, average ratios
  let totalAgentTime = 0;
  let totalCustomerTime = 0;
  let totalInterruptions = 0;
  let totalSilencePercent = 0;
  let totalAgentWPM = 0;
  let totalCustomerWPM = 0;
  let totalTurnSeconds = 0;

  for (const m of metrics) {
    totalAgentTime += m.agentTalkTimeSeconds;
    totalCustomerTime += m.customerTalkTimeSeconds;
    totalInterruptions += m.interruptionCount;
    totalSilencePercent += m.silencePercentage;
    totalAgentWPM += m.agentWordsPerMinute;
    totalCustomerWPM += m.customerWordsPerMinute;
    totalTurnSeconds += m.averageSpeakerTurnSeconds;
  }

  const count = metrics.length;

  return {
    totalSpeakers: Math.max(...metrics.map(m => m.totalSpeakers)),
    agentTalkTimeSeconds: totalAgentTime,
    customerTalkTimeSeconds: totalCustomerTime,
    talkToListenRatio: totalCustomerTime > 0 ? totalAgentTime / totalCustomerTime : 0,
    agentWordsPerMinute: totalAgentWPM / count,
    customerWordsPerMinute: totalCustomerWPM / count,
    silencePercentage: totalSilencePercent / count,
    interruptionCount: totalInterruptions,
    averageSpeakerTurnSeconds: totalTurnSeconds / count,
  };
}

/**
 * Merge predictive insights from multiple interactions
 * Uses most recent/highest risk assessment
 */
function mergePredictiveInsights(insights: PredictiveInsights[]): PredictiveInsights | null {
  if (insights.length === 0) return null;
  if (insights.length === 1) return insights[0];

  // Use highest risk score (most conservative)
  const highestRisk = insights.reduce((a, b) =>
    a.dealRiskScore > b.dealRiskScore ? a : b
  );

  // Collect all risk factors and positive signals
  const allRiskFactors = [...new Set(insights.flatMap(i => i.riskFactors))];
  const allPositiveSignals = [...new Set(insights.flatMap(i => i.positiveSignals))];

  // Average success probability
  const avgSuccess = insights.reduce((sum, i) => sum + i.successProbability, 0) / insights.length;

  // Use most severe churn risk
  let worstChurn: 'low' | 'medium' | 'high' = 'low';
  if (insights.some(i => i.churnRisk === 'high')) worstChurn = 'high';
  else if (insights.some(i => i.churnRisk === 'medium')) worstChurn = 'medium';

  return {
    dealRiskScore: highestRisk.dealRiskScore,
    successProbability: avgSuccess,
    churnRisk: worstChurn,
    recommendedNextAction: highestRisk.recommendedNextAction,
    riskFactors: allRiskFactors,
    positiveSignals: allPositiveSignals,
  };
}

/**
 * Merge lead classifications from multiple interactions
 * Uses hottest temperature and combines flags
 */
function mergeLeadClassifications(classifications: LeadClassification[]): LeadClassification | null {
  if (classifications.length === 0) return null;
  if (classifications.length === 1) return classifications[0];

  // Use hottest temperature
  let hottest: LeadClassification['temperature'] = 'cold';
  if (classifications.some(c => c.temperature === 'hot')) hottest = 'hot';
  else if (classifications.some(c => c.temperature === 'warm')) hottest = 'warm';

  // OR all boolean flags (any true = true)
  const isCompetitorMention = classifications.some(c => c.isCompetitorMention);
  const isPriceShopper = classifications.some(c => c.isPriceShopper);
  const isReadyToBook = classifications.some(c => c.isReadyToBook);

  // Use highest booking likelihood
  const highestLikelihood = Math.max(...classifications.map(c => c.bookingLikelihood));

  return {
    temperature: hottest,
    isCompetitorMention,
    isPriceShopper,
    isReadyToBook,
    bookingLikelihood: highestLikelihood,
  };
}

/**
 * Deduplicate action items by type and description
 */
function deduplicateActionItems(items: ActionItem[]): ActionItem[] {
  if (items.length === 0) return [];

  const seen = new Map<string, ActionItem>();

  for (const item of items) {
    const key = `${item.type}:${item.description.toLowerCase().trim()}`;
    const existing = seen.get(key);

    // Keep the one with higher priority or earlier due date
    if (!existing) {
      seen.set(key, item);
    } else {
      const priorityOrder = { high: 0, medium: 1, low: 2 };
      if (priorityOrder[item.priority] < priorityOrder[existing.priority]) {
        seen.set(key, item);
      }
    }
  }

  // Sort by priority then due date
  return Array.from(seen.values()).sort((a, b) => {
    const priorityOrder = { high: 0, medium: 1, low: 2 };
    const priorityDiff = priorityOrder[a.priority] - priorityOrder[b.priority];
    if (priorityDiff !== 0) return priorityDiff;

    // Sort by due date (null = last)
    if (!a.dueDate && !b.dueDate) return 0;
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
  });
}

/**
 * Merge keywords from multiple interactions
 * Combines counts and contexts
 */
function mergeKeywords(keywords: DetectedKeyword[]): DetectedKeyword[] {
  if (keywords.length === 0) return [];

  const keywordMap = new Map<string, DetectedKeyword>();

  for (const kw of keywords) {
    const key = `${kw.category}:${kw.keyword.toLowerCase()}`;
    const existing = keywordMap.get(key);

    if (!existing) {
      keywordMap.set(key, { ...kw });
    } else {
      // Combine counts and contexts
      existing.count += kw.count;
      existing.contexts = [...new Set([...existing.contexts, ...kw.contexts])].slice(0, 5);
    }
  }

  // Sort by count descending
  return Array.from(keywordMap.values())
    .sort((a, b) => b.count - a.count);
}
