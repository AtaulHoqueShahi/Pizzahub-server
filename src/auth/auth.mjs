
import "dotenv/config";

import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { jwt } from "better-auth/plugins";
import nodemailer from "nodemailer";

function createMailTransporter() {
  const {
    SMTP_HOST,
    SMTP_PORT,
    SMTP_SECURE,
    SMTP_USER,
    SMTP_PASS,
  } = process.env;

  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    console.error(
      "[PizzaHub Email] SMTP configuration is incomplete."
    );
    return null;
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 465),
    secure: SMTP_SECURE !== "false",
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });
}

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

  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();

  const googleClientSecret =
    process.env.GOOGLE_CLIENT_SECRET?.trim();

  if (Boolean(googleClientId) !== Boolean(googleClientSecret)) {
    throw new Error(
      "Both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured together."
    );
  }

  const googleConfigured = Boolean(
    googleClientId && googleClientSecret
  );

  const isProduction =
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL === "1";

  const authBaseURL = process.env.BETTER_AUTH_URL.replace(/\/$/, "");

  const clientURL = (
    process.env.CLIENT_URL ||
    "https://pizzahub-tau.vercel.app"
  ).replace(/\/$/, "");

  const trustedOrigins = [
    "http://localhost:3000",
    clientURL,
  ];

  if (googleConfigured) {
    console.log("[PizzaHub Auth] Google OAuth configured.");

    console.log(
      "[PizzaHub Auth] Google callback:",
      `${authBaseURL}/api/auth/callback/google`
    );
  }

  return betterAuth({
    database: mongodbAdapter(db, { client }),

    baseURL: authBaseURL,
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins,

    // Cross-origin cookie configuration
    advanced: {
      cookies: {
        // Normal login session cookie
        session_token: {
          attributes: {
            sameSite: isProduction ? "none" : "lax",
            secure: isProduction,
            httpOnly: true,
          },
        },

        // OAuth state verification cookie
        state: {
          attributes: {
            sameSite: isProduction ? "none" : "lax",
            secure: isProduction,
            httpOnly: true,
          },
        },
      },
    },

    ...(googleConfigured
      ? {
          socialProviders: {
            google: {
              clientId: googleClientId,
              clientSecret: googleClientSecret,

              redirectURI: `${authBaseURL}/api/auth/callback/google`,

              prompt: "select_account",
            },
          },
        }
      : {}),

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      resetPasswordTokenExpiresIn: 60 * 30,
      revokeSessionsOnPasswordReset: true,

      sendResetPassword: async ({ user, url }) => {
        try {
          const isLocalRecovery =
            process.env.NODE_ENV !== "production" &&
            process.env.ALLOW_LOCAL_ADMIN_RECOVERY === "true" &&
            user.email === process.env.ADMIN_RECOVERY_EMAIL;

          if (isLocalRecovery) {
            console.log("\n[LOCAL ADMIN RESET LINK]");
            console.log(url);
            console.log("[END LOCAL ADMIN RESET LINK]\n");
            return;
          }

          const transporter = createMailTransporter();

          if (!transporter) {
            throw new Error(
              "SMTP transporter could not be created."
            );
          }

          const from =
            process.env.SMTP_FROM || process.env.SMTP_USER;

          const safeUrl = url
            .replace(/&/g, "&amp;")
            .replace(/"/g, "&quot;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");

          await transporter.verify();

          console.log(
            "[PizzaHub Email] SMTP connection verified."
          );

          const info = await transporter.sendMail({
            from: `PizzaHub <${from}>`,
            to: user.email,
            subject: "Reset Your PizzaHub Password",

            text: `
Hello,

We received a request to reset your PizzaHub password.

Use this link to create a new password:

${url}

This link expires in 30 minutes.

If you did not request this password reset,
you can safely ignore this email.

PizzaHub Team
            `,

            html: `
              <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:30px;color:#292524;">
                <h1 style="color:#7f1d1d;">PizzaHub</h1>

                <h2>Password Reset Request</h2>

                <p>
                  We received a request to reset your PizzaHub password.
                </p>

                <p>
                  Click the button below to create a new password.
                </p>

                <p style="margin:30px 0;">
                  <a
                    href="${safeUrl}"
                    style="background:#991b1b;color:white;padding:14px 24px;border-radius:10px;text-decoration:none;font-weight:bold;"
                  >
                    Reset My Password
                  </a>
                </p>

                <p style="font-size:14px;color:#78716c;">
                  This link expires in 30 minutes.
                </p>

                <p style="font-size:14px;color:#78716c;">
                  If you did not request this reset, you can ignore this email.
                </p>

                <hr style="border:none;border-top:1px solid #eee;margin:25px 0;" />

                <p style="font-size:13px;color:#78716c;">
                  PizzaHub Team
                </p>
              </div>
            `,
          });

          console.log(
            "[PizzaHub Email] Password reset email sent.",
            {
              messageId: info.messageId,
              accepted: info.accepted.length,
              rejected: info.rejected.length,
            }
          );

          await transporter.close();
        } catch (error) {
          console.error(
            "[PizzaHub Email] Failed to send reset email:",
            error.message
          );

          throw error;
        }
      },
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
