import { pipe } from "@screenpipe/js";
import { LaserAwaySettings } from "../types";

const PIPE_NAME = "laseraway-call-tracker";

const DEFAULT_SETTINGS: LaserAwaySettings = {
  ollamaBaseUrl: 'http://localhost:11434',
  aiModel: 'qwen2.5:7b',
  notionApiKey: '',
  notionDatabaseId: '',
  // Notion Sync Controls
  notionSyncEnabled: true,
  notionDryRun: false,
  workHoursStart: '08:00',
  workHoursEnd: '18:00',
  phoneMatchConfidenceThreshold: 70,
  autoSyncThreshold: 80,
  reviewQueueThreshold: 50,
  autoSyncPhoneMatched: true,
  requireReviewForNameMatched: true,
};

class SettingsStore {
  private cachedSettings: LaserAwaySettings | null = null;

  async loadPipeSettings(): Promise<LaserAwaySettings> {
    try {
      const settingsManager = pipe.settings;
      const rawSettings = await settingsManager.getAll();

      const pipeSettings = rawSettings.customSettings?.[PIPE_NAME] || {};

      const mergedSettings: LaserAwaySettings = {
        ...DEFAULT_SETTINGS,
        ...pipeSettings
      };

      this.cachedSettings = mergedSettings;
      return mergedSettings;
    } catch (error) {
      console.error('Error loading settings:', error);
      return DEFAULT_SETTINGS;
    }
  }

  async savePipeSettings(settings: Partial<LaserAwaySettings>): Promise<void> {
    try {
      const settingsManager = pipe.settings;
      const rawSettings = await settingsManager.getAll();

      const customSettings = rawSettings.customSettings || {};
      customSettings[PIPE_NAME] = {
        ...(customSettings[PIPE_NAME] || {}),
        ...settings
      };

      await settingsManager.update({ customSettings });

      // Update cache
      this.cachedSettings = {
        ...DEFAULT_SETTINGS,
        ...customSettings[PIPE_NAME]
      };
    } catch (error) {
      console.error('Error saving settings:', error);
      throw error;
    }
  }

  getCachedSettings(): LaserAwaySettings {
    return this.cachedSettings || DEFAULT_SETTINGS;
  }

  isConfigured(): boolean {
    const settings = this.cachedSettings || DEFAULT_SETTINGS;
    if (!settings.notionSyncEnabled || settings.notionDryRun) {
      return true;
    }
    return !!(settings.notionApiKey && settings.notionDatabaseId);
  }
}

export const settingsStore = new SettingsStore();
