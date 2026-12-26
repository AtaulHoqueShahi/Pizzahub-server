const express = require("express");
const Stripe = require("stripe");

const router = express.Router();

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY)
  : null;

const FRONTEND_URL =
  process.env.CLIENT_URL?.split(",")[0]?.trim() ||
  "http://localhost:3000";

// Get vendor subscription status
router.get("/status", async (req, res) => {
  try {
    const db = req.app.locals.db;

    const subscription = await db
      .collection("vendorSubscriptions")
      .findOne({
        userId: req.user.id,
      });

    return res.json({
      success: true,
      subscription: subscription || null,
      isPremium:
        subscription?.status === "active" ||
        subscription?.status === "trialing",
    });
  } catch (error) {
    console.error("Subscription status error:", error);

    return res.status(500).json({
      success: false,
      message: "Could not fetch subscription status",
    });
  }
});

// Create Stripe Checkout Session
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

    const db = req.app.locals.db;

    const subscriptions = db.collection("vendorSubscriptions");

    const existing = await subscriptions.findOne({
      userId: req.user.id,
      status: { $in: ["active", "trialing"] },
    });

    if (existing) {
      return res.status(409).json({
        success: false,
        message: "You already have an active Premium subscription",
      });
    }

    let customerId = null;

    const previousSubscription = await subscriptions.findOne({
      userId: req.user.id,
      stripeCustomerId: { $exists: true, $ne: null },
    });

    if (previousSubscription?.stripeCustomerId) {
      customerId = previousSubscription.stripeCustomerId;
    } else {
      const customer = await stripe.customers.create({
        metadata: {
          userId: req.user.id,
        },
      });

      customerId = customer.id;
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
      success_url:
        `${FRONTEND_URL}/dashboard/vendor?subscription=success`,
      cancel_url:
        `${FRONTEND_URL}/dashboard/vendor?subscription=cancelled`,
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

    return res.json({
      success: true,
      checkoutUrl: session.url,
    });
  } catch (error) {
    console.error("Stripe checkout error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Could not create checkout session",
    });
  }
});

module.exports = router;