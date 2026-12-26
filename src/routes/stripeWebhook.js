const express = require("express");
const Stripe = require("stripe");
const { ObjectId } = require("mongodb");

const router = express.Router();

const USERS_COLLECTION = "user";
const TRANSACTIONS_COLLECTION = "transactions";

function getUserObjectId(userId) {
  if (!userId || !ObjectId.isValid(userId)) {
    return null;
  }

  return new ObjectId(userId);
}

function getCustomerId(customer) {
  if (typeof customer === "string") {
    return customer;
  }

  return customer?.id || null;
}

function getSubscriptionId(subscription) {
  if (typeof subscription === "string") {
    return subscription;
  }

  return subscription?.id || null;
}

function getPeriodEnd(subscription) {
  const item = subscription.items?.data?.[0];

  const timestamp =
    item?.current_period_end ||
    subscription.current_period_end ||
    null;

  return timestamp ? new Date(timestamp * 1000) : null;
}

function isSubscriptionActive(subscription) {
  return ["active", "trialing"].includes(subscription.status);
}

// ==========================================
// UPDATE VENDOR SUBSCRIPTION
// ==========================================

async function updateVendorSubscription(
  db,
  subscription,
  userIdOverride = null,
  paymentConfirmed = true
) {
  const userId =
    userIdOverride ||
    subscription.metadata?.userId;

  const userObjectId = getUserObjectId(userId);

  if (!userObjectId) {
    console.error(
      "Invalid or missing vendor ID for subscription:",
      subscription.id
    );

    return false;
  }

  const users = db.collection(USERS_COLLECTION);

  const vendor = await users.findOne({
    _id: userObjectId,
    role: "vendor",
  });

  if (!vendor) {
    console.error(
      "Vendor account not found:",
      userId
    );

    return false;
  }

  const active =
    paymentConfirmed &&
    isSubscriptionActive(subscription);

  const periodEnd = getPeriodEnd(subscription);

  const updateData = {
    subscriptionPlan: active ? "premium" : "free",
    subscriptionStatus: subscription.status,
    subscriptionExpiresAt: periodEnd,
    stripeCustomerId: getCustomerId(subscription.customer),
    stripeSubscriptionId: subscription.id,
    updatedAt: new Date(),
  };

  await users.updateOne(
    { _id: userObjectId, role: "vendor" },
    {
      $set: updateData,
    }
  );

  console.log(
    `[PizzaHub Stripe] Vendor ${userId} subscription: ${
      active ? "PREMIUM" : "FREE"
    }`
  );

  return true;
}

// ==========================================
// SAVE CHECKOUT TRANSACTION
// ==========================================

async function saveCheckoutTransaction(
  db,
  session,
  paymentStatus
) {
  if (!session.id) {
    throw new Error("Stripe Checkout Session ID is missing");
  }

  const amountMinor = Number(session.amount_total || 0);

  const transaction = {
    vendorId:
      session.metadata?.userId ||
      session.client_reference_id,

    plan: "premium",

    amount: Number((amountMinor / 100).toFixed(2)),

    currency: (session.currency || "usd").toLowerCase(),

    stripeSessionId: session.id,

    stripeSubscriptionId:
      getSubscriptionId(session.subscription),

    status: paymentStatus,

    updatedAt: new Date(),
  };

  await db
    .collection(TRANSACTIONS_COLLECTION)
    .updateOne(
      { stripeSessionId: session.id },
      {
        $set: transaction,
        $setOnInsert: {
          createdAt: session.created
            ? new Date(session.created * 1000)
            : new Date(),
        },
      },
      { upsert: true }
    );
}

// ==========================================
// STRIPE WEBHOOK
// ==========================================

router.post(
  "/",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!secretKey || !webhookSecret) {
      return res.status(503).json({
        success: false,
        message: "Stripe webhook is not configured",
      });
    }

    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({
        success: false,
        message: "Invalid webhook request body",
      });
    }

    const stripe = new Stripe(secretKey);

    const signature = req.headers["stripe-signature"];

    if (!signature) {
      return res.status(400).json({
        success: false,
        message: "Stripe signature is missing",
      });
    }

    let event;

    // Verify Stripe signature before processing anything.
    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        signature,
        webhookSecret
      );
    } catch (error) {
      console.error(
        "[PizzaHub Stripe] Signature verification failed:",
        error.message
      );

      return res.status(400).json({
        success: false,
        message: "Invalid Stripe webhook signature",
      });
    }

    const db = req.app.locals.db;

    if (!db) {
      return res.status(500).json({
        success: false,
        message: "Database is unavailable",
      });
    }

    try {
      switch (event.type) {
        // ======================================
        // CHECKOUT COMPLETED / PAYMENT SUCCEEDED
        // ======================================

        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded": {
          const session = event.data.object;

          if (session.mode !== "subscription") {
            break;
          }

          const userId =
            session.metadata?.userId ||
            session.client_reference_id;

          const subscriptionId =
            getSubscriptionId(session.subscription);

          if (!userId || !subscriptionId) {
            console.error(
              "[PizzaHub Stripe] Missing vendor or subscription ID"
            );
            break;
          }

          const stripeSubscription =
            await stripe.subscriptions.retrieve(subscriptionId);

          const paymentConfirmed =
            session.payment_status === "paid" ||
            session.payment_status === "no_payment_required";

          await updateVendorSubscription(
            db,
            stripeSubscription,
            userId,
            paymentConfirmed
          );

          await saveCheckoutTransaction(
            db,
            session,
            paymentConfirmed ? session.payment_status : "pending"
          );

          break;
        }

        // ======================================
        // ASYNC PAYMENT FAILED
        // ======================================

        case "checkout.session.async_payment_failed": {
          const session = event.data.object;

          await saveCheckoutTransaction(
            db,
            session,
            "failed"
          );

          const subscriptionId =
            getSubscriptionId(session.subscription);

          const userId =
            session.metadata?.userId ||
            session.client_reference_id;

          if (subscriptionId && userId) {
            const stripeSubscription =
              await stripe.subscriptions.retrieve(subscriptionId);

            await updateVendorSubscription(
              db,
              stripeSubscription,
              userId,
              false
            );
          }

          break;
        }

        // ======================================
        // CHECKOUT EXPIRED
        // ======================================

        case "checkout.session.expired": {
          const session = event.data.object;

          if (session.mode === "subscription") {
            await saveCheckoutTransaction(
              db,
              session,
              "expired"
            );
          }

          break;
        }

        // ======================================
        // SUBSCRIPTION UPDATED
        // ======================================

        case "customer.subscription.updated": {
          const subscription = event.data.object;

          let userId = subscription.metadata?.userId;

          if (!userId) {
            const existingUser = await db
              .collection(USERS_COLLECTION)
              .findOne({
                stripeSubscriptionId: subscription.id,
              });

            userId = existingUser?._id?.toString();
          }

          if (!userId) {
            console.error(
              "[PizzaHub Stripe] Vendor not found for subscription:",
              subscription.id
            );
            break;
          }

          await updateVendorSubscription(
            db,
            subscription,
            userId,
            true
          );

          break;
        }

        // ======================================
        // SUBSCRIPTION DELETED
        // ======================================

        case "customer.subscription.deleted": {
          const subscription = event.data.object;

          let userId = subscription.metadata?.userId;

          if (!userId) {
            const existingUser = await db
              .collection(USERS_COLLECTION)
              .findOne({
                stripeSubscriptionId: subscription.id,
              });

            userId = existingUser?._id?.toString();
          }

          if (!userId) {
            console.error(
              "[PizzaHub Stripe] Vendor not found for cancelled subscription:",
              subscription.id
            );
            break;
          }

          await updateVendorSubscription(
            db,
            subscription,
            userId,
            false
          );

          break;
        }

        default:
          console.log(
            "[PizzaHub Stripe] Unhandled event:",
            event.type
          );
      }

      return res.json({
        success: true,
        received: true,
      });
    } catch (error) {
      console.error(
        "[PizzaHub Stripe] Webhook processing error:",
        error
      );

      // Return 500 so Stripe can retry failed webhook delivery.
      return res.status(500).json({
        success: false,
        message: "Webhook processing failed",
      });
    }
  }
);

module.exports = router;