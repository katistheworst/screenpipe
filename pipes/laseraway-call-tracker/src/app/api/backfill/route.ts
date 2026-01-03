// ============================================
// Backfill API Route
// Process historical data for testing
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
  getStats,
} from "@/lib/store/database";
import { CaptureResult, CapturedInteraction } from "@/lib/types";

interface BackfillResult extends CaptureResult {
  timeRange: {
    start: string;
    end: string;
  };
  duration: number;
  sources: {
    audio: number;
    ocr_8x8: number;
    ocr_commerce: number;
    ocr_leads: number;
  };
  groups: {
    phoneLinked: number;
    nameLinked: number;
  };
  errors: string[];
}

/**
 * POST /api/backfill - Run backfill for a time range
 *
 * Body:
 * {
 *   "hoursBack": 24,           // How many hours back to process (default: 24)
 *   "endTime": "2024-01-15T18:00:00Z",  // Optional end time (default: now)
 *   "dryRun": false,           // If true, don't sync to Notion
 *   "skipNotion": false,       // If true, save to DB but don't sync to Notion
 *   "sources": ["audio", "ocr_8x8", "ocr_commerce", "ocr_leads"]  // Optional: filter sources
 * }
 */
export async function POST(request: Request) {
  const startTime = Date.now();
  const errors: string[] = [];

  try {
    const body = await request.json();
    const {
      hoursBack = 24,
      endTime: endTimeStr,
      dryRun = false,
      skipNotion = false,
      sources = ["audio", "ocr_8x8", "ocr_commerce", "ocr_leads"]
    } = body;

    // Load settings
    const settings = await settingsStore.loadPipeSettings();

    // Validate Notion config if not dry run and not skipping Notion
    if (!dryRun && !skipNotion) {
      if (!settings.notionApiKey || !settings.notionDatabaseId) {
        return NextResponse.json(
          {
            error: "Notion not configured",
            message: "Please configure Notion API key and database ID, or use dryRun=true or skipNotion=true"
          },
          { status: 400 }
        );
      }
    }

    // Calculate time range
    const endTime = endTimeStr ? new Date(endTimeStr) : new Date();
    const startTimeRange = new Date(endTime.getTime() - hoursBack * 60 * 60 * 1000);

    console.log('=== Starting backfill ===');
    console.log(`Time range: ${startTimeRange.toISOString()} to ${endTime.toISOString()}`);
    console.log(`Hours back: ${hoursBack}`);
    console.log(`Dry run: ${dryRun}`);
    console.log(`Skip Notion: ${skipNotion}`);
    console.log(`Sources: ${sources.join(', ')}`);

    // ============================================
    // PHASE 1: CAPTURE FROM ALL SOURCES
    // ============================================
    console.log('Phase 1: Capturing from sources...');

    const capturePromises: Promise<CapturedInteraction[]>[] = [];
    const sourceResults: { audio: number; ocr_8x8: number; ocr_commerce: number; ocr_leads: number } = {
      audio: 0,
      ocr_8x8: 0,
      ocr_commerce: 0,
      ocr_leads: 0
    };

    if (sources.includes("audio")) {
      capturePromises.push(
        captureAudio(startTimeRange, endTime, settings)
          .then(results => { sourceResults.audio = results.length; return results; })
          .catch(err => { errors.push(`Audio capture error: ${err}`); return []; })
      );
    }

    if (sources.includes("ocr_8x8")) {
      capturePromises.push(
        capture8x8(startTimeRange, endTime, settings)
          .then(results => { sourceResults.ocr_8x8 = results.length; return results; })
          .catch(err => { errors.push(`8x8 OCR capture error: ${err}`); return []; })
      );
    }

    if (sources.includes("ocr_commerce")) {
      capturePromises.push(
        captureCommerce(startTimeRange, endTime, settings)
          .then(results => { sourceResults.ocr_commerce = results.length; return results; })
          .catch(err => { errors.push(`Commerce OCR capture error: ${err}`); return []; })
      );
    }

    if (sources.includes("ocr_leads")) {
      capturePromises.push(
        captureLeads(startTimeRange, endTime, settings)
          .then(results => { sourceResults.ocr_leads = results.length; return results; })
          .catch(err => { errors.push(`Leads OCR capture error: ${err}`); return []; })
      );
    }

    const captureResults = await Promise.all(capturePromises);
    const allCaptures = captureResults.flat();

    console.log(`Captured: ${allCaptures.length} total`);
    console.log(`  - Audio: ${sourceResults.audio}`);
    console.log(`  - 8x8 OCR: ${sourceResults.ocr_8x8}`);
    console.log(`  - Commerce OCR: ${sourceResults.ocr_commerce}`);
    console.log(`  - Leads OCR: ${sourceResults.ocr_leads}`);

    if (allCaptures.length === 0) {
      return NextResponse.json({
        message: "No data captured in time range",
        timeRange: {
          start: startTimeRange.toISOString(),
          end: endTime.toISOString()
        },
        captured: 0,
        relevant: 0,
        sources: sourceResults,
        errors
      });
    }

    // ============================================
    // PHASE 2: RELEVANCE FILTERING
    // ============================================
    console.log('Phase 2: Filtering relevant interactions...');

    const relevantInteractions = await filterRelevantInteractions(allCaptures, settings);

    console.log(`Relevant: ${relevantInteractions.length} of ${allCaptures.length}`);

    if (relevantInteractions.length === 0) {
      return NextResponse.json({
        message: "No client interactions detected in captured data",
        timeRange: {
          start: startTimeRange.toISOString(),
          end: endTime.toISOString()
        },
        captured: allCaptures.length,
        relevant: 0,
        sources: sourceResults,
        errors
      });
    }

    // ============================================
    // PHASE 3: SAVE INTERACTIONS TO DATABASE
    // ============================================
    if (!dryRun) {
      console.log('Phase 3: Saving interactions to database...');

      for (const interaction of relevantInteractions) {
        try {
          saveInteraction(interaction);

          if (interaction.primaryPhone) {
            const customerId = upsertCustomer(
              interaction.primaryPhone,
              interaction.clientName?.value || null,
              interaction.clientName?.confidence || 0,
              interaction.clinicLocation || undefined
            );

            if (interaction.quoteAmount || interaction.leadClassification) {
              updateCustomerMetrics(
                interaction.primaryPhone,
                interaction.quoteAmount || undefined,
                interaction.leadClassification?.temperature,
                interaction.leadClassification?.bookingLikelihood
              );
            }

            for (const item of interaction.actionItems) {
              saveActionItem(item, interaction.id, customerId);
            }
          }
        } catch (err) {
          errors.push(`Error saving interaction ${interaction.id}: ${err}`);
        }
      }
    }

    // ============================================
    // PHASE 4: PHONE-BASED LINKING
    // ============================================
    console.log('Phase 4: Linking by phone number...');

    const { phoneLinked, unlinked } = await linkByPhone(relevantInteractions);

    console.log(`Phone-linked: ${phoneLinked.length} groups`);
    console.log(`Unlinked: ${unlinked.length} interactions`);

    // ============================================
    // PHASE 5: NAME-BASED FALLBACK
    // ============================================
    console.log('Phase 5: Name-based fallback linking...');

    const { nameLinked, stillUnlinked } = await linkByNameFallback(unlinked);

    console.log(`Name-linked: ${nameLinked.length} groups`);
    console.log(`Still unlinked: ${stillUnlinked.length} interactions`);

    // ============================================
    // PHASE 6: SAVE GROUPS & SYNC
    // ============================================
    const results: CaptureResult = {
      captured: allCaptures.length,
      relevant: relevantInteractions.length,
      autoSynced: 0,
      sentToReview: 0,
      unlinked: stillUnlinked.length
    };

    if (!dryRun) {
      console.log('Phase 6: Saving groups and syncing...');

      // Process phone-linked groups
      for (const group of phoneLinked) {
        try {
          saveLinkedGroup(group);

          if (!skipNotion && group.linkingConfidence >= settings.autoSyncThreshold) {
            try {
              await syncToNotion(group, settings);
              results.autoSynced++;
              console.log(`Synced: ${group.mergedData.clientName.value || 'Unknown'} (${group.primaryPhone})`);
            } catch (syncErr) {
              errors.push(`Notion sync error for ${group.id}: ${syncErr}`);
              addToReviewQueueDB(group.id, 'Sync failed: ' + String(syncErr));
              results.sentToReview++;
            }
          } else {
            addToReviewQueueDB(group.id, skipNotion ? 'Notion sync skipped' : 'Low confidence');
            results.sentToReview++;
          }
        } catch (err) {
          errors.push(`Error processing group ${group.id}: ${err}`);
        }
      }

      // Process name-linked groups
      for (const group of nameLinked) {
        try {
          saveLinkedGroup(group);

          if (!skipNotion && !settings.requireReviewForNameMatched) {
            try {
              await syncToNotion(group, settings);
              results.autoSynced++;
            } catch (syncErr) {
              errors.push(`Notion sync error for ${group.id}: ${syncErr}`);
              addToReviewQueueDB(group.id, 'Sync failed: ' + String(syncErr));
              results.sentToReview++;
            }
          } else {
            addToReviewQueueDB(group.id, 'Name-only match - verification required');
            results.sentToReview++;
          }
        } catch (err) {
          errors.push(`Error processing group ${group.id}: ${err}`);
        }
      }
    }

    const duration = Date.now() - startTime;

    // Get final stats
    const stats = !dryRun ? getStats() : null;

    console.log('=== Backfill complete ===');

    const response: BackfillResult = {
      ...results,
      timeRange: {
        start: startTimeRange.toISOString(),
        end: endTime.toISOString()
      },
      duration,
      sources: sourceResults,
      groups: {
        phoneLinked: phoneLinked.length,
        nameLinked: nameLinked.length
      },
      errors
    };

    return NextResponse.json({
      message: dryRun ? "Dry run complete - no data saved" : "Backfill complete",
      ...response,
      stats
    });

  } catch (error) {
    console.error("Backfill error:", error);
    return NextResponse.json(
      {
        error: `Backfill failed: ${error}`,
        duration: Date.now() - startTime,
        errors
      },
      { status: 500 }
    );
  }
}

/**
 * GET /api/backfill - Get backfill status and stats
 */
export async function GET() {
  try {
    const stats = getStats();

    return NextResponse.json({
      message: "Backfill endpoint ready",
      stats,
      usage: {
        method: "POST",
        body: {
          hoursBack: "Number of hours to process (default: 24)",
          endTime: "End time ISO string (default: now)",
          dryRun: "If true, capture and analyze but don't save (default: false)",
          skipNotion: "If true, save to DB but skip Notion sync (default: false)",
          sources: "Array of sources to capture: audio, ocr_8x8, ocr_commerce, ocr_leads"
        },
        examples: [
          {
            description: "Process last 24 hours",
            body: { hoursBack: 24 }
          },
          {
            description: "Dry run last 8 hours",
            body: { hoursBack: 8, dryRun: true }
          },
          {
            description: "Process last week, audio only, skip Notion",
            body: { hoursBack: 168, skipNotion: true, sources: ["audio"] }
          }
        ]
      }
    });

  } catch (error) {
    console.error("Error getting backfill status:", error);
    return NextResponse.json(
      { error: `Failed to get status: ${error}` },
      { status: 500 }
    );
  }
}
