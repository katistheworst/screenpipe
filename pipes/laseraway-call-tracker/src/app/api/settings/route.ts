// ============================================
// Settings API Route
// Manage pipe settings
// ============================================

import { NextResponse } from "next/server";
import { settingsStore } from "@/lib/store/settings-store";
import { initializeNotionDatabase, validateNotionCredentials } from "@/lib/sync/notion";
import { LaserAwaySettings } from "@/lib/types";

/**
 * GET /api/settings - Get current settings
 */
export async function GET() {
  try {
    const settings = await settingsStore.loadPipeSettings();

    // Don't expose full API key
    const safeSettings = {
      ...settings,
      notionApiKey: settings.notionApiKey ? '***configured***' : '',
    };

    return NextResponse.json({
      settings: safeSettings,
      isConfigured: settingsStore.isConfigured()
    });

  } catch (error) {
    console.error("Error loading settings:", error);
    return NextResponse.json(
      { error: `Failed to load settings: ${error}` },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/settings - Update settings
 */
export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const updates: Partial<LaserAwaySettings> = {};

    // Validate and apply updates
    if (body.ollamaBaseUrl !== undefined) {
      updates.ollamaBaseUrl = body.ollamaBaseUrl;
    }

    if (body.aiModel !== undefined) {
      updates.aiModel = body.aiModel;
    }

    if (body.notionApiKey !== undefined) {
      updates.notionApiKey = body.notionApiKey;
    }

    if (body.notionDatabaseId !== undefined) {
      updates.notionDatabaseId = body.notionDatabaseId;
    }

    if (body.notionSyncEnabled !== undefined) {
      updates.notionSyncEnabled = Boolean(body.notionSyncEnabled);
    }

    if (body.notionDryRun !== undefined) {
      updates.notionDryRun = Boolean(body.notionDryRun);
    }

    if (body.workHoursStart !== undefined) {
      // Validate time format
      if (/^\d{2}:\d{2}$/.test(body.workHoursStart)) {
        updates.workHoursStart = body.workHoursStart;
      }
    }

    if (body.workHoursEnd !== undefined) {
      if (/^\d{2}:\d{2}$/.test(body.workHoursEnd)) {
        updates.workHoursEnd = body.workHoursEnd;
      }
    }

    if (body.phoneMatchConfidenceThreshold !== undefined) {
      updates.phoneMatchConfidenceThreshold = Math.max(0, Math.min(100, body.phoneMatchConfidenceThreshold));
    }

    if (body.autoSyncThreshold !== undefined) {
      updates.autoSyncThreshold = Math.max(0, Math.min(100, body.autoSyncThreshold));
    }

    if (body.reviewQueueThreshold !== undefined) {
      updates.reviewQueueThreshold = Math.max(0, Math.min(100, body.reviewQueueThreshold));
    }

    if (body.autoSyncPhoneMatched !== undefined) {
      updates.autoSyncPhoneMatched = Boolean(body.autoSyncPhoneMatched);
    }

    if (body.requireReviewForNameMatched !== undefined) {
      updates.requireReviewForNameMatched = Boolean(body.requireReviewForNameMatched);
    }

    // Save updates
    await settingsStore.savePipeSettings(updates);

    return NextResponse.json({
      message: "Settings updated",
      updated: Object.keys(updates)
    });

  } catch (error) {
    console.error("Error updating settings:", error);
    return NextResponse.json(
      { error: `Failed to update settings: ${error}` },
      { status: 500 }
    );
  }
}

/**
 * POST /api/settings/validate - Validate Notion connection
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = body.action;

    if (action === 'validate') {
      // Validate Notion credentials
      const settings = await settingsStore.loadPipeSettings();

      if (!settings.notionSyncEnabled || settings.notionDryRun) {
        return NextResponse.json({
          valid: false,
          message: settings.notionDryRun
            ? 'Notion validation skipped (dry-run enabled)'
            : 'Notion validation skipped (sync disabled)'
        });
      }

      const isValid = await validateNotionCredentials(settings);

      return NextResponse.json({
        valid: isValid,
        message: isValid ? 'Notion connection successful' : 'Notion connection failed'
      });
    }

    if (action === 'initialize') {
      // Initialize Notion database schema
      const settings = await settingsStore.loadPipeSettings();

      if (!settings.notionSyncEnabled || settings.notionDryRun) {
        return NextResponse.json({
          success: false,
          message: settings.notionDryRun
            ? 'Notion initialization skipped (dry-run enabled)'
            : 'Notion initialization skipped (sync disabled)'
        });
      }

      const success = await initializeNotionDatabase(settings);

      return NextResponse.json({
        success,
        message: success ? 'Database initialized' : 'Failed to initialize database'
      });
    }

    return NextResponse.json(
      { error: 'Unknown action' },
      { status: 400 }
    );

  } catch (error) {
    console.error("Error in settings action:", error);
    return NextResponse.json(
      { error: `Action failed: ${error}` },
      { status: 500 }
    );
  }
}
