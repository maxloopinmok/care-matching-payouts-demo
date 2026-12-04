import express from "express";
import { ensureIndexes } from "./db/indexes.js";
import { apiRouter } from "./routes/api.js";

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

const port = Number(process.env.PORT || 3000);

async function start() {
  await ensureIndexes();
  app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
  });
}

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
