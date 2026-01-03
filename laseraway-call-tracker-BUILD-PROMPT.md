# LaserAway Sales Call Tracker - Build Prompt v4.0

> **For Claude/AI Code Assistant**: This document specifies how to build a Screenpipe pipe. Follow the architecture and patterns exactly as specified.

---

## Objective

Build a Screenpipe pipe named `laseraway-call-tracker` that:
1. Captures ALL client interactions during work hours (phone calls via audio, 8x8 text messages via OCR, Commerce/Leads app quotes via OCR)
2. Uses **phone numbers as the primary linking key** to correctly associate interactions
3. Extracts structured data with AI (Ollama/Qwen2.5)
4. Syncs to Notion with intelligent follow-up tracking

---

## Critical Success Factors

### What Must Work
- **Phone number extraction**: 95%+ accuracy from OCR, 70%+ from audio
- **Correct pairing**: Phone-based linking eliminates name ambiguity
- **100% capture rate**: Broad capture during work hours, no keyword filtering
- **Name verification**: Multi-source cross-verification
- **Auto follow-up dates**: 5 days from quote if none specified

### What Failed in Previous Attempts (Avoid These)
- Single-source name extraction (no verification)
- Keyword-based filtering (missed casual conversations that became sales)
- Fuzzy name matching without phone numbers (incorrect pairing)
- No confidence scoring (treated all extractions equally)

---

## Architecture

```
laseraway-call-tracker/
├── pipe.json                          # Cron configuration
├── package.json                       # Dependencies
├── src/
│   └── app/
│       ├── page.tsx                   # Optional: Status dashboard
│       ├── api/
│       │   ├── capture/route.ts       # Main cron endpoint
│       │   ├── settings/route.ts      # Settings management
│       │   └── review/route.ts        # Review queue endpoint
│       └── lib/
│           ├── types.ts               # TypeScript interfaces
│           ├── capture/
│           │   ├── audio.ts           # Audio transcript capture
│           │   ├── ocr-8x8.ts         # 8x8 app OCR capture
│           │   ├── ocr-commerce.ts    # Commerce app OCR capture
│           │   ├── ocr-leads.ts       # Leads app OCR capture
│           │   └── relevance.ts       # AI relevance filtering
│           ├── extraction/
│           │   ├── phone.ts           # Phone number extraction (PRIMARY)
│           │   ├── name.ts            # Name extraction with verification
│           │   ├── quote.ts           # Quote amount extraction
│           │   ├── treatment.ts       # Treatment/area extraction
│           │   └── intelligence.ts    # Objections, urgency, next steps
│           ├── linking/
│           │   ├── phone-linker.ts    # Phone-based grouping
│           │   ├── fallback-linker.ts # Name-based fallback
│           │   └── confidence.ts      # Match scoring
│           ├── sync/
│           │   ├── notion.ts          # Notion client
│           │   └── review-queue.ts    # Uncertain matches
│           └── store/
│               ├── settings-store.ts  # Settings management
│               └── interactions.ts    # Local interaction storage
├── data/                              # Runtime data (gitignored)
│   ├── raw-captures.json
│   ├── phone-index.json
│   ├── linked-interactions.json
│   └── review-queue.json
└── next.config.ts
```

---

## Configuration Files

### pipe.json
```json
{
  "crons": [
    {
      "path": "/api/capture",
      "schedule": "*/2 * * * *"
    }
  ]
}
```

### package.json
```json
{
  "name": "laseraway-call-tracker",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "next dev --turbopack",
    "build": "next build --no-lint",
    "start": "next start"
  },
  "dependencies": {
    "@notionhq/client": "^2.2.15",
    "@screenpipe/js": "^1.0.18",
    "next": "15.1.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "ollama": "^0.5.0"
  },
  "devDependencies": {
    "@types/node": "^22.10.2",
    "@types/react": "^19",
    "typescript": "^5"
  }
}
```

---

## Core Types (src/app/lib/types.ts)

```typescript
// Phone number with source tracking
export interface PhoneNumber {
  raw: string;              // Original: "(555) 123-4567"
  normalized: string;       // Cleaned: "5551234567"
  source: 'ocr_8x8' | 'ocr_commerce' | 'ocr_leads' | 'audio';
  confidence: number;       // 0-100
  context: string;          // Surrounding text for debugging
}

// Name with multi-source verification
export interface VerifiedName {
  value: string | null;
  sources: Array<{
    from: string;
    confidence: number;
    context: string;
  }>;
  verified: boolean;        // 2+ sources agree
  confidence: number;       // Overall score
  needsReview: boolean;
}

// Individual captured interaction (before linking)
export interface CapturedInteraction {
  id: string;
  timestamp: string;
  source: 'audio' | 'ocr_8x8' | 'ocr_commerce' | 'ocr_leads';

  // Identifiers
  phoneNumbers: PhoneNumber[];
  primaryPhone: string | null;
  clientName: VerifiedName | null;

  // Raw content
  rawContent: string;

  // Extracted data
  treatment: string[];
  treatmentArea: string | null;
  quoteAmount: number | null;
  dateQuoted: string | null;
  clinicLocation: 'Novato' | 'Corte Madera' | 'Other' | null;

  // Conversation intelligence
  objections: string[];
  competitiveMentions: string[];
  urgencyLevel: 'High' | 'Medium' | 'Low' | null;
  nextSteps: string | null;
  followUpDateMentioned: string | null;
  conversationSummary: string | null;

  // Quality metadata
  isClientInteraction: boolean;
  extractionConfidence: number;
}

// Linked group (after phone-based grouping)
export interface LinkedInteractionGroup {
  id: string;
  primaryPhone: string;
  interactions: CapturedInteraction[];

  // Merged data from all sources
  mergedData: {
    clientName: VerifiedName;
    phoneNumber: string;
    treatments: string[];
    treatmentAreas: string[];
    highestQuote: number | null;
    allQuotes: number[];
    location: string | null;
    objections: string[];
    competitiveMentions: string[];
    urgencyLevel: 'High' | 'Medium' | 'Low';
    nextSteps: string;
    followUpDate: string | null;
    conversationSummary: string;
  };

  // Linking metadata
  linkingMethod: 'phone_exact' | 'name_fallback' | 'manual';
  linkingConfidence: number;
  source: 'Phone Call' | 'Text Message' | 'Both';

  // Sync status
  syncedToNotion: boolean;
  notionPageId: string | null;
  needsReview: boolean;
  lastUpdated: string;
}

// Settings structure
export interface LaserAwaySettings {
  // AI Configuration
  ollamaBaseUrl: string;
  aiModel: string;

  // Notion Configuration
  notionApiKey: string;
  notionDatabaseId: string;

  // Work Hours
  workHoursStart: string;  // "08:00"
  workHoursEnd: string;    // "18:00"

  // Confidence Thresholds
  phoneMatchConfidenceThreshold: number;  // Default: 70
  autoSyncThreshold: number;              // Default: 80
  reviewQueueThreshold: number;           // Default: 50

  // Feature Flags
  autoSyncPhoneMatched: boolean;
  requireReviewForNameMatched: boolean;
}
```

---

## Main Capture Endpoint (src/app/api/capture/route.ts)

```typescript
import { NextResponse } from "next/server";
import { pipe } from "@screenpipe/js";
import { settingsStore } from "@/lib/store/settings-store";
import { captureAudio } from "@/lib/capture/audio";
import { capture8x8 } from "@/lib/capture/ocr-8x8";
import { captureCommerce } from "@/lib/capture/ocr-commerce";
import { captureLeads } from "@/lib/capture/ocr-leads";
import { filterRelevantInteractions } from "@/lib/capture/relevance";
import { linkByPhone, linkByNameFallback } from "@/lib/linking/phone-linker";
import { syncToNotion } from "@/lib/sync/notion";
import { addToReviewQueue } from "@/lib/sync/review-queue";
import {
  loadRawCaptures,
  saveRawCaptures,
  loadLinkedInteractions,
  saveLinkedInteractions
} from "@/lib/store/interactions";

export async function GET() {
  try {
    const settings = await settingsStore.loadPipeSettings("laseraway-call-tracker");

    // Validate required settings
    if (!settings?.notionApiKey || !settings?.notionDatabaseId) {
      return NextResponse.json(
        { error: "notion not configured" },
        { status: 400 }
      );
    }

    // Check work hours
    if (!isWithinWorkHours(settings)) {
      return NextResponse.json({
        message: "outside work hours, skipping capture"
      });
    }

    const now = new Date();
    const twoMinutesAgo = new Date(now.getTime() - 2 * 60 * 1000);

    // PHASE 1: BROAD CAPTURE (parallel)
    const [audioData, ocr8x8Data, commerceData, leadsData] = await Promise.all([
      captureAudio(twoMinutesAgo, now),
      capture8x8(twoMinutesAgo, now),
      captureCommerce(twoMinutesAgo, now),
      captureLeads(twoMinutesAgo, now),
    ]);

    const allCaptures = [...audioData, ...ocr8x8Data, ...commerceData, ...leadsData];

    if (allCaptures.length === 0) {
      return NextResponse.json({ message: "no new data captured" });
    }

    // PHASE 2: RELEVANCE FILTERING
    const relevantInteractions = await filterRelevantInteractions(
      allCaptures,
      settings
    );

    if (relevantInteractions.length === 0) {
      return NextResponse.json({ message: "no client interactions detected" });
    }

    // PHASE 3: PHONE-BASED LINKING
    const { phoneLilinked, unlinked } = await linkByPhone(relevantInteractions);

    // PHASE 4: NAME-BASED FALLBACK FOR UNLINKED
    const { nameLinked, stillUnlinked } = await linkByNameFallback(unlinked);

    // PHASE 5: ROUTING BASED ON CONFIDENCE
    const results = {
      autoSynced: 0,
      sentToReview: 0,
      unlinked: stillUnlinked.length
    };

    // High confidence (phone-linked) -> Auto-sync
    for (const group of phoneLilinked) {
      if (group.linkingConfidence >= settings.autoSyncThreshold) {
        await syncToNotion(group, settings);
        group.syncedToNotion = true;
        results.autoSynced++;
      } else {
        await addToReviewQueue(group);
        results.sentToReview++;
      }
    }

    // Medium confidence (name-linked) -> Review queue
    for (const group of nameLinked) {
      await addToReviewQueue(group);
      results.sentToReview++;
    }

    // Save state
    await saveRawCaptures([...await loadRawCaptures(), ...allCaptures]);
    await saveLinkedInteractions([
      ...await loadLinkedInteractions(),
      ...phoneLilinked,
      ...nameLinked
    ]);

    return NextResponse.json({
      message: "capture cycle complete",
      captured: allCaptures.length,
      relevant: relevantInteractions.length,
      ...results
    });

  } catch (error) {
    console.error("capture error:", error);
    return NextResponse.json(
      { error: `capture failed: ${error}` },
      { status: 500 }
    );
  }
}

function isWithinWorkHours(settings: LaserAwaySettings): boolean {
  const now = new Date();
  const [startHour, startMin] = settings.workHoursStart.split(':').map(Number);
  const [endHour, endMin] = settings.workHoursEnd.split(':').map(Number);

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = startHour * 60 + startMin;
  const endMinutes = endHour * 60 + endMin;

  return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
}
```

---

## Data Capture Modules

### Audio Capture (src/app/lib/capture/audio.ts)

```typescript
import { pipe, AudioContent, ContentItem } from "@screenpipe/js";
import { CapturedInteraction, PhoneNumber } from "../types";
import { extractPhoneNumbers } from "../extraction/phone";
import { extractWithAI } from "../extraction/intelligence";

export async function captureAudio(
  startTime: Date,
  endTime: Date
): Promise<CapturedInteraction[]> {

  const response = await pipe.queryScreenpipe({
    contentType: "audio",
    startTime: startTime.toISOString(),
    endTime: endTime.toISOString(),
    limit: 100,
  });

  if (!response || response.data.length === 0) {
    return [];
  }

  const interactions: CapturedInteraction[] = [];

  // Group audio chunks into conversation sessions (30s silence = new session)
  const sessions = groupIntoSessions(
    response.data.filter(item => item.type === "Audio")
  );

  for (const session of sessions) {
    const transcript = session
      .map(item => (item.content as AudioContent).transcription)
      .join(" ");

    // Extract phone numbers from transcript
    const phoneNumbers = extractPhoneNumbers(transcript, 'audio');

    // AI extraction for other fields
    const extracted = await extractWithAI(transcript, 'audio');

    interactions.push({
      id: `audio-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: session[0].content.timestamp,
      source: 'audio',
      phoneNumbers,
      primaryPhone: selectPrimaryPhone(phoneNumbers),
      rawContent: transcript,
      ...extracted
    });
  }

  return interactions;
}

function groupIntoSessions(items: ContentItem[]): ContentItem[][] {
  if (items.length === 0) return [];

  const sessions: ContentItem[][] = [];
  let currentSession: ContentItem[] = [items[0]];

  for (let i = 1; i < items.length; i++) {
    const prevTime = new Date(items[i - 1].content.timestamp).getTime();
    const currTime = new Date(items[i].content.timestamp).getTime();
    const gapSeconds = (currTime - prevTime) / 1000;

    if (gapSeconds > 30) {
      // 30+ second gap = new session
      sessions.push(currentSession);
      currentSession = [items[i]];
    } else {
      currentSession.push(items[i]);
    }
  }

  sessions.push(currentSession);
  return sessions;
}

function selectPrimaryPhone(phones: PhoneNumber[]): string | null {
  if (phones.length === 0) return null;
  return phones.sort((a, b) => b.confidence - a.confidence)[0].normalized;
}
```

### 8x8 OCR Capture (src/app/lib/capture/ocr-8x8.ts)

```typescript
import { pipe, OCRContent, ContentItem } from "@screenpipe/js";
import { CapturedInteraction, PhoneNumber } from "../types";
import { extractPhoneNumbers } from "../extraction/phone";
import { extractWithAI } from "../extraction/intelligence";

export async function capture8x8(
  startTime: Date,
  endTime: Date
): Promise<CapturedInteraction[]> {

  // Query for 8x8 app screens
  const response = await pipe.queryScreenpipe({
    contentType: "ocr",
    startTime: startTime.toISOString(),
    endTime: endTime.toISOString(),
    appName: "8x8",  // Filter by app name containing "8x8"
    limit: 100,
  });

  if (!response || response.data.length === 0) {
    // Also try alternative app names
    const altResponse = await pipe.queryScreenpipe({
      contentType: "ocr",
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      windowName: "8x8 Work",
      limit: 100,
    });

    if (!altResponse || altResponse.data.length === 0) {
      return [];
    }

    return processOCRResults(altResponse.data, 'ocr_8x8');
  }

  return processOCRResults(response.data, 'ocr_8x8');
}

async function processOCRResults(
  items: ContentItem[],
  source: 'ocr_8x8' | 'ocr_commerce' | 'ocr_leads'
): Promise<CapturedInteraction[]> {

  const interactions: CapturedInteraction[] = [];

  // Deduplicate similar OCR content
  const uniqueItems = deduplicateOCR(items);

  for (const item of uniqueItems) {
    if (item.type !== "OCR") continue;

    const ocrContent = item.content as OCRContent;
    const text = ocrContent.text;

    // Skip if too short to be meaningful
    if (text.length < 20) continue;

    // Extract phone numbers (8x8 UI shows phone clearly)
    const phoneNumbers = extractPhoneNumbers(text, source);

    // 8x8-specific phone extraction patterns
    const additionalPhones = extract8x8SpecificPhones(text);
    const allPhones = [...phoneNumbers, ...additionalPhones];

    // AI extraction
    const extracted = await extractWithAI(text, source);

    interactions.push({
      id: `${source}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: ocrContent.timestamp,
      source: source as any,
      phoneNumbers: allPhones,
      primaryPhone: selectPrimaryPhone(allPhones),
      rawContent: text,
      ...extracted
    });
  }

  return interactions;
}

function extract8x8SpecificPhones(text: string): PhoneNumber[] {
  const phones: PhoneNumber[] = [];

  // 8x8 UI patterns - phone appears in specific locations
  const patterns = [
    /Contact:\s*([+\d\s\-().]+)/i,
    /To:\s*([+\d\s\-().]+)/i,
    /From:\s*([+\d\s\-().]+)/i,
    /Phone:\s*([+\d\s\-().]+)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[1]) {
      const normalized = normalizePhone(match[1]);
      if (normalized && normalized.length === 10) {
        phones.push({
          raw: match[1],
          normalized,
          source: 'ocr_8x8',
          confidence: 95,  // High confidence from UI field
          context: match[0]
        });
      }
    }
  }

  return phones;
}

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '').replace(/^1/, '');  // Remove non-digits, strip leading 1
}

function deduplicateOCR(items: ContentItem[]): ContentItem[] {
  const seen = new Map<string, ContentItem>();

  for (const item of items) {
    if (item.type !== "OCR") continue;

    const text = (item.content as OCRContent).text;
    const key = text.substring(0, 100);  // First 100 chars as key

    if (!seen.has(key)) {
      seen.set(key, item);
    }
  }

  return Array.from(seen.values());
}

function selectPrimaryPhone(phones: PhoneNumber[]): string | null {
  if (phones.length === 0) return null;

  // Deduplicate
  const unique = new Map<string, PhoneNumber>();
  for (const phone of phones) {
    const existing = unique.get(phone.normalized);
    if (!existing || phone.confidence > existing.confidence) {
      unique.set(phone.normalized, phone);
    }
  }

  return Array.from(unique.values())
    .sort((a, b) => b.confidence - a.confidence)[0]?.normalized || null;
}
```

### Commerce App Capture (src/app/lib/capture/ocr-commerce.ts)

```typescript
import { pipe, OCRContent, ContentItem } from "@screenpipe/js";
import { CapturedInteraction, PhoneNumber } from "../types";
import { extractPhoneNumbers } from "../extraction/phone";
import { extractWithAI } from "../extraction/intelligence";

export async function captureCommerce(
  startTime: Date,
  endTime: Date
): Promise<CapturedInteraction[]> {

  // Query for Commerce app via browser URL
  const response = await pipe.queryScreenpipe({
    contentType: "ocr",
    startTime: startTime.toISOString(),
    endTime: endTime.toISOString(),
    browserUrl: "commerce.laseraway.com",
    limit: 100,
  });

  if (!response || response.data.length === 0) {
    return [];
  }

  return processCommerceResults(response.data);
}

async function processCommerceResults(
  items: ContentItem[]
): Promise<CapturedInteraction[]> {

  const interactions: CapturedInteraction[] = [];

  for (const item of items) {
    if (item.type !== "OCR") continue;

    const ocrContent = item.content as OCRContent;
    const text = ocrContent.text;

    // Look for quote screens (contains price patterns)
    if (!looksLikeQuoteScreen(text)) continue;

    // Extract phone from client info section
    const phoneNumbers = extractCommercePhones(text);

    // Extract quote amount
    const quoteAmount = extractQuoteAmount(text);

    // AI extraction for other fields
    const extracted = await extractWithAI(text, 'ocr_commerce');

    interactions.push({
      id: `commerce-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: ocrContent.timestamp,
      source: 'ocr_commerce',
      phoneNumbers,
      primaryPhone: selectPrimaryPhone(phoneNumbers),
      rawContent: text,
      quoteAmount: quoteAmount || extracted.quoteAmount,
      dateQuoted: new Date().toISOString().split('T')[0],  // Today
      ...extracted
    });
  }

  return interactions;
}

function looksLikeQuoteScreen(text: string): boolean {
  // Check for price patterns: $X,XXX.XX
  const hasPrice = /\$[\d,]+\.\d{2}/.test(text);

  // Check for treatment keywords
  const hasTreatment = /laser|coolsculpting|botox|treatment|quote/i.test(text);

  return hasPrice || hasTreatment;
}

function extractCommercePhones(text: string): PhoneNumber[] {
  const phones: PhoneNumber[] = [];

  // Commerce app patterns
  const patterns = [
    /Phone:\s*([+\d\s\-().]+)/i,
    /Mobile:\s*([+\d\s\-().]+)/i,
    /Cell:\s*([+\d\s\-().]+)/i,
    /Contact:\s*([+\d\s\-().]+)/i,
    /Client Phone:\s*([+\d\s\-().]+)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[1]) {
      const normalized = match[1].replace(/\D/g, '').replace(/^1/, '');
      if (normalized.length === 10) {
        phones.push({
          raw: match[1],
          normalized,
          source: 'ocr_commerce',
          confidence: 90,
          context: match[0]
        });
      }
    }
  }

  // Also run general extraction
  phones.push(...extractPhoneNumbers(text, 'ocr_commerce'));

  return phones;
}

function extractQuoteAmount(text: string): number | null {
  // Look for dollar amounts
  const priceMatches = text.match(/\$[\d,]+\.\d{2}/g);

  if (!priceMatches || priceMatches.length === 0) {
    return null;
  }

  // Parse all prices, return highest (likely the total)
  const prices = priceMatches.map(p =>
    parseFloat(p.replace(/[$,]/g, ''))
  );

  return Math.max(...prices);
}

function selectPrimaryPhone(phones: PhoneNumber[]): string | null {
  if (phones.length === 0) return null;

  const unique = new Map<string, PhoneNumber>();
  for (const phone of phones) {
    const existing = unique.get(phone.normalized);
    if (!existing || phone.confidence > existing.confidence) {
      unique.set(phone.normalized, phone);
    }
  }

  return Array.from(unique.values())
    .sort((a, b) => b.confidence - a.confidence)[0]?.normalized || null;
}
```

### Leads App Capture (src/app/lib/capture/ocr-leads.ts)

```typescript
// Similar to commerce capture, but for different URLs
import { pipe, OCRContent, ContentItem } from "@screenpipe/js";
import { CapturedInteraction, PhoneNumber } from "../types";
import { extractPhoneNumbers } from "../extraction/phone";
import { extractWithAI } from "../extraction/intelligence";

export async function captureLeads(
  startTime: Date,
  endTime: Date
): Promise<CapturedInteraction[]> {

  // Try multiple Leads app URLs
  const urls = [
    "leads.laseraway.com",
    "lms.mylaseraway.com"
  ];

  const allItems: ContentItem[] = [];

  for (const url of urls) {
    const response = await pipe.queryScreenpipe({
      contentType: "ocr",
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      browserUrl: url,
      limit: 100,
    });

    if (response && response.data.length > 0) {
      allItems.push(...response.data);
    }
  }

  if (allItems.length === 0) {
    return [];
  }

  // Process same as Commerce (similar UI)
  return processLeadsResults(allItems);
}

async function processLeadsResults(
  items: ContentItem[]
): Promise<CapturedInteraction[]> {
  // Similar to Commerce processing
  const interactions: CapturedInteraction[] = [];

  for (const item of items) {
    if (item.type !== "OCR") continue;

    const ocrContent = item.content as OCRContent;
    const text = ocrContent.text;

    if (!looksLikeClientScreen(text)) continue;

    const phoneNumbers = extractLeadsPhones(text);
    const quoteAmount = extractQuoteAmount(text);
    const extracted = await extractWithAI(text, 'ocr_leads');

    interactions.push({
      id: `leads-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: ocrContent.timestamp,
      source: 'ocr_leads',
      phoneNumbers,
      primaryPhone: selectPrimaryPhone(phoneNumbers),
      rawContent: text,
      quoteAmount: quoteAmount || extracted.quoteAmount,
      dateQuoted: new Date().toISOString().split('T')[0],
      ...extracted
    });
  }

  return interactions;
}

function looksLikeClientScreen(text: string): boolean {
  return /client|lead|quote|treatment|phone|contact/i.test(text);
}

function extractLeadsPhones(text: string): PhoneNumber[] {
  // Same patterns as Commerce
  return extractCommercePhones(text);
}

function extractCommercePhones(text: string): PhoneNumber[] {
  const phones: PhoneNumber[] = [];

  const patterns = [
    /Phone:\s*([+\d\s\-().]+)/i,
    /Mobile:\s*([+\d\s\-().]+)/i,
    /Cell:\s*([+\d\s\-().]+)/i,
    /Contact:\s*([+\d\s\-().]+)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[1]) {
      const normalized = match[1].replace(/\D/g, '').replace(/^1/, '');
      if (normalized.length === 10) {
        phones.push({
          raw: match[1],
          normalized,
          source: 'ocr_leads',
          confidence: 90,
          context: match[0]
        });
      }
    }
  }

  phones.push(...extractPhoneNumbers(text, 'ocr_leads'));
  return phones;
}

function extractQuoteAmount(text: string): number | null {
  const priceMatches = text.match(/\$[\d,]+\.\d{2}/g);
  if (!priceMatches) return null;

  const prices = priceMatches.map(p => parseFloat(p.replace(/[$,]/g, '')));
  return Math.max(...prices);
}

function selectPrimaryPhone(phones: PhoneNumber[]): string | null {
  if (phones.length === 0) return null;

  const unique = new Map<string, PhoneNumber>();
  for (const phone of phones) {
    const existing = unique.get(phone.normalized);
    if (!existing || phone.confidence > existing.confidence) {
      unique.set(phone.normalized, phone);
    }
  }

  return Array.from(unique.values())
    .sort((a, b) => b.confidence - a.confidence)[0]?.normalized || null;
}
```

---

## Phone Number Extraction (PRIMARY KEY)

### src/app/lib/extraction/phone.ts

```typescript
import { PhoneNumber } from "../types";

// THIS IS THE MOST CRITICAL MODULE
// Phone numbers are the primary key for linking interactions

export function extractPhoneNumbers(
  content: string,
  source: 'audio' | 'ocr_8x8' | 'ocr_commerce' | 'ocr_leads'
): PhoneNumber[] {

  const phones: PhoneNumber[] = [];

  // Standard US phone patterns
  const patterns = [
    // (555) 123-4567
    /\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g,
    // +1 555 123 4567
    /\+1[-.\s]?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g,
  ];

  // Spoken patterns (for audio)
  if (source === 'audio') {
    const spokenPatterns = [
      /(?:my\s+number\s+is|call\s+me\s+at|text\s+me\s+at|reach\s+me\s+at)\s*([+\d\s\-().]+)/gi,
      /(?:number\s+is|phone\s+is)\s*([+\d\s\-().]+)/gi,
    ];

    for (const pattern of spokenPatterns) {
      const matches = content.matchAll(pattern);
      for (const match of matches) {
        const raw = match[1] || match[0];
        const normalized = normalizePhone(raw);

        if (isValidPhone(normalized)) {
          phones.push({
            raw,
            normalized,
            source,
            confidence: 70,  // Audio transcription less reliable
            context: match[0]
          });
        }
      }
    }
  }

  // General patterns
  for (const pattern of patterns) {
    const matches = content.matchAll(pattern);

    for (const match of matches) {
      const raw = match[0];
      const normalized = normalizePhone(raw);

      if (isValidPhone(normalized)) {
        // Confidence based on source
        let confidence = 50;
        if (source === 'ocr_8x8') confidence = 95;
        else if (source === 'ocr_commerce') confidence = 90;
        else if (source === 'ocr_leads') confidence = 90;
        else if (source === 'audio') confidence = 65;

        phones.push({
          raw,
          normalized,
          source,
          confidence,
          context: getContext(content, match.index || 0)
        });
      }
    }
  }

  return deduplicatePhones(phones);
}

function normalizePhone(raw: string): string {
  // Remove all non-digits
  let digits = raw.replace(/\D/g, '');

  // Remove leading 1 (US country code)
  if (digits.length === 11 && digits.startsWith('1')) {
    digits = digits.substring(1);
  }

  return digits;
}

function isValidPhone(normalized: string): boolean {
  // Must be 10 digits
  if (normalized.length !== 10) return false;

  // Not all same digit (e.g., 1111111111)
  if (/^(\d)\1{9}$/.test(normalized)) return false;

  // Must start with valid area code (not 0 or 1)
  if (normalized[0] === '0' || normalized[0] === '1') return false;

  return true;
}

function getContext(content: string, index: number): string {
  const start = Math.max(0, index - 30);
  const end = Math.min(content.length, index + 50);
  return content.substring(start, end);
}

function deduplicatePhones(phones: PhoneNumber[]): PhoneNumber[] {
  const unique = new Map<string, PhoneNumber>();

  for (const phone of phones) {
    const existing = unique.get(phone.normalized);

    if (!existing || phone.confidence > existing.confidence) {
      unique.set(phone.normalized, phone);
    }
  }

  return Array.from(unique.values());
}
```

---

## AI Extraction (src/app/lib/extraction/intelligence.ts)

```typescript
import Ollama from 'ollama';
import { VerifiedName, CapturedInteraction } from "../types";

const EXTRACTION_PROMPT = `You are analyzing a LaserAway sales consultation. Extract structured data from the content below.

CONTENT:
{content}

SOURCE TYPE: {sourceType}

Extract the following JSON (return ONLY valid JSON, no other text):

{
  "clientName": {
    "value": "Full Name or null if not found",
    "confidence": 0-100,
    "context": "where you found the name"
  },
  "treatment": ["laser hair removal", "CoolSculpting", "Botox", "Clear + Brilliant", "Potenza"],
  "treatmentArea": "face/legs/arms/abdomen/bikini/underarms/back/chest or null",
  "quoteAmount": 1234.56 or null,
  "clinicLocation": "Novato" or "Corte Madera" or "Other" or null,
  "objections": ["price concern", "pain worry", "results skepticism", "timing issue"],
  "competitiveMentions": ["SEV Laser", "other competitor names"],
  "urgencyLevel": "High" or "Medium" or "Low",
  "nextSteps": "what was agreed upon or discussed as next steps",
  "followUpDateMentioned": "YYYY-MM-DD if specific date mentioned, else null",
  "conversationSummary": "2-3 sentence summary of the interaction",
  "isClientInteraction": true or false,
  "extractionConfidence": 0-100
}

URGENCY LEVELS:
- High: "ready to book", "excited", "when can I schedule", "let's do it"
- Medium: "thinking about it", "need to check schedule", "interested"
- Low: "just researching", "maybe in future", "not sure yet"

IMPORTANT:
- Look for phone numbers but don't include them here (handled separately)
- Focus on client/prospect interactions, not internal team discussions
- If this doesn't look like a client interaction, set isClientInteraction to false`;

export async function extractWithAI(
  content: string,
  sourceType: 'audio' | 'ocr_8x8' | 'ocr_commerce' | 'ocr_leads',
  settings?: { ollamaBaseUrl?: string; aiModel?: string }
): Promise<Partial<CapturedInteraction>> {

  const ollama = new Ollama({
    host: settings?.ollamaBaseUrl || 'http://localhost:11434'
  });

  const model = settings?.aiModel || 'qwen2.5:7b';

  const prompt = EXTRACTION_PROMPT
    .replace('{content}', content.substring(0, 4000))  // Limit content length
    .replace('{sourceType}', sourceType);

  try {
    const response = await ollama.chat({
      model,
      messages: [{ role: 'user', content: prompt }],
      options: {
        temperature: 0,  // Deterministic output
      },
      format: 'json',
    });

    const extracted = JSON.parse(response.message.content);

    return {
      clientName: {
        value: extracted.clientName?.value || null,
        sources: [{
          from: sourceType,
          confidence: extracted.clientName?.confidence || 50,
          context: extracted.clientName?.context || ''
        }],
        verified: false,
        confidence: extracted.clientName?.confidence || 50,
        needsReview: (extracted.clientName?.confidence || 0) < 70
      },
      treatment: extracted.treatment || [],
      treatmentArea: extracted.treatmentArea || null,
      quoteAmount: extracted.quoteAmount || null,
      clinicLocation: extracted.clinicLocation || null,
      objections: extracted.objections || [],
      competitiveMentions: extracted.competitiveMentions || [],
      urgencyLevel: extracted.urgencyLevel || null,
      nextSteps: extracted.nextSteps || null,
      followUpDateMentioned: extracted.followUpDateMentioned || null,
      conversationSummary: extracted.conversationSummary || null,
      isClientInteraction: extracted.isClientInteraction ?? true,
      extractionConfidence: extracted.extractionConfidence || 50,
    };

  } catch (error) {
    console.error('AI extraction failed:', error);

    // Return empty extraction on failure
    return {
      clientName: null,
      treatment: [],
      treatmentArea: null,
      quoteAmount: null,
      clinicLocation: null,
      objections: [],
      competitiveMentions: [],
      urgencyLevel: null,
      nextSteps: null,
      followUpDateMentioned: null,
      conversationSummary: null,
      isClientInteraction: true,
      extractionConfidence: 0,
    };
  }
}
```

---

## Phone-Based Linking (src/app/lib/linking/phone-linker.ts)

```typescript
import { CapturedInteraction, LinkedInteractionGroup, VerifiedName } from "../types";

export async function linkByPhone(
  interactions: CapturedInteraction[]
): Promise<{ phoneLilinked: LinkedInteractionGroup[]; unlinked: CapturedInteraction[] }> {

  const phoneIndex = new Map<string, CapturedInteraction[]>();
  const unlinked: CapturedInteraction[] = [];

  // Step 1: Index by phone number
  for (const interaction of interactions) {
    if (!interaction.primaryPhone) {
      unlinked.push(interaction);
      continue;
    }

    const existing = phoneIndex.get(interaction.primaryPhone) || [];
    existing.push(interaction);
    phoneIndex.set(interaction.primaryPhone, existing);
  }

  // Step 2: Create linked groups
  const groups: LinkedInteractionGroup[] = [];

  for (const [phone, groupInteractions] of phoneIndex.entries()) {
    const mergedData = mergeInteractionData(groupInteractions);
    const source = determineSource(groupInteractions);

    groups.push({
      id: `group-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      primaryPhone: phone,
      interactions: groupInteractions,
      mergedData,
      linkingMethod: 'phone_exact',
      linkingConfidence: 95,  // High confidence - phone is definitive
      source,
      syncedToNotion: false,
      notionPageId: null,
      needsReview: false,
      lastUpdated: new Date().toISOString()
    });
  }

  return { phoneLilinked: groups, unlinked };
}

export async function linkByNameFallback(
  unlinked: CapturedInteraction[]
): Promise<{ nameLinked: LinkedInteractionGroup[]; stillUnlinked: CapturedInteraction[] }> {

  const nameIndex = new Map<string, CapturedInteraction[]>();
  const stillUnlinked: CapturedInteraction[] = [];

  for (const interaction of unlinked) {
    if (!interaction.clientName?.value) {
      stillUnlinked.push(interaction);
      continue;
    }

    const normalizedName = interaction.clientName.value.toLowerCase().trim();
    const existing = nameIndex.get(normalizedName) || [];
    existing.push(interaction);
    nameIndex.set(normalizedName, existing);
  }

  const groups: LinkedInteractionGroup[] = [];

  for (const [name, groupInteractions] of nameIndex.entries()) {
    // Check temporal proximity - if >1 hour apart, might be different people
    if (!areTemporallyClose(groupInteractions, 3600000)) {
      stillUnlinked.push(...groupInteractions);
      continue;
    }

    const mergedData = mergeInteractionData(groupInteractions);
    const source = determineSource(groupInteractions);

    groups.push({
      id: `group-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      primaryPhone: 'UNKNOWN',
      interactions: groupInteractions,
      mergedData,
      linkingMethod: 'name_fallback',
      linkingConfidence: 60,  // Lower confidence - name only
      source,
      syncedToNotion: false,
      notionPageId: null,
      needsReview: true,  // Always review name-only links
      lastUpdated: new Date().toISOString()
    });
  }

  return { nameLinked: groups, stillUnlinked };
}

function mergeInteractionData(
  interactions: CapturedInteraction[]
): LinkedInteractionGroup['mergedData'] {

  // Collect all values
  const allNames: VerifiedName[] = interactions
    .map(i => i.clientName)
    .filter((n): n is VerifiedName => n !== null);

  const allTreatments = [...new Set(interactions.flatMap(i => i.treatment))];
  const allAreas = [...new Set(interactions.map(i => i.treatmentArea).filter(Boolean))];
  const allQuotes = interactions.map(i => i.quoteAmount).filter((q): q is number => q !== null);
  const allLocations = interactions.map(i => i.clinicLocation).filter(Boolean);
  const allObjections = [...new Set(interactions.flatMap(i => i.objections))];
  const allCompetitors = [...new Set(interactions.flatMap(i => i.competitiveMentions))];
  const allUrgency = interactions.map(i => i.urgencyLevel).filter(Boolean);
  const allNextSteps = interactions.map(i => i.nextSteps).filter(Boolean);
  const allFollowUps = interactions.map(i => i.followUpDateMentioned).filter(Boolean);
  const allSummaries = interactions.map(i => i.conversationSummary).filter(Boolean);

  // Choose best/merged values
  const bestName = chooseBestName(allNames);
  const bestLocation = allLocations[0] || null;
  const highestUrgency = chooseHighestUrgency(allUrgency);
  const followUpDate = calculateFollowUpDate(allFollowUps, allQuotes);

  return {
    clientName: bestName,
    phoneNumber: interactions[0]?.primaryPhone || 'UNKNOWN',
    treatments: allTreatments,
    treatmentAreas: allAreas as string[],
    highestQuote: allQuotes.length > 0 ? Math.max(...allQuotes) : null,
    allQuotes,
    location: bestLocation,
    objections: allObjections,
    competitiveMentions: allCompetitors,
    urgencyLevel: highestUrgency,
    nextSteps: allNextSteps.join('; ') || '',
    followUpDate,
    conversationSummary: allSummaries.join(' ') || '',
  };
}

function chooseBestName(names: VerifiedName[]): VerifiedName {
  if (names.length === 0) {
    return {
      value: null,
      sources: [],
      verified: false,
      confidence: 0,
      needsReview: true
    };
  }

  // Check if multiple sources agree
  const nameCounts = new Map<string, number>();
  for (const name of names) {
    if (name.value) {
      const normalized = name.value.toLowerCase().trim();
      nameCounts.set(normalized, (nameCounts.get(normalized) || 0) + 1);
    }
  }

  // Find most common name
  let bestName = names[0];
  let bestCount = 0;

  for (const [normalized, count] of nameCounts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestName = names.find(n => n.value?.toLowerCase().trim() === normalized) || bestName;
    }
  }

  // Merge sources
  const allSources = names.flatMap(n => n.sources);

  return {
    value: bestName.value,
    sources: allSources,
    verified: bestCount > 1,  // 2+ sources agree
    confidence: Math.min(100, bestName.confidence + (bestCount > 1 ? 20 : 0)),
    needsReview: bestCount < 2 && bestName.confidence < 70
  };
}

function chooseHighestUrgency(levels: (string | null)[]): 'High' | 'Medium' | 'Low' {
  if (levels.includes('High')) return 'High';
  if (levels.includes('Medium')) return 'Medium';
  return 'Low';
}

function calculateFollowUpDate(
  mentionedDates: string[],
  quotes: number[]
): string | null {
  // Priority 1: Use explicitly mentioned follow-up date
  if (mentionedDates.length > 0) {
    return mentionedDates[0];
  }

  // Priority 2: If quote given, default to 5 days from now
  // (2 days before 7-day quote expiration)
  if (quotes.length > 0) {
    const followUp = new Date();
    followUp.setDate(followUp.getDate() + 5);
    return followUp.toISOString().split('T')[0];
  }

  // No follow-up needed
  return null;
}

function determineSource(interactions: CapturedInteraction[]): 'Phone Call' | 'Text Message' | 'Both' {
  const hasAudio = interactions.some(i => i.source === 'audio');
  const hasText = interactions.some(i => i.source === 'ocr_8x8');

  if (hasAudio && hasText) return 'Both';
  if (hasAudio) return 'Phone Call';
  return 'Text Message';
}

function areTemporallyClose(interactions: CapturedInteraction[], maxGapMs: number): boolean {
  if (interactions.length < 2) return true;

  const timestamps = interactions
    .map(i => new Date(i.timestamp).getTime())
    .sort((a, b) => a - b);

  for (let i = 1; i < timestamps.length; i++) {
    if (timestamps[i] - timestamps[i - 1] > maxGapMs) {
      return false;
    }
  }

  return true;
}
```

---

## Notion Sync (src/app/lib/sync/notion.ts)

```typescript
import { Client } from "@notionhq/client";
import { LinkedInteractionGroup, LaserAwaySettings } from "../types";

export async function syncToNotion(
  group: LinkedInteractionGroup,
  settings: LaserAwaySettings
): Promise<string> {

  const notion = new Client({ auth: settings.notionApiKey });

  const { mergedData } = group;

  // Check for existing entry with same phone number
  const existing = await findExistingEntry(notion, settings.notionDatabaseId, group.primaryPhone);

  const properties = {
    "Client Name": {
      title: [{
        text: { content: mergedData.clientName.value || 'Unknown Client' }
      }]
    },
    "Phone Number": {
      phone_number: formatPhoneForNotion(group.primaryPhone)
    },
    "Treatment": {
      multi_select: mergedData.treatments.map(t => ({ name: t }))
    },
    "Treatment Area": {
      rich_text: [{ text: { content: mergedData.treatmentAreas.join(', ') || '' } }]
    },
    "Quote Amount": mergedData.highestQuote ? {
      number: mergedData.highestQuote
    } : { number: null },
    "Date Quoted": mergedData.highestQuote ? {
      date: { start: new Date().toISOString().split('T')[0] }
    } : { date: null },
    "Clinic Location": mergedData.location ? {
      select: { name: mergedData.location }
    } : { select: null },
    "Follow-up Date": mergedData.followUpDate ? {
      date: { start: mergedData.followUpDate }
    } : { date: null },
    "Objections": {
      rich_text: [{ text: { content: mergedData.objections.join(', ') } }]
    },
    "Competitive Mentions": {
      rich_text: [{ text: { content: mergedData.competitiveMentions.join(', ') } }]
    },
    "Urgency Level": {
      select: { name: mergedData.urgencyLevel }
    },
    "Next Steps": {
      rich_text: [{ text: { content: mergedData.nextSteps } }]
    },
    "Conversation Summary": {
      rich_text: [{ text: { content: mergedData.conversationSummary.substring(0, 2000) } }]
    },
    "Source": {
      select: { name: group.source }
    },
    "Linking Method": {
      select: { name: group.linkingMethod }
    },
    "Match Confidence": {
      number: group.linkingConfidence
    },
    "Name Confidence": {
      select: { name: getConfidenceLevel(mergedData.clientName.confidence) }
    },
    "Needs Review": {
      checkbox: group.needsReview
    },
    "Auto Paired": {
      checkbox: group.linkingMethod === 'phone_exact'
    },
  };

  let pageId: string;

  if (existing) {
    // Update existing entry
    await notion.pages.update({
      page_id: existing.id,
      properties
    });
    pageId = existing.id;
  } else {
    // Create new entry
    const response = await notion.pages.create({
      parent: { database_id: settings.notionDatabaseId },
      properties
    });
    pageId = response.id;
  }

  return `https://notion.so/${pageId.replace(/-/g, '')}`;
}

async function findExistingEntry(
  notion: Client,
  databaseId: string,
  phoneNumber: string
): Promise<{ id: string } | null> {

  if (phoneNumber === 'UNKNOWN') return null;

  try {
    const response = await notion.databases.query({
      database_id: databaseId,
      filter: {
        property: "Phone Number",
        phone_number: {
          equals: formatPhoneForNotion(phoneNumber)
        }
      }
    });

    if (response.results.length > 0) {
      return { id: response.results[0].id };
    }
  } catch (error) {
    console.error('Error finding existing entry:', error);
  }

  return null;
}

function formatPhoneForNotion(phone: string): string {
  if (!phone || phone === 'UNKNOWN') return '';

  // Format as (555) 123-4567
  if (phone.length === 10) {
    return `(${phone.substring(0, 3)}) ${phone.substring(3, 6)}-${phone.substring(6)}`;
  }

  return phone;
}

function getConfidenceLevel(confidence: number): string {
  if (confidence >= 80) return 'High';
  if (confidence >= 60) return 'Medium';
  return 'Low';
}

// Initialize database schema
export async function initializeNotionDatabase(settings: LaserAwaySettings): Promise<void> {
  const notion = new Client({ auth: settings.notionApiKey });

  try {
    await notion.databases.update({
      database_id: settings.notionDatabaseId,
      title: [{ text: { content: "LaserAway Client Interactions" } }],
      properties: {
        "Client Name": { title: {} },
        "Phone Number": { phone_number: {} },
        "Treatment": { multi_select: { options: [
          { name: "Laser Hair Removal" },
          { name: "CoolSculpting" },
          { name: "Botox" },
          { name: "Clear + Brilliant" },
          { name: "Potenza" },
        ]}},
        "Treatment Area": { rich_text: {} },
        "Quote Amount": { number: { format: "dollar" } },
        "Date Quoted": { date: {} },
        "Clinic Location": { select: { options: [
          { name: "Novato" },
          { name: "Corte Madera" },
          { name: "Other" },
        ]}},
        "Follow-up Date": { date: {} },
        "Objections": { rich_text: {} },
        "Competitive Mentions": { rich_text: {} },
        "Urgency Level": { select: { options: [
          { name: "High", color: "red" },
          { name: "Medium", color: "yellow" },
          { name: "Low", color: "gray" },
        ]}},
        "Next Steps": { rich_text: {} },
        "Conversation Summary": { rich_text: {} },
        "Source": { select: { options: [
          { name: "Phone Call" },
          { name: "Text Message" },
          { name: "Both" },
        ]}},
        "Linking Method": { select: { options: [
          { name: "phone_exact" },
          { name: "name_fallback" },
          { name: "manual" },
        ]}},
        "Match Confidence": { number: {} },
        "Name Confidence": { select: { options: [
          { name: "High" },
          { name: "Medium" },
          { name: "Low" },
        ]}},
        "Needs Review": { checkbox: {} },
        "Auto Paired": { checkbox: {} },
      }
    });
  } catch (error) {
    console.error('Failed to initialize database schema:', error);
  }
}
```

---

## Settings Store (src/app/lib/store/settings-store.ts)

```typescript
import { pipe } from "@screenpipe/js";
import { LaserAwaySettings } from "../types";

const DEFAULT_SETTINGS: LaserAwaySettings = {
  ollamaBaseUrl: 'http://localhost:11434',
  aiModel: 'qwen2.5:7b',
  notionApiKey: '',
  notionDatabaseId: '',
  workHoursStart: '08:00',
  workHoursEnd: '18:00',
  phoneMatchConfidenceThreshold: 70,
  autoSyncThreshold: 80,
  reviewQueueThreshold: 50,
  autoSyncPhoneMatched: true,
  requireReviewForNameMatched: true,
};

class SettingsStore {
  async loadPipeSettings(pipeName: string): Promise<LaserAwaySettings> {
    try {
      const settingsManager = pipe.settings;
      const rawSettings = await settingsManager.getAll();

      const pipeSettings = rawSettings.customSettings?.[pipeName] || {};

      return {
        ...DEFAULT_SETTINGS,
        ...pipeSettings
      };
    } catch (error) {
      console.error('Error loading settings:', error);
      return DEFAULT_SETTINGS;
    }
  }

  async savePipeSettings(pipeName: string, settings: Partial<LaserAwaySettings>): Promise<void> {
    try {
      const settingsManager = pipe.settings;
      const rawSettings = await settingsManager.getAll();

      const customSettings = rawSettings.customSettings || {};
      customSettings[pipeName] = {
        ...(customSettings[pipeName] || {}),
        ...settings
      };

      await settingsManager.update({ customSettings });
    } catch (error) {
      console.error('Error saving settings:', error);
    }
  }
}

export const settingsStore = new SettingsStore();
```

---

## Relevance Filtering (src/app/lib/capture/relevance.ts)

```typescript
import Ollama from 'ollama';
import { CapturedInteraction, LaserAwaySettings } from "../types";

const RELEVANCE_PROMPT = `Analyze this content and determine if it's a CLIENT INTERACTION for a LaserAway treatment consultation.

CONTENT:
{content}

A CLIENT INTERACTION includes:
- Phone calls or texts with potential/current clients
- Discussions about cosmetic treatments
- Pricing, scheduling, or booking discussions
- Follow-up conversations about treatments

NOT client interactions:
- Internal team messages
- Personal conversations
- System notifications
- Unrelated web browsing

Respond with JSON only:
{
  "isClientInteraction": true or false,
  "confidence": 0-100,
  "reasoning": "brief explanation"
}`;

export async function filterRelevantInteractions(
  interactions: CapturedInteraction[],
  settings: LaserAwaySettings
): Promise<CapturedInteraction[]> {

  const relevant: CapturedInteraction[] = [];

  for (const interaction of interactions) {
    // Quick keyword check first (fast)
    if (hasClientKeywords(interaction.rawContent)) {
      relevant.push(interaction);
      continue;
    }

    // AI check for borderline cases
    const isRelevant = await checkRelevanceWithAI(interaction, settings);

    if (isRelevant) {
      relevant.push(interaction);
    }
  }

  return relevant;
}

function hasClientKeywords(content: string): boolean {
  const keywords = [
    'treatment', 'consultation', 'quote', 'laser', 'botox', 'coolsculpting',
    'appointment', 'schedule', 'book', 'price', 'cost', 'results',
    'laseraway', 'clear + brilliant', 'potenza', 'bikini', 'underarm',
    'hair removal', 'face', 'legs', 'arms', 'follow up', 'follow-up'
  ];

  const lowerContent = content.toLowerCase();
  return keywords.some(keyword => lowerContent.includes(keyword));
}

async function checkRelevanceWithAI(
  interaction: CapturedInteraction,
  settings: LaserAwaySettings
): Promise<boolean> {

  try {
    const ollama = new Ollama({
      host: settings.ollamaBaseUrl
    });

    const prompt = RELEVANCE_PROMPT.replace('{content}',
      interaction.rawContent.substring(0, 2000)
    );

    const response = await ollama.chat({
      model: settings.aiModel,
      messages: [{ role: 'user', content: prompt }],
      options: { temperature: 0 },
      format: 'json',
    });

    const result = JSON.parse(response.message.content);

    // Include if confident it IS a client interaction
    // Or uncertain (better to include than miss)
    return result.isClientInteraction || result.confidence < 60;

  } catch (error) {
    console.error('Relevance check failed:', error);
    return true;  // Include on error (don't miss interactions)
  }
}
```

---

## Testing Checklist

### Phase 1: Phone Extraction Validation
- [ ] Test with 20 known client interactions where phone number is visible
- [ ] Verify 8x8 OCR phone extraction (should be 95%+)
- [ ] Verify Commerce/Leads OCR phone extraction (should be 90%+)
- [ ] Verify audio transcript phone extraction (70%+ acceptable)
- [ ] Test OCR error handling (e.g., "555-1Z34" edge cases)

### Phase 2: Linking Validation
- [ ] Create test set: Same client with call + text + quote (same phone)
- [ ] Verify all three correctly linked
- [ ] Test: Two clients with similar names, different phones
- [ ] Verify kept separate

### Phase 3: Name Extraction Validation
- [ ] For phone-linked groups, check name accuracy
- [ ] Test nicknames: "Katie" in call, "Katherine" in Commerce
- [ ] Verify recognized as same person via phone match

### Phase 4: End-to-End
- [ ] Run for 1 full work day
- [ ] Check: Any missed interactions?
- [ ] Check: Any incorrect pairings?
- [ ] Review queue: Are flagged items actually uncertain?

---

## Success Criteria

- [ ] Phone extraction: 95%+ accuracy from 8x8/Commerce/Leads OCR
- [ ] Phone extraction: 70%+ accuracy from audio transcripts
- [ ] Linking by phone: 100% accuracy when phone number found
- [ ] Zero incorrect pairings via phone matching
- [ ] Name extraction: 90%+ accuracy (secondary to phone)
- [ ] Capture rate: 100% - no missed interactions during work hours
- [ ] False positive rate: <5% - review queue items that shouldn't be there
- [ ] Auto-sync rate: 80%+ - most interactions phone-linked and auto-synced

---

## Key Insights from Previous Attempts

1. **Phone numbers solve everything** - Use as primary key, eliminates name ambiguity
2. **Broad capture + smart filtering** - Don't use keyword filtering on capture
3. **Multi-source verification** - Never trust single source for names
4. **Confidence-based routing** - Only auto-sync high confidence matches
5. **OCR from structured UI fields has higher accuracy** - Prefer field-specific patterns

---

## Notes for Implementation

1. Use the **actual** Screenpipe SDK patterns from the codebase
2. pipe.json uses `crons` array, not `cron` array
3. API routes are GET endpoints at `/api/capture/route.ts`
4. Settings use `pipe.settings.getAll()` pattern
5. Notion uses `@notionhq/client` with pages.create/update
6. Ollama uses `ollama` package with chat() method
