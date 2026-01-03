// ============================================
// SQLite Database Module
// Persistent storage for all tracker data
// ============================================

import Database from 'better-sqlite3';
import * as path from 'path';
import * as fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import {
  CapturedInteraction,
  LinkedInteractionGroup,
  ReviewQueueItem,
  ActionItem,
} from '../types';

import { mergeInteractionData } from '../linking/phone-linker';

// Database path
const DATA_DIR = path.join(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'tracker.db');

// Singleton database instance
let db: Database.Database | null = null;

/**
 * Get or create database connection
 */
export function getDatabase(): Database.Database {
  if (db) return db;

  // Ensure data directory exists
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  // Initialize schema
  initializeSchema(db);

  return db;
}

/**
 * Initialize database schema
 */
function initializeSchema(db: Database.Database): void {
  db.exec(`
    -- Customers table (aggregated from interactions)
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      phone_number TEXT UNIQUE,
      name TEXT,
      name_confidence INTEGER DEFAULT 0,
      name_verified INTEGER DEFAULT 0,
      email TEXT,
      first_seen TEXT NOT NULL,
      last_seen TEXT NOT NULL,
      total_interactions INTEGER DEFAULT 0,
      total_quotes REAL DEFAULT 0,
      highest_quote REAL,
      preferred_location TEXT,
      lead_temperature TEXT DEFAULT 'cold',
      booking_likelihood INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Interactions table (individual captures)
    CREATE TABLE IF NOT EXISTS interactions (
      id TEXT PRIMARY KEY,
      customer_id TEXT,
      timestamp TEXT NOT NULL,
      source TEXT NOT NULL,
      raw_content TEXT NOT NULL,
      primary_phone TEXT,

      -- Extracted data (JSON)
      phone_numbers TEXT,
      client_name TEXT,
      treatments TEXT,
      treatment_area TEXT,
      quote_amount REAL,
      date_quoted TEXT,
      clinic_location TEXT,
      objections TEXT,
      competitive_mentions TEXT,
      urgency_level TEXT,
      next_steps TEXT,
      follow_up_date TEXT,
      conversation_summary TEXT,

      -- Analytics (JSON)
      sentiment TEXT,
      detected_intents TEXT,
      speaker_metrics TEXT,
      predictive_insights TEXT,
      lead_classification TEXT,
      action_items TEXT,
      detected_keywords TEXT,

      -- Metadata
      is_client_interaction INTEGER DEFAULT 1,
      extraction_confidence INTEGER DEFAULT 0,
      processed INTEGER DEFAULT 0,
      synced_to_notion INTEGER DEFAULT 0,
      notion_page_id TEXT,

      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,

      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    -- Linked groups table
    CREATE TABLE IF NOT EXISTS linked_groups (
      id TEXT PRIMARY KEY,
      primary_phone TEXT NOT NULL,
      linking_method TEXT NOT NULL,
      linking_confidence INTEGER DEFAULT 0,
      source TEXT,

      -- Merged data (JSON)
      merged_data TEXT,

      -- Sync status
      synced_to_notion INTEGER DEFAULT 0,
      notion_page_id TEXT,
      needs_review INTEGER DEFAULT 0,

      -- Merge metadata
      merged_into_group_id TEXT,
      merged_at TEXT,

      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Group members (many-to-many)
    CREATE TABLE IF NOT EXISTS group_interactions (
      group_id TEXT NOT NULL,
      interaction_id TEXT NOT NULL,
      added_at TEXT NOT NULL,
      PRIMARY KEY (group_id, interaction_id),
      FOREIGN KEY (group_id) REFERENCES linked_groups(id),
      FOREIGN KEY (interaction_id) REFERENCES interactions(id)
    );

    -- Review queue
    CREATE TABLE IF NOT EXISTS review_queue (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      reviewed INTEGER DEFAULT 0,
      reviewed_at TEXT,
      action TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (group_id) REFERENCES linked_groups(id)
    );

    -- Action items
    CREATE TABLE IF NOT EXISTS action_items (
      id TEXT PRIMARY KEY,
      interaction_id TEXT,
      customer_id TEXT,
      type TEXT NOT NULL,
      description TEXT NOT NULL,
      priority TEXT DEFAULT 'medium',
      due_date TEXT,
      completed INTEGER DEFAULT 0,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (interaction_id) REFERENCES interactions(id),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    -- Phone index for quick lookups
    CREATE TABLE IF NOT EXISTS phone_index (
      phone_number TEXT NOT NULL,
      interaction_id TEXT NOT NULL,
      source TEXT NOT NULL,
      confidence INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      PRIMARY KEY (phone_number, interaction_id),
      FOREIGN KEY (interaction_id) REFERENCES interactions(id)
    );

    -- Detected keywords (for analytics)
    CREATE TABLE IF NOT EXISTS keyword_occurrences (
      id TEXT PRIMARY KEY,
      interaction_id TEXT NOT NULL,
      keyword TEXT NOT NULL,
      category TEXT NOT NULL,
      count INTEGER DEFAULT 1,
      contexts TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (interaction_id) REFERENCES interactions(id)
    );

    -- Create indexes
    CREATE INDEX IF NOT EXISTS idx_interactions_phone ON interactions(primary_phone);
    CREATE INDEX IF NOT EXISTS idx_interactions_timestamp ON interactions(timestamp);
    CREATE INDEX IF NOT EXISTS idx_interactions_customer ON interactions(customer_id);
    CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone_number);
    CREATE INDEX IF NOT EXISTS idx_phone_index_phone ON phone_index(phone_number);
    CREATE INDEX IF NOT EXISTS idx_linked_groups_phone ON linked_groups(primary_phone);
    CREATE INDEX IF NOT EXISTS idx_review_queue_reviewed ON review_queue(reviewed);
    CREATE INDEX IF NOT EXISTS idx_action_items_completed ON action_items(completed);
  `);

  migrateSchema(db);
}

function migrateSchema(db: Database.Database): void {
  ensureColumn(db, 'linked_groups', 'merged_into_group_id', 'TEXT');
  ensureColumn(db, 'linked_groups', 'merged_at', 'TEXT');
}

function ensureColumn(
  db: Database.Database,
  tableName: string,
  columnName: string,
  columnTypeSql: string
): void {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all() as any[];
  const hasColumn = columns.some(c => c.name === columnName);
  if (hasColumn) return;

  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnTypeSql};`);
}

// ============================================
// Interaction Operations
// ============================================

export function saveInteraction(interaction: CapturedInteraction): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT OR REPLACE INTO interactions (
      id, timestamp, source, raw_content, primary_phone,
      phone_numbers, client_name, treatments, treatment_area,
      quote_amount, date_quoted, clinic_location, objections,
      competitive_mentions, urgency_level, next_steps, follow_up_date,
      conversation_summary, sentiment, detected_intents, speaker_metrics,
      predictive_insights, lead_classification, action_items, detected_keywords,
      is_client_interaction, extraction_confidence, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?
    )
  `);

  stmt.run(
    interaction.id,
    interaction.timestamp,
    interaction.source,
    interaction.rawContent,
    interaction.primaryPhone,
    JSON.stringify(interaction.phoneNumbers),
    JSON.stringify(interaction.clientName),
    JSON.stringify(interaction.treatment),
    interaction.treatmentArea,
    interaction.quoteAmount,
    interaction.dateQuoted,
    interaction.clinicLocation,
    JSON.stringify(interaction.objections),
    JSON.stringify(interaction.competitiveMentions),
    interaction.urgencyLevel,
    interaction.nextSteps,
    interaction.followUpDateMentioned,
    interaction.conversationSummary,
    JSON.stringify(interaction.sentiment),
    JSON.stringify(interaction.detectedIntents),
    JSON.stringify(interaction.speakerMetrics),
    JSON.stringify(interaction.predictiveInsights),
    JSON.stringify(interaction.leadClassification),
    JSON.stringify(interaction.actionItems),
    JSON.stringify(interaction.detectedKeywords),
    interaction.isClientInteraction ? 1 : 0,
    interaction.extractionConfidence,
    now,
    now
  );

  // Update phone index
  if (interaction.primaryPhone) {
    addToPhoneIndex(interaction.primaryPhone, interaction.id, interaction.source, 95);
  }

  for (const phone of interaction.phoneNumbers) {
    addToPhoneIndex(phone.normalized, interaction.id, phone.source, phone.confidence);
  }
}

export function getInteraction(id: string): CapturedInteraction | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM interactions WHERE id = ?').get(id) as any;

  if (!row) return null;

  return rowToInteraction(row);
}

export function getInteractionsByPhone(phone: string): CapturedInteraction[] {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT i.* FROM interactions i
    JOIN phone_index p ON i.id = p.interaction_id
    WHERE p.phone_number = ?
    ORDER BY i.timestamp DESC
  `).all(phone) as any[];

  return rows.map(rowToInteraction);
}

export function getRecentInteractions(limit: number = 100): CapturedInteraction[] {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT * FROM interactions
    ORDER BY timestamp DESC
    LIMIT ?
  `).all(limit) as any[];

  return rows.map(rowToInteraction);
}

function rowToInteraction(row: any): CapturedInteraction {
  return {
    id: row.id,
    timestamp: row.timestamp,
    source: row.source,
    rawContent: row.raw_content,
    primaryPhone: row.primary_phone,
    phoneNumbers: JSON.parse(row.phone_numbers || '[]'),
    clientName: JSON.parse(row.client_name || 'null'),
    treatment: JSON.parse(row.treatments || '[]'),
    treatmentArea: row.treatment_area,
    quoteAmount: row.quote_amount,
    dateQuoted: row.date_quoted,
    clinicLocation: row.clinic_location,
    objections: JSON.parse(row.objections || '[]'),
    competitiveMentions: JSON.parse(row.competitive_mentions || '[]'),
    urgencyLevel: row.urgency_level,
    nextSteps: row.next_steps,
    followUpDateMentioned: row.follow_up_date,
    conversationSummary: row.conversation_summary,
    sentiment: JSON.parse(row.sentiment || 'null'),
    detectedIntents: JSON.parse(row.detected_intents || '[]'),
    speakerMetrics: JSON.parse(row.speaker_metrics || 'null'),
    predictiveInsights: JSON.parse(row.predictive_insights || 'null'),
    leadClassification: JSON.parse(row.lead_classification || 'null'),
    actionItems: JSON.parse(row.action_items || '[]'),
    detectedKeywords: JSON.parse(row.detected_keywords || '[]'),
    isClientInteraction: row.is_client_interaction === 1,
    extractionConfidence: row.extraction_confidence,
  };
}

// ============================================
// Phone Index Operations
// ============================================

function addToPhoneIndex(
  phone: string,
  interactionId: string,
  source: string,
  confidence: number
): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT OR REPLACE INTO phone_index (phone_number, interaction_id, source, confidence, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(phone, interactionId, source, confidence, now);
}

export function getInteractionIdsByPhone(phone: string): string[] {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT interaction_id FROM phone_index WHERE phone_number = ?
  `).all(phone) as any[];

  return rows.map(r => r.interaction_id);
}

// ============================================
// Linked Group Operations
// ============================================

export function saveLinkedGroup(group: LinkedInteractionGroup): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT OR REPLACE INTO linked_groups (
      id, primary_phone, linking_method, linking_confidence, source,
      merged_data, synced_to_notion, notion_page_id, needs_review,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    group.id,
    group.primaryPhone,
    group.linkingMethod,
    group.linkingConfidence,
    group.source,
    JSON.stringify(group.mergedData),
    group.syncedToNotion ? 1 : 0,
    group.notionPageId,
    group.needsReview ? 1 : 0,
    now,
    now
  );

  // Link interactions to group
  const linkStmt = db.prepare(`
    INSERT OR IGNORE INTO group_interactions (group_id, interaction_id, added_at)
    VALUES (?, ?, ?)
  `);

  for (const interaction of group.interactions) {
    linkStmt.run(group.id, interaction.id, now);
  }
}

export function getLinkedGroup(id: string): LinkedInteractionGroup | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM linked_groups WHERE id = ?').get(id) as any;

  if (!row) return null;

  return rowToLinkedGroup(row);
}

export function getLinkedGroupByPhone(phone: string): LinkedInteractionGroup | null {
  const db = getDatabase();
  const row = db.prepare(`
    SELECT * FROM linked_groups WHERE primary_phone = ?
    ORDER BY updated_at DESC LIMIT 1
  `).get(phone) as any;

  if (!row) return null;

  return rowToLinkedGroup(row);
}

export function getAllLinkedGroups(): LinkedInteractionGroup[] {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT * FROM linked_groups ORDER BY updated_at DESC
  `).all() as any[];

  return rows.map(rowToLinkedGroup);
}

function rowToLinkedGroup(row: any): LinkedInteractionGroup {
  const db = getDatabase();

  // Get linked interactions
  const interactionRows = db.prepare(`
    SELECT i.* FROM interactions i
    JOIN group_interactions gi ON i.id = gi.interaction_id
    WHERE gi.group_id = ?
  `).all(row.id) as any[];

  const interactions = interactionRows.map(rowToInteraction);

  return {
    id: row.id,
    primaryPhone: row.primary_phone,
    interactions,
    mergedData: JSON.parse(row.merged_data),
    linkingMethod: row.linking_method,
    linkingConfidence: row.linking_confidence,
    source: row.source,
    syncedToNotion: row.synced_to_notion === 1,
    notionPageId: row.notion_page_id,
    needsReview: row.needs_review === 1,
    lastUpdated: row.updated_at,
  };
}

export function updateGroupSyncStatus(
  groupId: string,
  synced: boolean,
  notionPageId?: string
): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE linked_groups
    SET synced_to_notion = ?, notion_page_id = ?, updated_at = ?
    WHERE id = ?
  `).run(synced ? 1 : 0, notionPageId || null, now, groupId);
}

// ============================================
// Review Queue Operations
// ============================================

export function addToReviewQueue(groupId: string, reason: string): string {
  const db = getDatabase();
  const now = new Date().toISOString();
  const id = uuidv4();

  db.prepare(`
    INSERT INTO review_queue (id, group_id, reason, created_at)
    VALUES (?, ?, ?, ?)
  `).run(id, groupId, reason, now);

  return id;
}

export function getPendingReviews(): ReviewQueueItem[] {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT * FROM review_queue WHERE reviewed = 0 ORDER BY created_at ASC
  `).all() as any[];

  return rows.map(row => ({
    id: row.id,
    group: getLinkedGroup(row.group_id)!,
    reason: row.reason,
    createdAt: row.created_at,
    reviewed: row.reviewed === 1,
    reviewedAt: row.reviewed_at,
    action: row.action,
  }));
}

export function markReviewComplete(
  reviewId: string,
  action: 'approved' | 'rejected' | 'merged'
): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE review_queue SET reviewed = 1, reviewed_at = ?, action = ? WHERE id = ?
  `).run(now, action, reviewId);
}

export function getReviewQueueGroupId(reviewId: string): string | null {
  const db = getDatabase();
  const row = db.prepare('SELECT group_id FROM review_queue WHERE id = ?').get(reviewId) as any;
  return row?.group_id ?? null;
}

export function getReviewActionCounts(): {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  merged: number;
} {
  const db = getDatabase();

  const total = db.prepare('SELECT COUNT(*) as count FROM review_queue').get() as any;
  const pending = db.prepare('SELECT COUNT(*) as count FROM review_queue WHERE reviewed = 0').get() as any;
  const approved = db.prepare("SELECT COUNT(*) as count FROM review_queue WHERE reviewed = 1 AND action = 'approved'").get() as any;
  const rejected = db.prepare("SELECT COUNT(*) as count FROM review_queue WHERE reviewed = 1 AND action = 'rejected'").get() as any;
  const merged = db.prepare("SELECT COUNT(*) as count FROM review_queue WHERE reviewed = 1 AND action = 'merged'").get() as any;

  return {
    total: total.count,
    pending: pending.count,
    approved: approved.count,
    rejected: rejected.count,
    merged: merged.count,
  };
}

export function mergeLinkedGroups(sourceGroupId: string, targetGroupId: string): void {
  if (!sourceGroupId || !targetGroupId) {
    throw new Error('sourceGroupId and targetGroupId are required');
  }
  if (sourceGroupId === targetGroupId) {
    throw new Error('Cannot merge a group into itself');
  }

  const db = getDatabase();

  const source = getLinkedGroup(sourceGroupId);
  const target = getLinkedGroup(targetGroupId);
  if (!source) throw new Error(`Source group not found: ${sourceGroupId}`);
  if (!target) throw new Error(`Target group not found: ${targetGroupId}`);

  const now = new Date().toISOString();

  const primaryPhone =
    (target.primaryPhone === 'UNKNOWN' && source.primaryPhone !== 'UNKNOWN')
      ? source.primaryPhone
      : target.primaryPhone;

  const combinedInteractionsMap = new Map<string, CapturedInteraction>();
  for (const interaction of target.interactions) combinedInteractionsMap.set(interaction.id, interaction);
  for (const interaction of source.interactions) combinedInteractionsMap.set(interaction.id, interaction);
  const combinedInteractions = Array.from(combinedInteractionsMap.values());

  const mergedData = mergeInteractionData(combinedInteractions, primaryPhone);

  const tx = db.transaction(() => {
    // Link all source interactions to target
    db.prepare(`
      INSERT OR IGNORE INTO group_interactions (group_id, interaction_id, added_at)
      SELECT ?, interaction_id, ? FROM group_interactions WHERE group_id = ?
    `).run(targetGroupId, now, sourceGroupId);

    // Update target group data
    db.prepare(`
      UPDATE linked_groups SET
        primary_phone = ?,
        linking_method = 'manual',
        linking_confidence = MAX(linking_confidence, 90),
        merged_data = ?,
        needs_review = 0,
        updated_at = ?
      WHERE id = ?
    `).run(primaryPhone, JSON.stringify(mergedData), now, targetGroupId);

    // Mark source group as merged into target
    db.prepare(`
      UPDATE linked_groups SET
        merged_into_group_id = ?,
        merged_at = ?,
        needs_review = 0,
        updated_at = ?
      WHERE id = ?
    `).run(targetGroupId, now, now, sourceGroupId);
  });

  tx();
}

// ============================================
// Customer Operations
// ============================================

export function upsertCustomer(
  phone: string,
  name: string | null,
  nameConfidence: number,
  location?: string
): string {
  const db = getDatabase();
  const now = new Date().toISOString();

  // Check if customer exists
  const existing = db.prepare('SELECT id FROM customers WHERE phone_number = ?').get(phone) as any;

  if (existing) {
    db.prepare(`
      UPDATE customers SET
        name = COALESCE(?, name),
        name_confidence = MAX(?, name_confidence),
        last_seen = ?,
        total_interactions = total_interactions + 1,
        preferred_location = COALESCE(?, preferred_location),
        updated_at = ?
      WHERE phone_number = ?
    `).run(name, nameConfidence, now, location, now, phone);

    return existing.id;
  } else {
    const id = uuidv4();
    db.prepare(`
      INSERT INTO customers (
        id, phone_number, name, name_confidence, first_seen, last_seen,
        total_interactions, preferred_location, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(id, phone, name, nameConfidence, now, now, location, now, now);

    return id;
  }
}

export function updateCustomerMetrics(
  phone: string,
  quote?: number,
  leadTemp?: string,
  bookingLikelihood?: number
): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  if (quote) {
    db.prepare(`
      UPDATE customers SET
        total_quotes = total_quotes + ?,
        highest_quote = MAX(COALESCE(highest_quote, 0), ?),
        updated_at = ?
      WHERE phone_number = ?
    `).run(quote, quote, now, phone);
  }

  if (leadTemp) {
    db.prepare(`
      UPDATE customers SET lead_temperature = ?, updated_at = ? WHERE phone_number = ?
    `).run(leadTemp, now, phone);
  }

  if (bookingLikelihood !== undefined) {
    db.prepare(`
      UPDATE customers SET booking_likelihood = ?, updated_at = ? WHERE phone_number = ?
    `).run(bookingLikelihood, now, phone);
  }
}

// ============================================
// Action Items Operations
// ============================================

export function saveActionItem(
  item: ActionItem,
  interactionId?: string,
  customerId?: string
): void {
  const db = getDatabase();

  db.prepare(`
    INSERT OR REPLACE INTO action_items (
      id, interaction_id, customer_id, type, description, priority,
      due_date, completed, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    item.id,
    interactionId,
    customerId,
    item.type,
    item.description,
    item.priority,
    item.dueDate,
    item.completed ? 1 : 0,
    item.createdAt
  );
}

export function getPendingActionItems(): ActionItem[] {
  const db = getDatabase();
  const rows = db.prepare(`
    SELECT * FROM action_items WHERE completed = 0 ORDER BY
      CASE priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
      due_date ASC
  `).all() as any[];

  return rows.map(row => ({
    id: row.id,
    type: row.type,
    description: row.description,
    priority: row.priority,
    dueDate: row.due_date,
    completed: row.completed === 1,
    createdAt: row.created_at,
  }));
}

export function completeActionItem(id: string): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE action_items SET completed = 1, completed_at = ? WHERE id = ?
  `).run(now, id);
}

// ============================================
// Statistics
// ============================================

export function getStats(): {
  totalInteractions: number;
  totalCustomers: number;
  totalGroups: number;
  pendingReviews: number;
  pendingActionItems: number;
  syncedToNotion: number;
} {
  const db = getDatabase();

  const interactions = db.prepare('SELECT COUNT(*) as count FROM interactions').get() as any;
  const customers = db.prepare('SELECT COUNT(*) as count FROM customers').get() as any;
  const groups = db.prepare('SELECT COUNT(*) as count FROM linked_groups').get() as any;
  const reviews = db.prepare('SELECT COUNT(*) as count FROM review_queue WHERE reviewed = 0').get() as any;
  const actions = db.prepare('SELECT COUNT(*) as count FROM action_items WHERE completed = 0').get() as any;
  const synced = db.prepare('SELECT COUNT(*) as count FROM linked_groups WHERE synced_to_notion = 1').get() as any;

  return {
    totalInteractions: interactions.count,
    totalCustomers: customers.count,
    totalGroups: groups.count,
    pendingReviews: reviews.count,
    pendingActionItems: actions.count,
    syncedToNotion: synced.count,
  };
}

// ============================================
// Cleanup Operations
// ============================================

export function cleanOldData(daysToKeep: number = 90): number {
  const db = getDatabase();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - daysToKeep);
  const cutoffStr = cutoff.toISOString();

  // Delete old interactions (and cascade to related tables)
  const result = db.prepare(`
    DELETE FROM interactions WHERE timestamp < ?
  `).run(cutoffStr);

  // Clean orphaned records
  db.exec(`
    DELETE FROM phone_index WHERE interaction_id NOT IN (SELECT id FROM interactions);
    DELETE FROM group_interactions WHERE interaction_id NOT IN (SELECT id FROM interactions);
    DELETE FROM keyword_occurrences WHERE interaction_id NOT IN (SELECT id FROM interactions);
  `);

  return result.changes;
}

/**
 * Close database connection
 */
export function closeDatabase(): void {
  if (db) {
    db.close();
    db = null;
  }
}
