// ============================================
// Audio Capture Module
// Captures phone call transcripts from Screenpipe
// ============================================

import { pipe, ContentItem, AudioContent } from "@screenpipe/js";
import { CapturedInteraction } from "../types";
import { extractPhoneNumbers, selectPrimaryPhone } from "../extraction/phone";
import { extractWithAI } from "../extraction/intelligence";
import { LaserAwaySettings } from "../types";

/**
 * Capture audio transcripts from the specified time window
 */
export async function captureAudio(
  startTime: Date,
  endTime: Date,
  settings?: LaserAwaySettings
): Promise<CapturedInteraction[]> {

  try {
    const response = await pipe.queryScreenpipe({
      contentType: "audio",
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      limit: 200,
    });

    if (!response || response.data.length === 0) {
      return [];
    }

    const interactions: CapturedInteraction[] = [];

    // Group audio chunks into conversation sessions
    // 30+ second silence = new conversation session
    const sessions = groupIntoSessions(
      response.data.filter(item => item.type === "Audio")
    );

    for (const session of sessions) {
      // Combine all transcripts in the session
      const transcript = session
        .map(item => (item.content as AudioContent).transcription)
        .filter(t => t && t.trim().length > 0)
        .join(" ");

      // Skip if transcript is too short
      if (transcript.length < 20) continue;

      // Extract phone numbers from transcript
      const phoneNumbers = extractPhoneNumbers(transcript, 'audio');

      // Get AI extraction for other fields
      const extracted = await extractWithAI(transcript, 'audio', settings);

      // Skip if AI determined this isn't a client interaction
      if (!extracted.isClientInteraction) continue;

      const interaction: CapturedInteraction = {
        id: `audio-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        timestamp: (session[0].content as AudioContent).timestamp,
        source: 'audio',
        phoneNumbers,
        primaryPhone: selectPrimaryPhone(phoneNumbers),
        rawContent: transcript,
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
        speakerMetrics: extracted.speakerMetrics,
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

  } catch (error) {
    console.error('Error capturing audio:', error);
    return [];
  }
}

/**
 * Group audio chunks into conversation sessions
 * A gap of 30+ seconds indicates a new session
 */
function groupIntoSessions(items: ContentItem[]): ContentItem[][] {
  if (items.length === 0) return [];

  // Sort by timestamp
  const sorted = [...items].sort((a, b) =>
    new Date(a.content.timestamp).getTime() - new Date(b.content.timestamp).getTime()
  );

  const sessions: ContentItem[][] = [];
  let currentSession: ContentItem[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prevTime = new Date(sorted[i - 1].content.timestamp).getTime();
    const currTime = new Date(sorted[i].content.timestamp).getTime();
    const gapSeconds = (currTime - prevTime) / 1000;

    if (gapSeconds > 30) {
      // 30+ second gap = new session
      if (currentSession.length > 0) {
        sessions.push(currentSession);
      }
      currentSession = [sorted[i]];
    } else {
      currentSession.push(sorted[i]);
    }
  }

  // Don't forget the last session
  if (currentSession.length > 0) {
    sessions.push(currentSession);
  }

  return sessions;
}

/**
 * Get the duration of a session in seconds
 */
export function getSessionDuration(session: ContentItem[]): number {
  if (session.length < 2) return 0;

  const startTime = new Date(session[0].content.timestamp).getTime();
  const endTime = new Date(session[session.length - 1].content.timestamp).getTime();

  return (endTime - startTime) / 1000;
}
