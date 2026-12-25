
import "dotenv/config";

import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { jwt } from "better-auth/plugins";

export function createAuth(db, client) {
  if (!process.env.BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET is missing");
  }

  if (!process.env.BETTER_AUTH_URL) {
    throw new Error("BETTER_AUTH_URL is missing");
  }

  if (!db || !client) {
    throw new Error("MongoDB database and client are required");
  }

  const trustedOrigins = [
    "http://localhost:3000",
    "https://pizzahub-tau.vercel.app",
    process.env.CLIENT_URL,
  ]
    .filter(Boolean)
    .map((origin) => origin.replace(/\/$/, ""));

  return betterAuth({
    database: mongodbAdapter(db, { client }),

    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins,

    emailAndPassword: {
      enabled: true,
    },

    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "customer",
          input: false,
        },
      },
    },

    plugins: [jwt()],
  });
}
