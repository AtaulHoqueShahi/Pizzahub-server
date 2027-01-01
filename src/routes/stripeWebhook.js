
const express = require("express");
const Stripe = require("stripe");
const { ObjectId } = require("mongodb");

const router = express.Router();

const USERS_COLLECTION = "user";
const TRANSACTIONS_COLLECTION = "transactions";

// =====================================================
// HELPER FUNCTIONS
// =====================================================

function getUserObjectId(userId) {
  if (!userId || !ObjectId.isValid(userId)) {
    return null;
  }

  return new ObjectId(userId);
}

function getExpandableId(value) {
  if (typeof value === "string") {
    return value;
  }

  return value?.id || null;
}

function getCustomerId(customer) {
  return getExpandableId(customer);
}

function getSubscriptionId(subscription) {
  return getExpandableId(subscription);
}

// Stripe's newer API versions keep billing periods
// on subscription items. Keep the top-level fallback
// for older API versions.
function getPeriodEnd(subscription) {
  const items = subscription.items?.data || [];

  const itemWithPeriod = items.find(
    (item) => item.current_period_end
  );

  const timestamp =
    itemWithPeriod?.current_period_end ||
    items[0]?.current_period_end ||
    subscription.current_period_end ||
    null;

  return timestamp
    ? new Date(timestamp * 1000)
    : null;
}

function isSubscriptionActive(subscription) {
  return ["active", "trialing"].includes(
    subscription.status
  );
}

// Resolve user ID using subscription metadata first,
// then fall back to the saved Stripe subscription ID.
async function resolveVendorUserId(db, subscription, fallbackUserId = null) {
  const metadataUserId =
    subscription.metadata?.userId ||
    fallbackUserId;

  if (getUserObjectId(metadataUserId)) {
    return metadataUserId;
  }

  const existingVendor = await db
    .collection(USERS_COLLECTION)
    .findOne(
      {
        stripeSubscriptionId: subscription.id,
        role: "vendor",
      },
      {
        projection: {
          _id: 1,
        },
      }
    );

  return existingVendor?._id?.toString() || null;
}

// Get subscription ID from Invoice objects across
// older and newer Stripe API versions.
function getInvoiceSubscriptionId(invoice) {
  const lineItems = invoice.lines?.data || [];

  return (
    getSubscriptionId(invoice.subscription) ||
    getSubscriptionId(
      invoice.parent?.subscription_details?.subscription
    ) ||
    getSubscriptionId(
      invoice.subscription_details?.subscription
    ) ||
    getSubscriptionId(
      lineItems.find(
        (line) =>
          line.parent?.subscription_item_details?.subscription
      )?.parent?.subscription_item_details?.subscription
    ) ||
    getSubscriptionId(
      lineItems.find((line) => line.subscription)?.subscription
    )
  );
}

// Get vendor ID from invoice metadata or saved subscription.
async function resolveInvoiceVendorId(db, invoice, subscriptionId) {
  const lineItems = invoice.lines?.data || [];

  const metadataUserId =
    invoice.metadata?.userId ||
    invoice.parent?.subscription_details?.metadata?.userId ||
    invoice.subscription_details?.metadata?.userId ||
    lineItems.find((line) => line.metadata?.userId)
      ?.metadata?.userId;

  if (getUserObjectId(metadataUserId)) {
    return metadataUserId;
  }

  if (!subscriptionId) {
    return null;
  }

  const existingVendor = await db
    .collection(USERS_COLLECTION)
    .findOne(
      {
        stripeSubscriptionId: subscriptionId,
        role: "vendor",
      },
      {
        projection: {
          _id: 1,
        },
      }
    );

  return existingVendor?._id?.toString() || null;
}

// =====================================================
// UPDATE VENDOR SUBSCRIPTION
// =====================================================

async function updateVendorSubscription(
  db,
  subscription,
  userIdOverride = null
) {
  const userId = await resolveVendorUserId(
    db,
    subscription,
    userIdOverride
  );

  const userObjectId = getUserObjectId(userId);

  if (!userObjectId) {
    console.error(
      "[PizzaHub Stripe] Invalid or missing vendor ID:",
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
      "[PizzaHub Stripe] Vendor account not found:",
      userId
    );

    return false;
  }

  const active = isSubscriptionActive(subscription);
  const periodEnd = getPeriodEnd(subscription);

  const updateData = {
    subscriptionPlan: active ? "premium" : "free",
    subscriptionStatus: subscription.status,
    subscriptionExpiresAt: periodEnd,
    // Reflect a scheduled (period-end) cancellation without
    // downgrading until Stripe reports the subscription inactive.
    subscriptionCancelAtPeriodEnd: Boolean(
      subscription.cancel_at_period_end
    ),
    stripeCustomerId: getCustomerId(subscription.customer),
    stripeSubscriptionId: subscription.id,
    updatedAt: new Date(),
  };

  await users.updateOne(
    {
      _id: userObjectId,
      role: "vendor",
    },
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

// =====================================================
// SAVE SUBSCRIPTION INVOICE TRANSACTION
// =====================================================

async function saveInvoiceTransaction(
  db,
  invoice,
  vendorId,
  paymentStatus,
  eventCreated
) {
  if (!invoice.id || !vendorId) {
    throw new Error(
      "Invoice ID or vendor ID is missing"
    );
  }

  const subscriptionId = getInvoiceSubscriptionId(invoice);

  const paid = paymentStatus === "paid";

  // USD subscription amount is stored in cents by Stripe.
  const amountMinor = Number(
    paid
      ? invoice.amount_paid ?? invoice.total ?? 0
      : invoice.amount_due ?? invoice.total ?? 0
  );

  const transaction = {
    vendorId: String(vendorId),

    plan: "premium",

    amount: Number(
      (amountMinor / 100).toFixed(2)
    ),

    currency: (
      invoice.currency || "usd"
    ).toLowerCase(),

    stripeInvoiceId: invoice.id,

    stripeSubscriptionId: subscriptionId,

    stripeCustomerId: getCustomerId(invoice.customer),

    stripePaymentIntentId: getExpandableId(
      invoice.payment_intent
    ),

    invoiceNumber: invoice.number || null,

    billingReason: invoice.billing_reason || null,

    status: paymentStatus,

    lastEventCreated: Number(eventCreated || 0),

    updatedAt: new Date(),
  };

  const transactions = db.collection(
    TRANSACTIONS_COLLECTION
  );

  // Prevent an older or duplicate webhook event from
  // overwriting the result of a newer event.
  const existing = await transactions.findOne(
    {
      stripeInvoiceId: invoice.id,
    },
    {
      projection: {
        lastEventCreated: 1,
      },
    }
  );

  if (
    existing &&
    Number(existing.lastEventCreated || 0) >=
      Number(eventCreated || 0)
  ) {
    console.log(
      "[PizzaHub Stripe] Duplicate or older invoice event ignored:",
      invoice.id
    );

    return;
  }

  await transactions.updateOne(
    {
      stripeInvoiceId: invoice.id,
    },
    {
      $set: transaction,

      $setOnInsert: {
        createdAt: invoice.created
          ? new Date(invoice.created * 1000)
          : new Date(),
      },
    },
    {
      upsert: true,
    }
  );

  console.log(
    `[PizzaHub Stripe] Invoice ${invoice.id}: ${paymentStatus}`
  );
}

// =====================================================
// HANDLE CHECKOUT SESSION
// =====================================================

async function handleCheckoutSession(
  db,
  stripe,
  session
) {
  if (session.mode !== "subscription") {
    return;
  }

  const subscriptionId = getSubscriptionId(
    session.subscription
  );

  const userId =
    session.metadata?.userId ||
    session.client_reference_id;

  if (!subscriptionId || !userId) {
    console.error(
      "[PizzaHub Stripe] Checkout session is missing vendor or subscription ID:",
      session.id
    );

    return;
  }

  const subscription =
    await stripe.subscriptions.retrieve(subscriptionId);

  const updated = await updateVendorSubscription(
    db,
    subscription,
    userId
  );

  if (!updated) {
    throw new Error(
      "Could not update vendor subscription from Checkout"
    );
  }
}

// =====================================================
// STRIPE WEBHOOK
// POST /api/stripe/webhook
// =====================================================

router.post(
  "/",
  express.raw({
    type: "application/json",
  }),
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

    // Verify the Stripe signature before processing.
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
        // ==========================================
        // CHECKOUT COMPLETED
        // ==========================================

        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded": {
          const session = event.data.object;

          await handleCheckoutSession(
            db,
            stripe,
            session
          );

          // The invoice events below are the source
          // of truth for payment transaction records.
          // This avoids recording the initial payment twice.
          break;
        }

        // ==========================================
        // CHECKOUT PAYMENT FAILED
        // ==========================================

        case "checkout.session.async_payment_failed": {
          const session = event.data.object;

          if (session.mode === "subscription") {
            const subscriptionId = getSubscriptionId(
              session.subscription
            );

            if (subscriptionId) {
              const subscription =
                await stripe.subscriptions.retrieve(
                  subscriptionId
                );

              await updateVendorSubscription(
                db,
                subscription,
                session.metadata?.userId ||
                  session.client_reference_id
              );
            }
          }

          break;
        }

        // ==========================================
        // CHECKOUT EXPIRED
        // ==========================================

        case "checkout.session.expired": {
          console.log(
            "[PizzaHub Stripe] Checkout session expired:",
            event.data.object.id
          );

          break;
        }

        // ==========================================
        // RECURRING PAYMENT SUCCESSFUL
        // invoice.paid
        // ==========================================

        case "invoice.paid": {
          const invoice = event.data.object;

          const subscriptionId =
            getInvoiceSubscriptionId(invoice);

          if (!subscriptionId) {
            console.log(
              "[PizzaHub Stripe] Non-subscription invoice ignored:",
              invoice.id
            );

            break;
          }

          const vendorId = await resolveInvoiceVendorId(
            db,
            invoice,
            subscriptionId
          );

          if (!vendorId) {
            throw new Error(
              `Could not identify vendor for invoice ${invoice.id}`
            );
          }

          const subscription =
            await stripe.subscriptions.retrieve(
              subscriptionId
            );

          await updateVendorSubscription(
            db,
            subscription,
            vendorId
          );

          await saveInvoiceTransaction(
            db,
            invoice,
            vendorId,
            "paid",
            event.created
          );

          break;
        }

        // ==========================================
        // RECURRING PAYMENT FAILED
        // invoice.payment_failed
        // ==========================================

        case "invoice.payment_failed": {
          const invoice = event.data.object;

          const subscriptionId =
            getInvoiceSubscriptionId(invoice);

          if (!subscriptionId) {
            console.log(
              "[PizzaHub Stripe] Non-subscription failed invoice ignored:",
              invoice.id
            );

            break;
          }

          const vendorId = await resolveInvoiceVendorId(
            db,
            invoice,
            subscriptionId
          );

          if (!vendorId) {
            throw new Error(
              `Could not identify vendor for failed invoice ${invoice.id}`
            );
          }

          const subscription =
            await stripe.subscriptions.retrieve(
              subscriptionId
            );

          // The retrieved Stripe subscription status decides
          // whether Premium access remains active.
          await updateVendorSubscription(
            db,
            subscription,
            vendorId
          );

          await saveInvoiceTransaction(
            db,
            invoice,
            vendorId,
            "failed",
            event.created
          );

          break;
        }

        // ==========================================
        // SUBSCRIPTION UPDATED
        // ==========================================

        case "customer.subscription.updated": {
          const subscription = event.data.object;

          const updated = await updateVendorSubscription(
            db,
            subscription
          );

          if (!updated) {
            console.error(
              "[PizzaHub Stripe] Could not sync updated subscription:",
              subscription.id
            );
          }

          break;
        }

        // ==========================================
        // SUBSCRIPTION DELETED
        // ==========================================

        case "customer.subscription.deleted": {
          const subscription = event.data.object;

          const updated = await updateVendorSubscription(
            db,
            subscription
          );

          if (!updated) {
            console.error(
              "[PizzaHub Stripe] Could not sync deleted subscription:",
              subscription.id
            );
          }

          break;
        }

        default: {
          console.log(
            "[PizzaHub Stripe] Unhandled event:",
            event.type
          );
        }
      }

      return res.json({
        success: true,
        received: true,
      });
    } catch (error) {
      console.error(
        "[PizzaHub Stripe] Webhook processing error:",
        error.message
      );

      // Return 500 so Stripe can retry delivery.
      return res.status(500).json({
        success: false,
        message: "Webhook processing failed",
      });
    }
  }
);

module.exports = router;
