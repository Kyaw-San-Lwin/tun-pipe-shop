# Usability Test Plan

## Overview

This test plan defines the methodology for conducting usability testing of the Tun Pipe Shop web application. The goal is to measure actual usability — distinct from technical correctness or build success — through structured task-based evaluation.

## Participants

**Target sample size:** 5–8 participants

**Preferred participant profiles:**
- 2–3 actual Tun Pipe Shop staff members (if available)
- 2–3 representative operational users familiar with retail/wholesale workflows
- 1–2 project stakeholders (owner/manager)

**Recruitment criteria:**
- Users who are or would be authorised to use the system (Owner or Staff role)
- Familiarity with Tun Pipe Shop's business operations (products, warehouses, customers, suppliers)
- No specialist technical knowledge required

> **Note:** Do not create fake participant identities. Real participants or stakeholders should be recruited. If actual Tun Pipe Shop staff are unavailable, use representative users who understand retail/wholesale inventory workflows.

## Environment

| Item | Details |
|------|---------|
| URL | `http://localhost:5174` (Vite dev server) |
| Authentication | Pre-configured test credentials (provided separately) |
| Recording | Screen capture + audio via [insert method, e.g. QuickTime, OBS, Zoom] |
| Roles tested | Both Owner and Staff perspectives |

## Recording

Document the chosen recording method. If screen + audio is used, note:
- Software used (e.g., OBS Studio 30.x)
- Recording start time
- File naming convention (e.g., `participant-01-task-1.mp4`)

Do not claim recordings exist if they have not been made.

## Tasks

Each task includes a participant instruction, a start cue, success criteria, and an end criterion.

### Task 1: Product Search and Availability Check

**Workflow group:** Product Search → Availability (Walkthrough 1)

| Field | Description |
|-------|-------------|
| **Instruction** | "Find [product name] and tell me how many units are available in total, and which warehouse has stock." |
| **Start cue** | Participant begins when instructed. Start timer. |
| **Success criteria** | Participant identifies the correct product, locates the warehouse with stock, and correctly states the total available quantity. |
| **End criterion** | Task completed or participant gives up. Stop timer. |

### Task 2: Create a Wholesale Sale

**Workflow group:** Wholesale Order → Payment → Delivery (Walkthrough 2)

| Field | Description |
|-------|-------------|
| **Instruction** | "Create a wholesale sale of 5 pieces of [product name] for [customer name]. Use the retail price shown." |
| **Start cue** | Participant begins when instructed. Start timer. |
| **Success criteria** | Participant selects Wholesale mode, selects the correct customer, adds the product with quantity 5, sees the correct total, and confirms the sale. |
| **End criterion** | Task completed or participant gives up. Stop timer. |

### Task 3: Record a Payment

**Workflow group:** Wholesale Order → Payment → Delivery (Walkthrough 2)

| Field | Description |
|-------|-------------|
| **Instruction** | "Record a cash payment of 50,000 MMK for [customer name]." |
| **Start cue** | Participant begins when instructed. Start timer. |
| **Success criteria** | Participant navigates to Payments, selects the correct customer, enters amount 50000, selects "Cash" method, and saves the payment. |
| **End criterion** | Task completed or participant gives up. Stop timer. |

### Task 4: Check Delivery Status

**Workflow group:** Wholesale Order → Payment → Delivery (Walkthrough 2)

| Field | Description |
|-------|-------------|
| **Instruction** | "Check the delivery status for sale #[sale ID]. Update it to 'Delivered'." |
| **Start cue** | Participant begins when instructed. Start timer. |
| **Success criteria** | Participant finds the delivery record, reads the current status, and updates it to "Delivered" using the status dropdown. |
| **End criterion** | Task completed or participant gives up. Stop timer. |

## Test Session Flow

1. **Welcome (5 min)** — Explain the session purpose, consent for recording, and that the system is being evaluated (not the participant).
2. **Brief training (5 min)** — Quick walkthrough of the navigation sidebar and basic interactions. Do not over-explain.
3. **Tasks (30–40 min)** — Each task completed in order. Think-aloud encouraged. Evaluator takes notes.
4. **Debrief (10 min)** — Ask participant what they found easy, difficult, confusing, or surprising.

## Metrics Collection

Metrics are recorded during each task. See `usability-results-template.md` for data collection templates.

### Quantitative Metrics
| Metric | Definition | Recording Method |
|--------|------------|-----------------|
| Task completion time | Seconds from start cue to success criterion | Stopwatch / timestamp |
| Success / failure | Did the participant complete the task within success criteria? | Binary; if failed, note root cause |
| Error frequency | Number of mistakes per task | Categorised as slip, mistake, or system error |
| Recovery time | Seconds from error detection to resumption of correct path | Stopwatch |
| Help / support required | Whether participant asked for assistance | Binary; if yes, note reason and resolution |

### Qualitative Metrics
| Metric | Definition | Recording Method |
|--------|------------|-----------------|
| Think-aloud comments | Participant observations during tasks | Audio recording notes |
| Debrief feedback | Participant's overall impressions | Notes |
| Observed confusion | Moments where participant hesitated or expressed uncertainty | Notes |

## Data Privacy

- Recording files should be stored securely and deleted after analysis unless explicit consent is given for retention.
- Remove or anonymise any personally identifiable information in notes.
- Results should report aggregate findings, not individual participant data.

## Post-Test Actions

1. Collate all metrics into `docs/hci/data/usability-results.csv`
2. Summarise findings in this document or a companion report
3. Identify top 3–5 priority issues for remediation
4. Update `docs/hci/hci-implementation-evidence.md` with verified improvements
