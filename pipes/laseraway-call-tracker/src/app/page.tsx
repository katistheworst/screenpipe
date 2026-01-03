"use client";

import { useState, useEffect } from "react";

interface Settings {
  ollamaBaseUrl: string;
  aiModel: string;
  notionApiKey: string;
  notionDatabaseId: string;
  notionSyncEnabled: boolean;
  notionDryRun: boolean;
  workHoursStart: string;
  workHoursEnd: string;
  phoneMatchConfidenceThreshold: number;
  autoSyncThreshold: number;
  autoSyncPhoneMatched: boolean;
  requireReviewForNameMatched: boolean;
}

interface ReviewStats {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  merged: number;
}

export default function Home() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [isConfigured, setIsConfigured] = useState(false);
  const [reviewStats, setReviewStats] = useState<ReviewStats | null>(null);
  const [status, setStatus] = useState<string>("");
  const [loading, setLoading] = useState(true);

  // Load settings on mount
  useEffect(() => {
    loadSettings();
    loadReviewStats();
  }, []);

  async function loadSettings() {
    try {
      const res = await fetch("/api/settings");
      const data = await res.json();
      setSettings(data.settings);
      setIsConfigured(data.isConfigured);
    } catch (error) {
      console.error("Failed to load settings:", error);
    } finally {
      setLoading(false);
    }
  }

  async function loadReviewStats() {
    try {
      const res = await fetch("/api/review");
      const data = await res.json();
      setReviewStats(data.stats);
    } catch (error) {
      console.error("Failed to load review stats:", error);
    }
  }

  async function updateSetting(key: string, value: unknown) {
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: value }),
      });

      if (res.ok) {
        setStatus(`Updated ${key}`);
        loadSettings();
      } else {
        setStatus(`Failed to update ${key}`);
      }
    } catch (error) {
      setStatus(`Error: ${error}`);
    }
  }

  async function validateNotion() {
    setStatus("Validating Notion connection...");
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "validate" }),
      });

      const data = await res.json();
      setStatus(data.message);
    } catch (error) {
      setStatus(`Validation error: ${error}`);
    }
  }

  async function initializeDatabase() {
    setStatus("Initializing Notion database...");
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "initialize" }),
      });

      const data = await res.json();
      setStatus(data.message);
    } catch (error) {
      setStatus(`Initialization error: ${error}`);
    }
  }

  async function triggerCapture() {
    setStatus("Running capture...");
    try {
      const res = await fetch("/api/capture");
      const data = await res.json();
      setStatus(`Capture complete: ${JSON.stringify(data)}`);
      loadReviewStats();
    } catch (error) {
      setStatus(`Capture error: ${error}`);
    }
  }

  if (loading) {
    return (
      <div style={{ padding: "20px", fontFamily: "system-ui" }}>
        <h1>LaserAway Call Tracker</h1>
        <p>Loading...</p>
      </div>
    );
  }

  return (
    <div style={{ padding: "20px", fontFamily: "system-ui", maxWidth: "800px" }}>
      <h1>LaserAway Call Tracker</h1>

      {/* Status Banner */}
      <div style={{
        padding: "10px",
        marginBottom: "20px",
        backgroundColor: isConfigured ? "#e6ffe6" : "#fff3e6",
        borderRadius: "4px"
      }}>
        {isConfigured ? (
          <span>✅ Configured and ready</span>
        ) : (
          <span>⚠️ Please configure Notion settings below</span>
        )}
      </div>

      {/* Status Message */}
      {status && (
        <div style={{
          padding: "10px",
          marginBottom: "20px",
          backgroundColor: "#f0f0f0",
          borderRadius: "4px"
        }}>
          {status}
        </div>
      )}

      {/* Quick Actions */}
      <section style={{ marginBottom: "30px" }}>
        <h2>Quick Actions</h2>
        <button
          onClick={triggerCapture}
          style={{ marginRight: "10px", padding: "10px 20px" }}
        >
          Run Capture Now
        </button>
        <button
          onClick={validateNotion}
          style={{ marginRight: "10px", padding: "10px 20px" }}
        >
          Validate Notion
        </button>
        <button
          onClick={initializeDatabase}
          style={{ padding: "10px 20px" }}
        >
          Initialize Database
        </button>
      </section>

      {/* Review Stats */}
      {reviewStats && (
        <section style={{ marginBottom: "30px" }}>
          <h2>Review Queue</h2>
          <div style={{ display: "flex", gap: "20px" }}>
            <div style={{ padding: "10px", backgroundColor: "#fff3e6", borderRadius: "4px" }}>
              <strong>{reviewStats.pending}</strong> Pending
            </div>
            <div style={{ padding: "10px", backgroundColor: "#e6ffe6", borderRadius: "4px" }}>
              <strong>{reviewStats.approved}</strong> Approved
            </div>
            <div style={{ padding: "10px", backgroundColor: "#ffe6e6", borderRadius: "4px" }}>
              <strong>{reviewStats.rejected}</strong> Rejected
            </div>
            <div style={{ padding: "10px", backgroundColor: "#f0f0f0", borderRadius: "4px" }}>
              <strong>{reviewStats.merged}</strong> Merged
            </div>
            <div style={{ padding: "10px", backgroundColor: "#f0f0f0", borderRadius: "4px" }}>
              <strong>{reviewStats.total}</strong> Total
            </div>
          </div>
        </section>
      )}

      {/* Notion Settings */}
      <section style={{ marginBottom: "30px" }}>
        <h2>Notion Settings</h2>

        <div style={{ marginBottom: "15px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <input
              type="checkbox"
              defaultChecked={settings?.notionSyncEnabled ?? true}
              onChange={(e) => updateSetting("notionSyncEnabled", e.target.checked)}
            />
            Enable Notion sync (writes)
          </label>
        </div>

        <div style={{ marginBottom: "15px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <input
              type="checkbox"
              defaultChecked={settings?.notionDryRun ?? false}
              onChange={(e) => updateSetting("notionDryRun", e.target.checked)}
            />
            Dry-run (do not write to Notion)
          </label>
        </div>

        <div style={{ marginBottom: "15px" }}>
          <label style={{ display: "block", marginBottom: "5px" }}>
            Notion API Key:
          </label>
          <input
            type="password"
            placeholder="secret_..."
            style={{ width: "100%", padding: "8px" }}
            onChange={(e) => updateSetting("notionApiKey", e.target.value)}
          />
        </div>

        <div style={{ marginBottom: "15px" }}>
          <label style={{ display: "block", marginBottom: "5px" }}>
            Notion Database ID:
          </label>
          <input
            type="text"
            placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            defaultValue={settings?.notionDatabaseId || ""}
            style={{ width: "100%", padding: "8px" }}
            onBlur={(e) => updateSetting("notionDatabaseId", e.target.value)}
          />
        </div>
      </section>

      {/* AI Settings */}
      <section style={{ marginBottom: "30px" }}>
        <h2>AI Settings</h2>

        <div style={{ marginBottom: "15px" }}>
          <label style={{ display: "block", marginBottom: "5px" }}>
            Ollama URL:
          </label>
          <input
            type="text"
            defaultValue={settings?.ollamaBaseUrl || "http://localhost:11434"}
            style={{ width: "100%", padding: "8px" }}
            onBlur={(e) => updateSetting("ollamaBaseUrl", e.target.value)}
          />
        </div>

        <div style={{ marginBottom: "15px" }}>
          <label style={{ display: "block", marginBottom: "5px" }}>
            AI Model:
          </label>
          <input
            type="text"
            defaultValue={settings?.aiModel || "qwen2.5:7b"}
            style={{ width: "100%", padding: "8px" }}
            onBlur={(e) => updateSetting("aiModel", e.target.value)}
          />
        </div>
      </section>

      {/* Work Hours */}
      <section style={{ marginBottom: "30px" }}>
        <h2>Work Hours</h2>
        <div style={{ display: "flex", gap: "20px" }}>
          <div>
            <label style={{ display: "block", marginBottom: "5px" }}>
              Start:
            </label>
            <input
              type="time"
              defaultValue={settings?.workHoursStart || "08:00"}
              style={{ padding: "8px" }}
              onChange={(e) => updateSetting("workHoursStart", e.target.value)}
            />
          </div>
          <div>
            <label style={{ display: "block", marginBottom: "5px" }}>
              End:
            </label>
            <input
              type="time"
              defaultValue={settings?.workHoursEnd || "18:00"}
              style={{ padding: "8px" }}
              onChange={(e) => updateSetting("workHoursEnd", e.target.value)}
            />
          </div>
        </div>
      </section>

      {/* Confidence Thresholds */}
      <section style={{ marginBottom: "30px" }}>
        <h2>Confidence Settings</h2>

        <div style={{ marginBottom: "15px" }}>
          <label style={{ display: "block", marginBottom: "5px" }}>
            Auto-sync Threshold: {settings?.autoSyncThreshold || 80}%
          </label>
          <input
            type="range"
            min="0"
            max="100"
            defaultValue={settings?.autoSyncThreshold || 80}
            style={{ width: "100%" }}
            onChange={(e) => updateSetting("autoSyncThreshold", parseInt(e.target.value))}
          />
        </div>

        <div style={{ marginBottom: "15px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <input
              type="checkbox"
              defaultChecked={settings?.autoSyncPhoneMatched ?? true}
              onChange={(e) => updateSetting("autoSyncPhoneMatched", e.target.checked)}
            />
            Auto-sync phone-matched interactions
          </label>
        </div>

        <div style={{ marginBottom: "15px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <input
              type="checkbox"
              defaultChecked={settings?.requireReviewForNameMatched ?? true}
              onChange={(e) => updateSetting("requireReviewForNameMatched", e.target.checked)}
            />
            Require review for name-only matches
          </label>
        </div>
      </section>

      {/* Footer */}
      <footer style={{ marginTop: "40px", color: "#666", fontSize: "14px" }}>
        <p>
          Cron runs every 2 minutes during work hours.
          Phone numbers are used as the primary key for linking interactions.
        </p>
      </footer>
    </div>
  );
}
