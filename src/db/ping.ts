import { getDb, getMongoClient } from "./client.js";

async function main() {
  try {
    const db = await getDb();
    const result = await db.command({ ping: 1 });
    console.log("Connected to MongoDB Cluster0! Ping response:", result);
  } catch (err) {
    console.error("Failed to connect to MongoDB:", err);
    process.exitCode = 1;
  } finally {
    const client = await getMongoClient();
    await client.close();
  }
}

main();
