import { configure as serverlessExpress } from "@codegenie/serverless-express";
import express from "express";
import { getDb } from "./db/client.js";
import { ensureIndexes } from "./db/indexes.js";
import { Visit } from "./models/types.js";
import { apiRouter } from "./routes/api.js";
import { matchCaregiverForVisit } from "./services/matching.js";
import { createPayoutForVisit } from "./services/payouts.js";

const app = express();
app.use(express.json());

app.get("/", (_req, res) => {
  res.json({
    ok: true,
    service: "care-matching-payouts-api",
    endpoints: ["/api/health", "/api/caregivers", "/api/visits", "/api/payouts"],
  });
});

app.use("/api", apiRouter);

type LambdaHandler = ReturnType<typeof serverlessExpress>;
let handlerInstance: LambdaHandler | null = null;
let indexesEnsured = false;

async function initOnce(): Promise<void> {
  if (!indexesEnsured) {
    await ensureIndexes();
    indexesEnsured = true;
  }
}

async function getExpressHandler(): Promise<LambdaHandler> {
  await initOnce();
  if (!handlerInstance) {
    handlerInstance = serverlessExpress({ app });
  }
  return handlerInstance;
}

async function runPayoutBatch(): Promise<{ scanned: number; created: number; replayed: number; errors: number }> {
  const db = await getDb();
  const visitsCol = db.collection<Visit>("visits");
  const payoutsCol = db.collection("payouts");

  // Find COMPLETED visits that do not yet have a payout
  const completedVisits = await visitsCol.find({ status: "COMPLETED" }).toArray();
  let scanned = 0;
  let created = 0;
  let replayed = 0;
  let errors = 0;

  for (const visit of completedVisits) {
    if (!visit._id) continue;
    const visitId = visit._id.toString();
    const existing = await payoutsCol.findOne({ visitId });
    if (existing) continue;

    scanned += 1;
    const res = await createPayoutForVisit(visitId);
    if (res.error) {
      errors += 1;
      console.error(`Batch payout failed for visit ${visitId}:`, res.error);
    } else if (res.alreadyExists) {
      replayed += 1;
    } else {
      created += 1;
    }
  }

  return { scanned, created, replayed, errors };
}

interface SqsRecord {
  messageId?: string;
  eventSource?: string;
  body?: string;
}

interface SqsEvent {
  Records?: SqsRecord[];
}

interface SchedulerEvent {
  event?: string;
  source?: string;
}

function isSqsEvent(event: unknown): event is SqsEvent {
  if (!event || typeof event !== "object") return false;
  const records = (event as SqsEvent).Records;
  return Array.isArray(records) && records.length > 0 && records[0]?.eventSource === "aws:sqs";
}

function isSchedulerBatchEvent(event: unknown): boolean {
  if (!event || typeof event !== "object") return false;
  const e = event as SchedulerEvent;
  return e.event === "PAYOUT_BATCH_TICK" || e.source === "aws.scheduler";
}

async function handleDomainPayload(payload: Record<string, unknown>): Promise<void> {
  if (payload.event === "PAYOUT_BATCH_TICK") {
    const summary = await runPayoutBatch();
    console.log("PAYOUT_BATCH_TICK completed:", summary);
    return;
  }

  if (payload.event === "VISIT_CREATED" && typeof payload.visitId === "string") {
    await matchCaregiverForVisit(payload.visitId);
    return;
  }

  if (payload.event === "VISIT_COMPLETED" && typeof payload.visitId === "string") {
    await createPayoutForVisit(payload.visitId);
    return;
  }

  console.log("Unhandled event payload:", payload);
}

export const handler = async (event: unknown, context: unknown) => {
  await initOnce();

  if (isSqsEvent(event)) {
    const records = event.Records ?? [];
    for (const record of records) {
      if (!record.body) continue;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(record.body) as Record<string, unknown>;
      } catch {
        console.warn("Non-JSON SQS body received:", record.body);
        continue;
      }
      await handleDomainPayload(parsed);
    }
    return { ok: true, processedRecords: records.length };
  }

  if (isSchedulerBatchEvent(event)) {
    const summary = await runPayoutBatch();
    console.log("Scheduled payout batch completed:", summary);
    return { ok: true, batch: summary };
  }

  const fn = await getExpressHandler();
  return fn(event, context, () => {});
};
