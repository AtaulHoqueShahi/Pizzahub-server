import "dotenv/config";

import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";

const baseURL = process.env.BETTER_AUTH_URL?.replace(/\/$/, "");

if (!baseURL) {
  throw new Error("BETTER_AUTH_URL is missing");
}

const JWKS = createRemoteJWKSet(
  new URL(`${baseURL}/api/auth/jwks`)
);

export function authenticate(db) {
  return async (req, res, next) => {
    try {
      const authorization = req.headers.authorization;

      if (!authorization?.startsWith("Bearer ")) {
        return res.status(401).json({
          success: false,
          message: "Authentication required",
        });
      }

      const token = authorization.slice(7);

      const { payload } = await jwtVerify(token, JWKS, {
        issuer: baseURL,
        audience: baseURL,
        algorithms: ["EdDSA"],
      });

      if (!payload.sub) {
        return res.status(401).json({
          success: false,
          message: "Invalid token subject",
        });
      }

      const userId = payload.sub;

      let user = null;

      if (ObjectId.isValid(userId)) {
        user = await db.collection("user").findOne({
          _id: new ObjectId(userId),
        });
      }

      if (!user) {
        user = await db.collection("user").findOne({
          _id: userId,
        });
      }

      if (!user) {
        return res.status(401).json({
          success: false,
          message: "User not found",
        });
      }

      req.user = {
        id: userId,
        role: user.role || "customer",
      };

      req.auth = payload;

      next();
    } catch (error) {
      console.error("Authentication error:", error.code || error.message);

      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token",
      });
    }
  };
}

export function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this resource",
      });
    }

    next();
  };
}
