
const express = require("express");
const Stripe = require("stripe");
const { ObjectId } = require("mongodb");

const router = express.Router();

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY)
  : null;

const FRONTEND_URL = (
  process.env.CLIENT_URL?.split(",")[0]?.trim() ||
  "http://localhost:3000"
).replace(/\/$/, "");

const USERS_COLLECTION = "user";

function getUserObjectId(userId) {
  if (!userId || !ObjectId.isValid(userId)) {
    return null;
  }

  return new ObjectId(userId);
}

function getDate(value) {
  if (!value) return null;

  const date =
    value instanceof Date
      ? value
      : new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
}

function getUnixTimestamp(value) {
  const date = getDate(value);

  return date
    ? Math.floor(date.getTime() / 1000)
    : null;
}

function getPeriodEndDate(subscription) {
  const items = subscription?.items?.data || [];

  const timestamp =
    items[0]?.current_period_end ||
    subscription?.current_period_end ||
    null;

  return timestamp ? new Date(timestamp * 1000) : null;
}

function getStripeCustomerId(customer) {
  if (typeof customer === "string") return customer;
  return customer?.id || null;
}

function isPremiumActive(user) {
  if (
    !user ||
    user.subscriptionPlan !== "premium" ||
    !["active", "trialing"].includes(
      user.subscriptionStatus
    )
  ) {
    return false;
  }

  const expiresAt = getDate(user.subscriptionExpiresAt);

  return !expiresAt || expiresAt.getTime() > Date.now();
}

// ==========================================
// GET: VENDOR SUBSCRIPTION STATUS
// ==========================================

router.get("/status", async (req, res) => {
  try {
    const userId = getUserObjectId(req.user?.id);

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Invalid vendor ID",
      });
    }

    const db = req.app.locals.db;

    const user = await db
      .collection(USERS_COLLECTION)
      .findOne(
        { _id: userId },
        {
          projection: {
            name: 1,
            email: 1,
            role: 1,
            subscriptionPlan: 1,
            subscriptionExpiresAt: 1,
            subscriptionStatus: 1,
            subscriptionCancelAtPeriodEnd: 1,
            stripeCustomerId: 1,
            stripeSubscriptionId: 1,
          },
        }
      );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Vendor account not found",
      });
    }

    if (user.role !== "vendor") {
      return res.status(403).json({
        success: false,
        message: "Vendor access required",
      });
    }

    const isPremium = isPremiumActive(user);

    // Expired or inactive subscriptions must not retain Premium access.
    if (
      user.subscriptionPlan === "premium" &&
      !isPremium
    ) {
      await db.collection(USERS_COLLECTION).updateOne(
        {
          _id: userId,
          subscriptionPlan: "premium",
        },
        {
          $set: {
            subscriptionPlan: "free",
            subscriptionCancelAtPeriodEnd: false,
            updatedAt: new Date(),
          },
        }
      );
    }

    const subscription =
      user.stripeSubscriptionId || user.subscriptionStatus
        ? {
            status: user.subscriptionStatus || "inactive",
            currentPeriodEnd: getUnixTimestamp(
              user.subscriptionExpiresAt
            ),
            stripeSubscriptionId:
              user.stripeSubscriptionId || undefined,
            cancelAtPeriodEnd: Boolean(
              user.subscriptionCancelAtPeriodEnd
            ),
          }
        : null;

    return res.json({
      success: true,
      subscription,
      isPremium,
      subscriptionPlan: isPremium ? "premium" : "free",
    });
  } catch (error) {
    console.error(
      "Subscription status error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Could not fetch subscription status",
    });
  }
});

// ==========================================
// POST: SCHEDULE SUBSCRIPTION CANCELLATION
// Cancellation takes effect at period end only.
// Premium access is untouched here; the Stripe
// webhook downgrades the plan on actual deletion.
// ==========================================

router.post("/cancel", async (req, res) => {
  try {
    if (!stripe) {
      return res.status(503).json({
        success: false,
        message: "Stripe is not configured yet",
      });
    }

    // Identity comes only from the verified JWT (auth middleware).
    const userId = getUserObjectId(req.user?.id);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const db = req.app.locals.db;
    const users = db.collection(USERS_COLLECTION);

    const user = await users.findOne(
      { _id: userId },
      {
        projection: {
          role: 1,
          subscriptionPlan: 1,
          subscriptionStatus: 1,
          subscriptionExpiresAt: 1,
          subscriptionCancelAtPeriodEnd: 1,
          stripeCustomerId: 1,
          stripeSubscriptionId: 1,
        },
      }
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Vendor account not found",
      });
    }

    if (user.role !== "vendor") {
      return res.status(403).json({
        success: false,
        message: "Only vendors can cancel a Premium subscription",
      });
    }

    if (!user.stripeSubscriptionId) {
      return res.status(409).json({
        success: false,
        message: "No active Stripe subscription found for this account",
      });
    }

    // The subscription ID comes from the vendor's own record.
    // Re-retrieve it from Stripe and verify ownership before acting.
    let currentSubscription;
    try {
      currentSubscription = await stripe.subscriptions.retrieve(
        user.stripeSubscriptionId
      );
    } catch (stripeError) {
      console.error(
        "Stripe subscription lookup failed:",
        stripeError.message
      );
      return res.status(502).json({
        success: false,
        message: "Could not verify subscription with Stripe",
      });
    }

    const metadataUserId = currentSubscription.metadata?.userId;
    const stripeCustomerId = getStripeCustomerId(
      currentSubscription.customer
    );

    if (
      (metadataUserId && metadataUserId !== req.user.id) ||
      (user.stripeCustomerId &&
        stripeCustomerId &&
        user.stripeCustomerId !== stripeCustomerId)
    ) {
      return res.status(403).json({
        success: false,
        message: "Subscription does not belong to this account",
      });
    }

    if (
      !["active", "trialing"].includes(currentSubscription.status)
    ) {
      return res.status(409).json({
        success: false,
        message: "No active subscription to cancel",
      });
    }

    // Duplicate request: cancellation already scheduled here or at Stripe.
    if (
      user.subscriptionCancelAtPeriodEnd ||
      currentSubscription.cancel_at_period_end
    ) {
      return res.status(409).json({
        success: false,
        message:
          "Cancellation is already scheduled for the end of the current period",
        subscription: {
          status: user.subscriptionStatus || currentSubscription.status,
          currentPeriodEnd: getUnixTimestamp(
            user.subscriptionExpiresAt
          ),
          cancelAtPeriodEnd: true,
          stripeSubscriptionId: user.stripeSubscriptionId,
        },
      });
    }

    let updatedSubscription;
    try {
      updatedSubscription = await stripe.subscriptions.update(
        user.stripeSubscriptionId,
        { cancel_at_period_end: true }
      );
    } catch (stripeError) {
      console.error(
        "Stripe subscription cancellation failed:",
        stripeError.message
      );
      return res.status(502).json({
        success: false,
        message: "Stripe could not schedule the cancellation",
      });
    }

    const periodEnd =
      getPeriodEndDate(updatedSubscription) ||
      getDate(user.subscriptionExpiresAt);

    // Record intent only — do not change subscriptionPlan.
    await users.updateOne(
      { _id: userId },
      {
        $set: {
          subscriptionCancelAtPeriodEnd: true,
          subscriptionStatus:
            updatedSubscription.status || user.subscriptionStatus,
          subscriptionExpiresAt: periodEnd,
          updatedAt: new Date(),
        },
      }
    );

    return res.json({
      success: true,
      message:
        "Premium will remain active until the end of the current billing period",
      subscription: {
        status: updatedSubscription.status || user.subscriptionStatus,
        currentPeriodEnd: getUnixTimestamp(periodEnd),
        cancelAtPeriodEnd: true,
        stripeSubscriptionId: user.stripeSubscriptionId,
      },
    });
  } catch (error) {
    console.error(
      "Subscription cancellation error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Could not schedule subscription cancellation",
    });
  }
});

// ==========================================
// POST: CREATE STRIPE CHECKOUT SESSION
// ==========================================

router.post("/create-checkout-session", async (req, res) => {
  try {
    if (!stripe) {
      return res.status(503).json({
        success: false,
        message: "Stripe is not configured yet",
      });
    }

    const priceId = process.env.STRIPE_PRICE_ID;

    if (!priceId) {
      return res.status(503).json({
        success: false,
        message: "Stripe price is not configured",
      });
    }

    const userId = getUserObjectId(req.user?.id);

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Invalid vendor ID",
      });
    }

    const db = req.app.locals.db;
    const users = db.collection(USERS_COLLECTION);

    const user = await users.findOne(
      { _id: userId },
      {
        projection: {
          name: 1,
          email: 1,
          role: 1,
          subscriptionPlan: 1,
          subscriptionExpiresAt: 1,
          subscriptionStatus: 1,
          stripeCustomerId: 1,
        },
      }
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Vendor account not found",
      });
    }

    if (user.role !== "vendor") {
      return res.status(403).json({
        success: false,
        message: "Only vendors can subscribe to Premium",
      });
    }

    if (isPremiumActive(user)) {
      return res.status(409).json({
        success: false,
        message: "You already have an active Premium subscription",
      });
    }

    // Reuse the existing Stripe Customer when available.
    let customerId = user.stripeCustomerId || null;

    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        name: user.name,
        metadata: {
          userId: req.user.id,
        },
      });

      customerId = customer.id;

      await users.updateOne(
        { _id: userId },
        {
          $set: {
            stripeCustomerId: customerId,
            updatedAt: new Date(),
          },
        }
      );
    }

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",

      customer: customerId,

      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],

      // Redirect to the dedicated Payment Success page.
      // Premium activation still depends on verified webhook events.
      success_url:
        `${FRONTEND_URL}/payment-success`,

      // Redirect to the dedicated Payment Cancel page.
      cancel_url:
        `${FRONTEND_URL}/payment-cancel`,

      client_reference_id: req.user.id,

      metadata: {
        userId: req.user.id,
      },

      subscription_data: {
        metadata: {
          userId: req.user.id,
        },
      },
    });

    if (!session.url) {
      throw new Error("Stripe did not return a Checkout URL");
    }

    return res.json({
      success: true,
      message: "Stripe Checkout session created",
      checkoutUrl: session.url,
    });
  } catch (error) {
    console.error(
      "Stripe checkout error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Could not create checkout session",
    });
  }
});

module.exports = router;
