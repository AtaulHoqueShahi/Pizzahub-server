import "dotenv/config";

import express from "express";
import cors from "cors";

import { toNodeHandler } from "better-auth/node";

import connectDB from "./config/db.js";

import menuRoutes from "./routes/menuRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import vendorMenuRoutes from "./routes/vendorMenuRoutes.js";
import adminMenuRoutes from "./routes/adminMenuRoutes.js";
import subscriptionRoutes from "./routes/subscriptionRoutes.js";
import stripeWebhook from "./routes/stripeWebhook.js";
import uploadRoutes from "./routes/uploadRoutes.js";

import { createAuth } from "./auth/auth.mjs";

import {
  authenticate,
  authorize,
} from "./middleware/authMiddleware.mjs";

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

  // Better Auth routes
  app.all("/api/auth/*splat", toNodeHandler(auth));

  // Stripe Webhook must be registered before express.json()
  app.use("/api/stripe/webhook", stripeWebhook);

  // JSON body parser for other APIs
  app.use(express.json());

  // Home route
  app.get("/", (req, res) => {
    res.json({
      message: "PizzaHub API is running!",
    });
  });

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({
      success: true,
      message: "PizzaHub Server is healthy",
      database: "connected",
      authentication: "configured",
    });
  });

  // JWT Protected Test Route
  app.get(
    "/api/protected-test",
    authenticate(db),
    (req, res) => {
      res.json({
        success: true,
        message: "JWT authentication successful",
        user: {
          id: req.user.id,
          role: req.user.role,
        },
      });
    }
  );

  // Admin Authorization Test
  app.get(
    "/api/admin-test",
    authenticate(db),
    authorize("admin"),
    (req, res) => {
      res.json({
        success: true,
        message: "Admin authorization successful",
        user: req.user,
      });
    }
  );

  // User Management API
  app.use(
    "/api/users",
    authenticate(db),
    (req, res, next) => {
      if (
        req.path === "/admin/all" &&
        req.method === "GET"
      ) {
        return authorize("admin")(req, res, next);
      }

      next();
    },
    userRoutes
  );

  // Public Menu API
  app.use("/api/menu", menuRoutes);

  // Customer and Admin Order API
  app.use(
    "/api/orders",
    authenticate(db),
    orderRoutes
  );

  // Vendor Menu Management API
  app.use(
    "/api/vendor/menu",
    authenticate(db),
    authorize("vendor"),
    vendorMenuRoutes
  );

  // Vendor Image Upload API
  app.use(
    "/api/vendor/upload-image",
    authenticate(db),
    authorize("vendor"),
    uploadRoutes
  );

  // Vendor Premium Subscription API
  app.use(
    "/api/vendor/subscription",
    authenticate(db),
    authorize("vendor"),
    subscriptionRoutes
  );

  // Admin Menu Approval API
  app.use(
    "/api/admin/menu",
    authenticate(db),
    authorize("admin"),
    adminMenuRoutes
  );

  // Local development server
  if (process.env.VERCEL !== "1") {
    app.listen(port, () => {
      console.log(`Server running at http://localhost:${port}`);
    });
  }
}

await initializeServer();

export default app;