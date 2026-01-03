// ============================================
// Review Queue API Route
// Manage items that need manual review
// ============================================

import { NextResponse } from "next/server";
import {
  getPendingReviews,
  approveReview,
  rejectReview,
  mergeReview,
  getReviewStats,
} from "@/lib/sync/review-queue";
import { syncToNotion } from "@/lib/sync/notion";
import { settingsStore } from "@/lib/store/settings-store";
import { getPendingReviews as getPendingReviewsDB } from "@/lib/store/database";

/**
 * GET /api/review - Get review queue
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const filter = url.searchParams.get('filter') || 'pending';

    // Currently only supports pending items from SQLite
    const items = await getPendingReviews();
    const stats = await getReviewStats();

    return NextResponse.json({
      items,
      stats,
      filter
    });

  } catch (error) {
    console.error("Error loading review queue:", error);
    return NextResponse.json(
      { error: `Failed to load review queue: ${error}` },
      { status: 500 }
    );
  }
}

/**
 * POST /api/review - Take action on a review item
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { itemId, action, targetGroupId } = body;

    if (!itemId) {
      return NextResponse.json(
        { error: 'itemId is required' },
        { status: 400 }
      );
    }

    if (!action || !['approve', 'reject', 'merge'].includes(action)) {
      return NextResponse.json(
        { error: 'Valid action required: approve, reject, or merge' },
        { status: 400 }
      );
    }

    // Get the review item from SQLite
    const queue = getPendingReviewsDB();
    const item = queue.find(i => i.id === itemId);

    if (!item) {
      return NextResponse.json(
        { error: 'Review item not found' },
        { status: 404 }
      );
    }

    switch (action) {
      case 'approve':
        const settings = await settingsStore.loadPipeSettings();

        const notionWriteEnabled = settings.notionSyncEnabled && !settings.notionDryRun;
        const notionConfigured = Boolean(settings.notionApiKey && settings.notionDatabaseId);

        if (!notionWriteEnabled) {
          await approveReview(itemId);
          return NextResponse.json({
            message: settings.notionDryRun
              ? 'Review approved (dry-run: Notion sync skipped)'
              : 'Review approved (Notion sync disabled)'
          });
        }

        if (!notionConfigured) {
          return NextResponse.json(
            { error: 'Notion is not configured (configure it, or enable dry-run / disable sync)' },
            { status: 400 }
          );
        }

        try {
          const notionUrl = await syncToNotion(item.group, settings);
          await approveReview(itemId);

          return NextResponse.json({
            message: 'Review approved and synced to Notion',
            notionUrl
          });
        } catch (error) {
          return NextResponse.json(
            { error: `Failed to sync to Notion: ${error}` },
            { status: 500 }
          );
        }

      case 'reject':
        await rejectReview(itemId);
        return NextResponse.json({
          message: 'Review rejected'
        });

      case 'merge':
        if (!targetGroupId) {
          return NextResponse.json(
            { error: 'targetGroupId required for merge action' },
            { status: 400 }
          );
        }

        await mergeReview(itemId, targetGroupId);
        return NextResponse.json({
          message: `Review merged with ${targetGroupId}`
        });

      default:
        return NextResponse.json(
          { error: 'Unknown action' },
          { status: 400 }
        );
    }

  } catch (error) {
    console.error("Error processing review action:", error);
    return NextResponse.json(
      { error: `Failed to process review: ${error}` },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/review - Clean old review items
 * Note: This is a placeholder - actual cleanup happens via database.cleanOldData()
 */
export async function DELETE(_request: Request) {
  try {
    // Cleanup is now handled by the database module's cleanOldData function
    // This endpoint could be expanded to call that function if needed

    return NextResponse.json({
      message: 'Review queue cleanup is now handled automatically by database maintenance',
      note: 'Use the database cleanOldData function for manual cleanup'
    });

  } catch (error) {
    console.error("Error cleaning review queue:", error);
    return NextResponse.json(
      { error: `Failed to clean review queue: ${error}` },
      { status: 500 }
    );
  }
}
