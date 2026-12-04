import { Router, Request, Response } from "express";
import { getDb } from "../db/client.js";
import { Caregiver, Payout, Visit } from "../models/types.js";
import { matchCaregiverForVisit } from "../services/matching.js";
import { createPayoutForVisit } from "../services/payouts.js";
import { Filter, ObjectId } from "mongodb";

export const apiRouter = Router();

apiRouter.get("/health", (_req: Request, res: Response) => {
  res.json({ ok: true, service: "care-matching-payouts-api" });
});

// Create a caregiver
apiRouter.post("/caregivers", async (req: Request, res: Response) => {
  try {
    const { organizationId, name, skills, serviceAreas, hourlyRateSgd } = req.body;

    if (!organizationId || !name || typeof hourlyRateSgd !== "number" || hourlyRateSgd <= 0) {
      res.status(400).json({ error: "organizationId, name, and positive hourlyRateSgd are required" });
      return;
    }

    const db = await getDb();
    const doc: Caregiver = {
      organizationId: String(organizationId).trim(),
      name: String(name).trim(),
      skills: Array.isArray(skills) ? skills.map((s: string) => String(s).toLowerCase().trim()) : [],
      serviceAreas: Array.isArray(serviceAreas)
        ? serviceAreas.map((a: string) => String(a).toLowerCase().trim())
        : [],
      hourlyRateSgd,
      active: true,
      createdAt: new Date(),
    };

    const result = await db.collection<Caregiver>("caregivers").insertOne(doc);
    res.status(201).json({ ...doc, _id: result.insertedId });
  } catch (err) {
    console.error("POST /caregivers error:", err);
    res.status(500).json({ error: "Failed to create caregiver" });
  }
});

// List caregivers (optionally filtered by organizationId)
apiRouter.get("/caregivers", async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const filter: Filter<Caregiver> = {};
    if (typeof req.query.organizationId === "string" && req.query.organizationId) {
      filter.organizationId = req.query.organizationId;
    }
    const items = await db.collection<Caregiver>("caregivers").find(filter).toArray();
    res.json(items);
  } catch (err) {
    console.error("GET /caregivers error:", err);
    res.status(500).json({ error: "Failed to list caregivers" });
  }
});

// Create a care visit and attempt matching
apiRouter.post("/visits", async (req: Request, res: Response) => {
  try {
    const { organizationId, clientName, area, requiredSkills, durationHours, scheduledFor } = req.body;

    if (!organizationId || !clientName || !area || typeof durationHours !== "number" || durationHours <= 0) {
      res.status(400).json({
        error: "organizationId, clientName, area, and positive durationHours are required",
      });
      return;
    }

    const db = await getDb();
    const now = new Date();
    const visitDoc: Visit = {
      organizationId: String(organizationId).trim(),
      clientName: String(clientName).trim(),
      area: String(area).toLowerCase().trim(),
      requiredSkills: Array.isArray(requiredSkills)
        ? requiredSkills.map((s: string) => String(s).toLowerCase().trim())
        : [],
      durationHours,
      scheduledFor: scheduledFor ? String(scheduledFor) : now.toISOString(),
      status: "PENDING",
      createdAt: now,
      updatedAt: now,
    };

    const insertRes = await db.collection<Visit>("visits").insertOne(visitDoc);
    const matched = await matchCaregiverForVisit(insertRes.insertedId.toString());

    res.status(201).json(matched ?? { ...visitDoc, _id: insertRes.insertedId });
  } catch (err) {
    console.error("POST /visits error:", err);
    res.status(500).json({ error: "Failed to create visit" });
  }
});

// List visits (optionally filtered by organizationId or status)
apiRouter.get("/visits", async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const filter: Record<string, unknown> = {};
    if (typeof req.query.organizationId === "string" && req.query.organizationId) {
      filter.organizationId = req.query.organizationId;
    }
    if (typeof req.query.status === "string" && req.query.status) {
      filter.status = req.query.status;
    }

    const items = await db
      .collection<Visit>("visits")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();
    res.json(items);
  } catch (err) {
    console.error("GET /visits error:", err);
    res.status(500).json({ error: "Failed to list visits" });
  }
});

// Mark a visit as COMPLETED
apiRouter.post("/visits/:id/complete", async (req: Request, res: Response) => {
  try {
    const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    if (!ObjectId.isValid(idParam)) {
      res.status(400).json({ error: "Invalid visit ID" });
      return;
    }

    const db = await getDb();
    const visitsCol = db.collection<Visit>("visits");
    const oid = new ObjectId(idParam);

    const updated = await visitsCol.findOneAndUpdate(
      { _id: oid },
      { $set: { status: "COMPLETED", updatedAt: new Date() } },
      { returnDocument: "after" }
    );

    if (!updated) {
      res.status(404).json({ error: "Visit not found" });
      return;
    }

    res.json(updated);
  } catch (err) {
    console.error("POST /visits/:id/complete error:", err);
    res.status(500).json({ error: "Failed to complete visit" });
  }
});

// Generate an idempotent payout for a completed visit
apiRouter.post("/visits/:id/payout", async (req: Request, res: Response) => {
  try {
    const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const result = await createPayoutForVisit(idParam);

    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }

    res.status(result.alreadyExists ? 200 : 201).json({
      idempotentReplay: result.alreadyExists,
      payout: result.payout,
    });
  } catch (err) {
    console.error("POST /visits/:id/payout error:", err);
    res.status(500).json({ error: "Failed to create payout" });
  }
});

// List payouts (optionally filtered by organizationId)
apiRouter.get("/payouts", async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const filter: Filter<Payout> = {};
    if (typeof req.query.organizationId === "string" && req.query.organizationId) {
      filter.organizationId = req.query.organizationId;
    }

    const items = await db
      .collection<Payout>("payouts")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();
    res.json(items);
  } catch (err) {
    console.error("GET /payouts error:", err);
    res.status(500).json({ error: "Failed to list payouts" });
  }
});