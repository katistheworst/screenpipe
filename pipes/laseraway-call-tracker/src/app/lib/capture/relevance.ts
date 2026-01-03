// ============================================
// Relevance Filtering Module
// Filters captured interactions to client-related only
// ============================================

import { Ollama } from 'ollama';
import { CapturedInteraction, LaserAwaySettings } from "../types";

const RELEVANCE_PROMPT = `Analyze this content and determine if it's a CLIENT INTERACTION for a LaserAway treatment consultation.

CONTENT:
{content}

A CLIENT INTERACTION includes:
- Phone calls or texts with potential/current clients (not internal team)
- Discussions about cosmetic treatments (laser hair removal, CoolSculpting, Botox, etc.)
- Pricing, scheduling, or booking discussions
- Follow-up conversations about treatments
- Consultations or questions about services

NOT client interactions:
- Internal team messages between employees
- Personal conversations unrelated to work
- System notifications or alerts
- Unrelated web browsing content
- Marketing emails or newsletters
- Training materials or documentation

Respond with JSON only (no other text):
{
  "isClientInteraction": true or false,
  "confidence": 0-100,
  "reasoning": "brief 1-sentence explanation"
}`;

/**
 * Filter interactions to only relevant client interactions
 */
export async function filterRelevantInteractions(
  interactions: CapturedInteraction[],
  settings: LaserAwaySettings
): Promise<CapturedInteraction[]> {

  const relevant: CapturedInteraction[] = [];

  for (const interaction of interactions) {
    // Quick keyword check first (fast path)
    if (hasClientKeywords(interaction.rawContent)) {
      relevant.push(interaction);
      continue;
    }

    // If already marked as client interaction by capture module, include
    if (interaction.isClientInteraction && interaction.extractionConfidence >= 70) {
      relevant.push(interaction);
      continue;
    }

    // AI check for borderline cases
    const isRelevant = await checkRelevanceWithAI(interaction, settings);

    if (isRelevant) {
      relevant.push(interaction);
    }
  }

  return relevant;
}

/**
 * Quick keyword check for obvious client interactions
 */
function hasClientKeywords(content: string): boolean {
  const lowerContent = content.toLowerCase();

  // Strong indicators (any one = likely client interaction)
  const strongKeywords = [
    'laseraway',
    'consultation',
    'quote',
    'appointment',
    'treatment plan',
    'package',
  ];

  if (strongKeywords.some(keyword => lowerContent.includes(keyword))) {
    return true;
  }

  // Treatment keywords
  const treatmentKeywords = [
    'laser hair removal',
    'coolsculpting',
    'botox',
    'clear + brilliant',
    'clear and brilliant',
    'potenza',
    'microneedling',
    'lip filler',
    'juvederm',
  ];

  if (treatmentKeywords.some(keyword => lowerContent.includes(keyword))) {
    return true;
  }

  // Area + treatment combo
  const areas = ['bikini', 'underarm', 'legs', 'arms', 'face', 'back', 'chest', 'brazilian'];
  const treatments = ['laser', 'hair removal', 'treatment', 'session'];

  const hasArea = areas.some(area => lowerContent.includes(area));
  const hasTreatment = treatments.some(treatment => lowerContent.includes(treatment));

  if (hasArea && hasTreatment) {
    return true;
  }

  // Booking/pricing language
  const bookingKeywords = [
    'schedule',
    'book',
    'pricing',
    'cost',
    'how much',
    'payment plan',
    'financing',
  ];

  // Need at least 2 booking keywords to avoid false positives
  const bookingMatches = bookingKeywords.filter(k => lowerContent.includes(k));
  if (bookingMatches.length >= 2) {
    return true;
  }

  return false;
}

/**
 * AI-based relevance check for borderline cases
 */
async function checkRelevanceWithAI(
  interaction: CapturedInteraction,
  settings: LaserAwaySettings
): Promise<boolean> {

  try {
    const ollama = new Ollama({
      host: settings.ollamaBaseUrl || 'http://localhost:11434'
    });

    const prompt = RELEVANCE_PROMPT.replace(
      '{content}',
      interaction.rawContent.substring(0, 2000)  // Limit content length
    );

    const response = await ollama.chat({
      model: settings.aiModel || 'qwen2.5:7b',
      messages: [{ role: 'user', content: prompt }],
      options: { temperature: 0 },
      format: 'json',
    });

    const result = JSON.parse(response.message.content);

    // Include if:
    // 1. Confident it IS a client interaction
    // 2. OR uncertain (better to include than miss)
    return result.isClientInteraction === true || result.confidence < 50;

  } catch (error) {
    console.error('Relevance check failed:', error);
    // Include on error (don't miss interactions)
    return true;
  }
}

/**
 * Check if content is definitely NOT a client interaction
 * (for quick rejection without AI)
 */
export function isDefinitelyNotClient(content: string): boolean {
  const lowerContent = content.toLowerCase();

  // System/internal patterns
  const internalPatterns = [
    /^\s*\[system\]/,
    /internal\s+memo/,
    /team\s+meeting/,
    /staff\s+only/,
    /employee\s+training/,
    /hr\s+notice/,
  ];

  return internalPatterns.some(pattern => pattern.test(lowerContent));
}
