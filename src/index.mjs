import "dotenv/config";

import express from "express";
import cors from "cors";

import { toNodeHandler } from "better-auth/node";

import connectDB from "./config/db.js";
import menuRoutes from "./routes/menuRoutes.js";
import { createAuth } from "./auth/auth.mjs";

const app = express();
const port = process.env.PORT || 5000;

const allowedOrigins = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  ...(process.env.CLIENT_URL || "")
    .split(",")
    .map((url) => url.trim().replace(/\/$/, ""))
    .filter(Boolean),
];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Origin not allowed by CORS"));
    },
    credentials: true,
  })
);

async function initializeServer() {
  const { client, db } = await connectDB();

  app.locals.db = db;

  console.log("MongoDB connected successfully");

  const auth = createAuth(db, client);

  // Better Auth must be before express.json()
  app.all("/api/auth/*splat", toNodeHandler(auth));

  app.use(express.json());

  app.get("/", (req, res) => {
    res.json({
      message: "PizzaHub API is running!",
    });
  });

  app.get("/api/health", (req, res) => {
    res.json({
      success: true,
      message: "PizzaHub Server is healthy",
      database: "connected",
      authentication: "configured",
    });
  });

  // Existing Menu API
  app.use("/api/menu", menuRoutes);

  // Local development only
  if (process.env.VERCEL !== "1") {
    app.listen(port, () => {
      console.log(`Server running at http://localhost:${port}`);
    });
  }
}

await initializeServer();

export default app;
