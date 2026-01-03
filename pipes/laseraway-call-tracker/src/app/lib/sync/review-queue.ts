// ============================================
// Review Queue Module
// Manages interactions that need manual review
// ============================================

import { LinkedInteractionGroup, ReviewQueueItem } from "../types";
import {
  addToReviewQueue as addToReviewQueueDB,
  getPendingReviews as getPendingReviewsDB,
  markReviewComplete,
  getReviewQueueGroupId,
  mergeLinkedGroups,
  getReviewActionCounts,
} from "../store/database";

/**
 * Add a group to the review queue
 */
export async function addToReviewQueue(
  group: LinkedInteractionGroup,
  reason?: string
): Promise<void> {

  // Determine reason if not provided
  const reviewReason = reason || determineReviewReason(group);

  addToReviewQueueDB(group.id, reviewReason);

  console.log(`Added to review queue: ${group.id} - ${reviewReason}`);
}

/**
 * Determine why a group needs review
 */
function determineReviewReason(group: LinkedInteractionGroup): string {
  const reasons: string[] = [];

  // Low linking confidence
  if (group.linkingConfidence < 70) {
    reasons.push('Low linking confidence');
  }

  // Name-based linking (less reliable)
  if (group.linkingMethod === 'name_fallback') {
    reasons.push('Name-based linking (no phone number)');
  }

  // Low name confidence
  if (group.mergedData.clientName.confidence < 60) {
    reasons.push('Low name confidence');
  }

  // Name needs review
  if (group.mergedData.clientName.needsReview) {
    reasons.push('Name extraction uncertain');
  }

  // Missing phone number
  if (group.primaryPhone === 'UNKNOWN') {
    reasons.push('No phone number found');
  }

  return reasons.length > 0 ? reasons.join('; ') : 'Manual review requested';
}

/**
 * Get pending review items
 */
export async function getPendingReviews(): Promise<ReviewQueueItem[]> {
  return getPendingReviewsDB();
}

/**
 * Approve a review item (sync to Notion)
 */
export async function approveReview(itemId: string): Promise<void> {
  markReviewComplete(itemId, 'approved');
  console.log(`Review approved: ${itemId}`);
}

/**
 * Reject a review item (don't sync)
 */
export async function rejectReview(itemId: string): Promise<void> {
  markReviewComplete(itemId, 'rejected');
  console.log(`Review rejected: ${itemId}`);
}

/**
 * Merge a review item with another group
 */
export async function mergeReview(
  itemId: string,
  targetGroupId: string
): Promise<void> {
  const sourceGroupId = getReviewQueueGroupId(itemId);
  if (!sourceGroupId) {
    throw new Error('Review item not found');
  }

  // Perform the merge at the DB level (recomputes merged_data from combined interactions)
  mergeLinkedGroups(sourceGroupId, targetGroupId);
  markReviewComplete(itemId, 'merged');
  console.log(`Review merged: ${itemId} (${sourceGroupId}) -> ${targetGroupId}`);
}

/**
 * Get review queue statistics from database
 */
export async function getReviewStats(): Promise<{
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  merged: number;
}> {
  const counts = getReviewActionCounts();
  return counts;
}
