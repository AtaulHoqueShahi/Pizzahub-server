const express = require("express");
const Stripe = require("stripe");

const router = express.Router();

// Stripe Webhook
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

    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        signature,
        webhookSecret
      );
    } catch (error) {
      console.error("Stripe signature verification failed:", error.message);

      return res.status(400).json({
        success: false,
        message: "Invalid Stripe webhook signature",
      });
    }

    const db = req.app.locals.db;
    const subscriptions = db.collection("vendorSubscriptions");

    try {
      switch (event.type) {
        case "checkout.session.completed": {
          const session = event.data.object;

          if (session.mode !== "subscription") {
            break;
          }

          const userId =
            session.metadata?.userId ||
            session.client_reference_id;

          const subscriptionId =
            typeof session.subscription === "string"
              ? session.subscription
              : session.subscription?.id;

          const customerId =
            typeof session.customer === "string"
              ? session.customer
              : session.customer?.id;

          if (!userId || !subscriptionId) {
            console.error("Missing user or subscription ID");
            break;
          }

          const stripeSubscription =
            await stripe.subscriptions.retrieve(subscriptionId);

          const subscriptionItem =
            stripeSubscription.items?.data?.[0];

          await subscriptions.updateOne(
            { userId },
            {
              $set: {
                userId,
                stripeCustomerId: customerId || null,
                stripeSubscriptionId: subscriptionId,
                status: stripeSubscription.status,
                priceId: subscriptionItem?.price?.id || null,
                currentPeriodEnd:
                  subscriptionItem?.current_period_end || null,
                updatedAt: new Date(),
              },
              $setOnInsert: {
                createdAt: new Date(),
              },
            },
            { upsert: true }
          );

          break;
        }

        case "customer.subscription.updated":
        case "customer.subscription.deleted": {
          const subscription = event.data.object;

          const existing = await subscriptions.findOne({
            stripeSubscriptionId: subscription.id,
          });

          const userId =
            subscription.metadata?.userId ||
            existing?.userId;

          if (!userId) {
            console.error(
              "Vendor not found for subscription:",
              subscription.id
            );
            break;
          }

          const subscriptionItem =
            subscription.items?.data?.[0];

          await subscriptions.updateOne(
            {
              stripeSubscriptionId: subscription.id,
            },
            {
              $set: {
                userId,
                stripeCustomerId:
                  typeof subscription.customer === "string"
                    ? subscription.customer
                    : subscription.customer?.id || null,
                stripeSubscriptionId: subscription.id,
                status: subscription.status,
                priceId: subscriptionItem?.price?.id || null,
                currentPeriodEnd:
                  subscriptionItem?.current_period_end || null,
                updatedAt: new Date(),
              },
              $setOnInsert: {
                createdAt: new Date(),
              },
            },
            { upsert: true }
          );

          break;
        }

        default:
          console.log("Unhandled Stripe event:", event.type);
      }

      return res.json({
        success: true,
        received: true,
      });
    } catch (error) {
      console.error("Stripe webhook processing error:", error);

      return res.status(500).json({
        success: false,
        message: "Webhook processing failed",
      });
    }
  }
);

module.exports = router;