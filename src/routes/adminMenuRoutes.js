
const express = require("express");
const { ObjectId } = require("mongodb");

const router = express.Router();

const USERS_COLLECTION = "user";
const MENU_COLLECTION = "menuItems";

function getUserObjectId(userId) {
  if (!userId || !ObjectId.isValid(userId)) {
    return null;
  }

  return new ObjectId(userId);
}

function isPremiumActive(user) {
  if (
    user.subscriptionPlan !== "premium" ||
    !["active", "trialing"].includes(user.subscriptionStatus)
  ) {
    return false;
  }

  if (!user.subscriptionExpiresAt) {
    return true;
  }

  const expiry = new Date(user.subscriptionExpiresAt);

  return (
    !Number.isNaN(expiry.getTime()) &&
    expiry.getTime() > Date.now()
  );
}

// ==========================================
// GET: VIEW PENDING MENU SUBMISSIONS
// ==========================================

router.get("/pending", async (req, res) => {
  try {
    const db = req.app.locals.db;

    const items = await db
      .collection(MENU_COLLECTION)
      .find({ status: "pending" })
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      success: true,
      total: items.length,
      menuItems: items,
    });
  } catch (error) {
    console.error("Pending menu query error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to load pending menu items",
    });
  }
});

// ==========================================
// PATCH: APPROVE OR REJECT MENU SUBMISSION
// ==========================================

router.patch("/:id/status", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const { id } = req.params;
    const { status } = req.body || {};

    if (!/^[a-fA-F0-9]{24}$/.test(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid menu item ID",
      });
    }

    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be approved or rejected",
      });
    }

    const menuItems = db.collection(MENU_COLLECTION);
    const itemId = new ObjectId(id);

    const pendingItem = await menuItems.findOne({
      _id: itemId,
      status: "pending",
    });

    if (!pendingItem) {
      return res.status(404).json({
        success: false,
        message: "Pending menu item not found",
      });
    }

    // ======================================
    // CHECK VENDOR PLAN BEFORE APPROVAL
    // ======================================

    if (status === "approved") {
      const vendorObjectId = getUserObjectId(
        pendingItem.vendorId
      );

      if (!vendorObjectId) {
        return res.status(400).json({
          success: false,
          message: "Invalid vendor account ID",
        });
      }

      const vendor = await db
        .collection(USERS_COLLECTION)
        .findOne({
          _id: vendorObjectId,
          role: "vendor",
        });

      if (!vendor) {
        return res.status(404).json({
          success: false,
          message: "Vendor account not found",
        });
      }

      const premium = isPremiumActive(vendor);

      if (!premium) {
        // Demo items are excluded from vendor limits.
        const approvedCount = await menuItems.countDocuments({
          vendorId: pendingItem.vendorId,
          status: "approved",
          isDemo: { $ne: true },
        });

        if (approvedCount >= 3) {
          return res.status(403).json({
            success: false,
            message:
              "Free plan allows only 3 approved menu items. This vendor must upgrade to Premium before publishing more items.",
            approvedCount,
            limit: 3,
          });
        }
      }
    }

    // ======================================
    // UPDATE APPROVAL STATUS
    // ======================================

    const now = new Date();

    const result = await menuItems.updateOne(
      {
        _id: itemId,
        status: "pending",
      },
      {
        $set: {
          status,
          reviewedAt: now,
          reviewedBy: req.user.id,
          updatedAt: now,
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(409).json({
        success: false,
        message:
          "This menu item has already been reviewed. Refresh and try again.",
      });
    }

    const updatedItem = await menuItems.findOne({
      _id: itemId,
    });

    return res.json({
      success: true,
      message:
        status === "approved"
          ? "Menu item approved successfully"
          : "Menu item rejected successfully",
      menuItem: updatedItem,
    });
  } catch (error) {
    console.error("Menu review error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to review menu item",
    });
  }
});

module.exports = router;
