# LaserAway Call Tracker

A Screenpipe pipe that automatically monitors LaserAway sales consultations and syncs to Notion.

## Features

- **Multi-source capture**: Phone calls (audio), 8x8 text messages (OCR), Commerce/Leads app quotes (OCR)
- **Phone-based linking**: Uses phone numbers as the primary key to correctly associate interactions
- **AI extraction**: Extracts client info, treatments, quotes, objections, urgency, and more
- **Notion sync**: Automatically syncs to your Notion database with follow-up tracking
- **Review queue**: Uncertain matches are flagged for manual review
- **Dry-run / store-only mode**: Capture + link + store in SQLite without writing to Notion

## Setup

### 1. Install dependencies

```bash
cd pipes/laseraway-call-tracker
npm install
```

### 2. Configure Notion

1. Create a Notion integration at https://www.notion.so/my-integrations
2. Create a new database in Notion
3. Share the database with your integration
4. Copy the API key and database ID

### 3. Configure the pipe

Start the pipe and visit the dashboard to configure:
- Notion API Key
- Notion Database ID
- Notion Sync Enabled / Dry-run (optional)
- Work hours (default: 08:00 - 18:00)
- AI model (default: qwen2.5:7b)

### 4. Initialize database schema

Click "Initialize Database" in the dashboard to set up the Notion database properties.

Note: The pipe adds a `Phone Digits` rich text property used as a stable idempotency key for upserts.

## How It Works

### Capture Flow

1. **Broad Capture**: Every 2 minutes, captures all audio and relevant OCR during work hours
2. **Relevance Filtering**: AI determines if content is a client interaction
3. **Phone Extraction**: Extracts phone numbers from all sources
4. **Phone-based Linking**: Groups interactions by phone number (primary key)
5. **Name Fallback**: For interactions without phone, falls back to name matching
6. **Notion Sync**: High-confidence groups auto-sync; uncertain ones go to review queue

### Phone Number Confidence

| Source | Confidence |
|--------|------------|
| 8x8 OCR (UI fields) | 95% |
| Commerce/Leads OCR | 90% |
| Audio transcript | 65-70% |

### Linking Confidence

| Method | Confidence | Auto-sync |
|--------|------------|-----------|
| Phone match | 95% | Yes |
| Name match | 60% | Review queue |

## API Endpoints

### GET /api/capture
Triggers a capture cycle (runs automatically every 2 minutes via cron)

### GET /api/settings
Returns current settings

### PUT /api/settings
Updates settings

### POST /api/settings
- `action: "validate"` - Validate Notion connection
- `action: "initialize"` - Initialize Notion database schema

### GET /api/review
Returns review queue items

### POST /api/review
- `action: "approve"` - Approve and sync to Notion
- `action: "reject"` - Reject item
- `action: "merge"` - Merge with another group

## Data Storage

Runtime data is stored in the `data/` directory as SQLite:
- `data/tracker.db` - Interactions, linked groups, customers, review queue, and action items

## Development

```bash
# Start development server
npm run dev

# Build
npm run build

# Start production server
npm start
```

## Requirements

- Screenpipe running with audio and OCR enabled
- Ollama running locally with qwen2.5:7b model
- Notion integration with database access
