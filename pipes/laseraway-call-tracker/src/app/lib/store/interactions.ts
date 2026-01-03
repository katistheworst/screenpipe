import * as fs from 'fs';
import * as path from 'path';
import { CapturedInteraction, LinkedInteractionGroup, ReviewQueueItem } from "../types";

// Data directory for persistent storage
const DATA_DIR = path.join(process.cwd(), 'data');

// Ensure data directory exists
function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

// ============================================
// Raw Captures Storage
// ============================================

const RAW_CAPTURES_FILE = path.join(DATA_DIR, 'raw-captures.json');

export async function loadRawCaptures(): Promise<CapturedInteraction[]> {
  ensureDataDir();

  try {
    if (fs.existsSync(RAW_CAPTURES_FILE)) {
      const data = fs.readFileSync(RAW_CAPTURES_FILE, 'utf-8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error('Error loading raw captures:', error);
  }

  return [];
}

export async function saveRawCaptures(captures: CapturedInteraction[]): Promise<void> {
  ensureDataDir();

  try {
    // Keep only last 7 days of captures to prevent file from growing too large
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const recentCaptures = captures.filter(c =>
      new Date(c.timestamp) > sevenDaysAgo
    );

    fs.writeFileSync(RAW_CAPTURES_FILE, JSON.stringify(recentCaptures, null, 2));
  } catch (error) {
    console.error('Error saving raw captures:', error);
    throw error;
  }
}

export async function addRawCapture(capture: CapturedInteraction): Promise<void> {
  const captures = await loadRawCaptures();
  captures.push(capture);
  await saveRawCaptures(captures);
}

// ============================================
// Phone Index Storage (for quick lookups)
// ============================================

const PHONE_INDEX_FILE = path.join(DATA_DIR, 'phone-index.json');

interface PhoneIndex {
  [phoneNumber: string]: string[];  // phone -> interaction IDs
}

export async function loadPhoneIndex(): Promise<PhoneIndex> {
  ensureDataDir();

  try {
    if (fs.existsSync(PHONE_INDEX_FILE)) {
      const data = fs.readFileSync(PHONE_INDEX_FILE, 'utf-8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error('Error loading phone index:', error);
  }

  return {};
}

export async function savePhoneIndex(index: PhoneIndex): Promise<void> {
  ensureDataDir();

  try {
    fs.writeFileSync(PHONE_INDEX_FILE, JSON.stringify(index, null, 2));
  } catch (error) {
    console.error('Error saving phone index:', error);
    throw error;
  }
}

export async function addToPhoneIndex(phone: string, interactionId: string): Promise<void> {
  const index = await loadPhoneIndex();

  if (!index[phone]) {
    index[phone] = [];
  }

  if (!index[phone].includes(interactionId)) {
    index[phone].push(interactionId);
  }

  await savePhoneIndex(index);
}

// ============================================
// Linked Interactions Storage
// ============================================

const LINKED_INTERACTIONS_FILE = path.join(DATA_DIR, 'linked-interactions.json');

export async function loadLinkedInteractions(): Promise<LinkedInteractionGroup[]> {
  ensureDataDir();

  try {
    if (fs.existsSync(LINKED_INTERACTIONS_FILE)) {
      const data = fs.readFileSync(LINKED_INTERACTIONS_FILE, 'utf-8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error('Error loading linked interactions:', error);
  }

  return [];
}

export async function saveLinkedInteractions(groups: LinkedInteractionGroup[]): Promise<void> {
  ensureDataDir();

  try {
    // Keep only last 30 days
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const recentGroups = groups.filter(g =>
      new Date(g.lastUpdated) > thirtyDaysAgo
    );

    fs.writeFileSync(LINKED_INTERACTIONS_FILE, JSON.stringify(recentGroups, null, 2));
  } catch (error) {
    console.error('Error saving linked interactions:', error);
    throw error;
  }
}

export async function addLinkedInteraction(group: LinkedInteractionGroup): Promise<void> {
  const groups = await loadLinkedInteractions();

  // Check if group with same phone already exists
  const existingIndex = groups.findIndex(g =>
    g.primaryPhone === group.primaryPhone && g.primaryPhone !== 'UNKNOWN'
  );

  if (existingIndex >= 0) {
    // Merge with existing group
    groups[existingIndex] = mergeGroups(groups[existingIndex], group);
  } else {
    groups.push(group);
  }

  await saveLinkedInteractions(groups);
}

function mergeGroups(existing: LinkedInteractionGroup, newGroup: LinkedInteractionGroup): LinkedInteractionGroup {
  return {
    ...existing,
    interactions: [...existing.interactions, ...newGroup.interactions],
    mergedData: {
      ...existing.mergedData,
      treatments: [...new Set([...existing.mergedData.treatments, ...newGroup.mergedData.treatments])],
      treatmentAreas: [...new Set([...existing.mergedData.treatmentAreas, ...newGroup.mergedData.treatmentAreas])],
      highestQuote: Math.max(
        existing.mergedData.highestQuote || 0,
        newGroup.mergedData.highestQuote || 0
      ) || null,
      allQuotes: [...existing.mergedData.allQuotes, ...newGroup.mergedData.allQuotes],
      objections: [...new Set([...existing.mergedData.objections, ...newGroup.mergedData.objections])],
      competitiveMentions: [...new Set([...existing.mergedData.competitiveMentions, ...newGroup.mergedData.competitiveMentions])],
      conversationSummary: `${existing.mergedData.conversationSummary} ${newGroup.mergedData.conversationSummary}`.trim(),
    },
    lastUpdated: new Date().toISOString(),
  };
}

// ============================================
// Review Queue Storage
// ============================================

const REVIEW_QUEUE_FILE = path.join(DATA_DIR, 'review-queue.json');

export async function loadReviewQueue(): Promise<ReviewQueueItem[]> {
  ensureDataDir();

  try {
    if (fs.existsSync(REVIEW_QUEUE_FILE)) {
      const data = fs.readFileSync(REVIEW_QUEUE_FILE, 'utf-8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error('Error loading review queue:', error);
  }

  return [];
}

export async function saveReviewQueue(items: ReviewQueueItem[]): Promise<void> {
  ensureDataDir();

  try {
    fs.writeFileSync(REVIEW_QUEUE_FILE, JSON.stringify(items, null, 2));
  } catch (error) {
    console.error('Error saving review queue:', error);
    throw error;
  }
}

export async function addToReviewQueue(
  group: LinkedInteractionGroup,
  reason: string
): Promise<void> {
  const queue = await loadReviewQueue();

  const item: ReviewQueueItem = {
    id: `review-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    group,
    reason,
    createdAt: new Date().toISOString(),
    reviewed: false,
  };

  queue.push(item);
  await saveReviewQueue(queue);
}

export async function markReviewed(
  itemId: string,
  action: 'approved' | 'rejected' | 'merged'
): Promise<void> {
  const queue = await loadReviewQueue();

  const item = queue.find(i => i.id === itemId);
  if (item) {
    item.reviewed = true;
    item.reviewedAt = new Date().toISOString();
    item.action = action;
  }

  await saveReviewQueue(queue);
}

// ============================================
// Utility: Check if interaction already processed
// ============================================

export async function isAlreadyProcessed(interactionId: string): Promise<boolean> {
  const captures = await loadRawCaptures();
  return captures.some(c => c.id === interactionId);
}

export async function getInteractionsByPhone(phone: string): Promise<CapturedInteraction[]> {
  const index = await loadPhoneIndex();
  const ids = index[phone] || [];

  if (ids.length === 0) return [];

  const captures = await loadRawCaptures();
  return captures.filter(c => ids.includes(c.id));
}
