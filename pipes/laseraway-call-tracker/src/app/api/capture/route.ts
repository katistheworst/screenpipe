// ============================================
// Main Capture API Route
// Runs on cron schedule (every 2 minutes)
// ============================================

import { NextResponse } from "next/server";
import { settingsStore } from "@/lib/store/settings-store";
import { captureAudio } from "@/lib/capture/audio";
import { capture8x8 } from "@/lib/capture/ocr-8x8";
import { captureCommerce } from "@/lib/capture/ocr-commerce";
import { captureLeads } from "@/lib/capture/ocr-leads";
import { filterRelevantInteractions } from "@/lib/capture/relevance";
import { linkByPhone, linkByNameFallback } from "@/lib/linking/phone-linker";
import { syncToNotion } from "@/lib/sync/notion";
import {
  saveInteraction,
  saveLinkedGroup,
  addToReviewQueue as addToReviewQueueDB,
  upsertCustomer,
  updateCustomerMetrics,
  saveActionItem,
} from "@/lib/store/database";
import { CaptureResult, LaserAwaySettings } from "@/lib/types";

/**
 * Main capture endpoint - triggered by cron every 2 minutes
 */
export async function GET() {
  try {
    console.log('=== Starting capture cycle ===');

    // Load settings
    const settings = await settingsStore.loadPipeSettings();

    const notionWriteEnabled = settings.notionSyncEnabled && !settings.notionDryRun;
    const notionConfigured = Boolean(settings.notionApiKey && settings.notionDatabaseId);

    // Only require Notion configuration when we're going to write to Notion.
    if (notionWriteEnabled && !notionConfigured) {
      return NextResponse.json(
        {
          error: "notion not configured",
          message: "Configure Notion API key and database ID, or disable Notion sync / enable dry-run"
        },
        { status: 400 }
      );
    }

    // Check work hours
    if (!isWithinWorkHours(settings)) {
      return NextResponse.json({
        message: "outside work hours, skipping capture",
        workHours: {
          start: settings.workHoursStart,
          end: settings.workHoursEnd
        }
      });
    }

    // Time window: last 2 minutes
    const now = new Date();
    const twoMinutesAgo = new Date(now.getTime() - 2 * 60 * 1000);

    console.log(`Capturing from ${twoMinutesAgo.toISOString()} to ${now.toISOString()}`);

    // ============================================
    // PHASE 1: BROAD CAPTURE (parallel)
    // ============================================
    console.log('Phase 1: Capturing from all sources...');

    const [audioData, ocr8x8Data, commerceData, leadsData] = await Promise.all([
      captureAudio(twoMinutesAgo, now, settings),
      capture8x8(twoMinutesAgo, now, settings),
      captureCommerce(twoMinutesAgo, now, settings),
      captureLeads(twoMinutesAgo, now, settings),
    ]);

    const allCaptures = [
      ...audioData,
      ...ocr8x8Data,
      ...commerceData,
      ...leadsData
    ];

    console.log(`Captured: ${allCaptures.length} total`);
    console.log(`  - Audio: ${audioData.length}`);
    console.log(`  - 8x8: ${ocr8x8Data.length}`);
    console.log(`  - Commerce: ${commerceData.length}`);
    console.log(`  - Leads: ${leadsData.length}`);

    if (allCaptures.length === 0) {
      return NextResponse.json({
        message: "no new data captured",
        timestamp: now.toISOString()
      });
    }

    // ============================================
    // PHASE 2: RELEVANCE FILTERING
    // ============================================
    console.log('Phase 2: Filtering relevant interactions...');

    const relevantInteractions = await filterRelevantInteractions(
      allCaptures,
      settings
    );

    console.log(`Relevant: ${relevantInteractions.length} of ${allCaptures.length}`);

    if (relevantInteractions.length === 0) {
      return NextResponse.json({
        message: "no client interactions detected",
        captured: allCaptures.length,
        relevant: 0
      });
    }

    // Save interactions to SQLite (phone index is updated automatically)
    for (const interaction of relevantInteractions) {
      saveInteraction(interaction);

      // Update or create customer record
      if (interaction.primaryPhone) {
        const customerId = upsertCustomer(
          interaction.primaryPhone,
          interaction.clientName?.value || null,
          interaction.clientName?.confidence || 0,
          interaction.clinicLocation || undefined
        );

        // Update customer metrics
        if (interaction.quoteAmount || interaction.leadClassification) {
          updateCustomerMetrics(
            interaction.primaryPhone,
            interaction.quoteAmount || undefined,
            interaction.leadClassification?.temperature,
            interaction.leadClassification?.bookingLikelihood
          );
        }

        // Save action items
        for (const item of interaction.actionItems) {
          saveActionItem(item, interaction.id, customerId);
        }
      }
    }

    // ============================================
    // PHASE 3: PHONE-BASED LINKING
    // ============================================
    console.log('Phase 3: Linking by phone number...');

    const { phoneLinked, unlinked } = await linkByPhone(relevantInteractions);

    console.log(`Phone-linked: ${phoneLinked.length} groups`);
    console.log(`Unlinked: ${unlinked.length} interactions`);

    // ============================================
    // PHASE 4: NAME-BASED FALLBACK
    // ============================================
    console.log('Phase 4: Name-based fallback linking...');

    const { nameLinked, stillUnlinked } = await linkByNameFallback(unlinked);

    console.log(`Name-linked: ${nameLinked.length} groups`);
    console.log(`Still unlinked: ${stillUnlinked.length} interactions`);

    // ============================================
    // PHASE 5: ROUTING & SYNC
    // ============================================
    console.log('Phase 5: Routing and syncing...');

    const results: CaptureResult = {
      captured: allCaptures.length,
      relevant: relevantInteractions.length,
      autoSynced: 0,
      sentToReview: 0,
      unlinked: stillUnlinked.length
    };

    // High confidence (phone-linked) -> Auto-sync if above threshold
    for (const group of phoneLinked) {
      // Save group to SQLite first
      saveLinkedGroup(group);

      const eligibleForAutoSync =
        settings.autoSyncPhoneMatched &&
        group.linkingConfidence >= settings.autoSyncThreshold;

      if (eligibleForAutoSync && notionWriteEnabled) {
        try {
          await syncToNotion(group, settings);
          results.autoSynced++;
          console.log(`Auto-synced: ${group.mergedData.clientName.value || 'Unknown'} (${group.primaryPhone})`);
        } catch (error) {
          console.error(`Failed to sync group ${group.id}:`, error);
          addToReviewQueueDB(group.id, 'Sync failed: ' + String(error));
          results.sentToReview++;
        }
      } else {
        const reason = !eligibleForAutoSync
          ? (settings.autoSyncPhoneMatched
            ? 'Low confidence - needs manual review'
            : 'Auto-sync disabled for phone-matched groups')
          : (settings.notionDryRun
            ? 'Dry-run enabled - Notion sync skipped'
            : 'Notion sync disabled - Notion sync skipped');

        addToReviewQueueDB(group.id, reason);
        results.sentToReview++;
      }
    }

    // Medium confidence (name-linked) -> Always review if setting enabled
    for (const group of nameLinked) {
      // Save group to SQLite first
      saveLinkedGroup(group);

      if (settings.requireReviewForNameMatched || !notionWriteEnabled) {
        addToReviewQueueDB(group.id, 'Name-only match - verification required');
        results.sentToReview++;
      } else {
        try {
          await syncToNotion(group, settings);
          results.autoSynced++;
        } catch (error) {
          console.error(`Failed to sync name-linked group ${group.id}:`, error);
          addToReviewQueueDB(group.id, 'Sync failed: ' + String(error));
          results.sentToReview++;
        }
      }
    }

    // Note: All data is now saved to SQLite automatically above
    // No need for separate JSON file save phase

    console.log('=== Capture cycle complete ===');
    console.log(results);

    return NextResponse.json({
      message: "capture cycle complete",
      timestamp: now.toISOString(),
      ...results
    });

  } catch (error) {
    console.error("Capture error:", error);
    return NextResponse.json(
      { error: `capture failed: ${error}` },
      { status: 500 }
    );
  }
}

/**
 * Check if current time is within configured work hours
 */
function isWithinWorkHours(settings: LaserAwaySettings): boolean {
  const now = new Date();

  const [startHour, startMin] = settings.workHoursStart.split(':').map(Number);
  const [endHour, endMin] = settings.workHoursEnd.split(':').map(Number);

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = startHour * 60 + startMin;
  const endMinutes = endHour * 60 + endMin;

  return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
}
