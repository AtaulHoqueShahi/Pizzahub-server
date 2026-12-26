const express = require("express");
const { ObjectId } = require("mongodb");

const router = express.Router();

function getUserObjectId(userId) {
  if (!ObjectId.isValid(userId)) {
    return null;
  }

  return new ObjectId(userId);
}

// ==========================================
// ADMIN-ONLY AUTHORIZATION
// ==========================================

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({
      success: false,
      message: "Admin access required",
    });
  }

  next();
}

// ==========================================
// GET: CURRENT USER'S PROFILE
// ==========================================

router.get("/me", async (req, res) => {
  try {
    const userId = getUserObjectId(req.user.id);

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const user = await req.app.locals.db
      .collection("user")
      .findOne(
        { _id: userId },
        {
          projection: {
            _id: 1,
            name: 1,
            email: 1,
            image: 1,
            role: 1,
            createdAt: 1,
          },
        }
      );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.json({
      success: true,
      message: "Profile retrieved successfully",
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        image: user.image || null,
        role: user.role || "customer",
        createdAt: user.createdAt || null,
      },
    });
  } catch (error) {
    console.error("Get profile error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve profile",
    });
  }
});

// ==========================================
// PATCH: UPDATE CURRENT USER'S PROFILE
// ==========================================

router.patch("/me", async (req, res) => {
  try {
    const userId = getUserObjectId(req.user.id);

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const { name, image } = req.body || {};
    const updateData = {};

    if (name !== undefined) {
      if (
        typeof name !== "string" ||
        name.trim().length < 2 ||
        name.trim().length > 50
      ) {
        return res.status(400).json({
          success: false,
          message: "Name must be between 2 and 50 characters",
        });
      }

      updateData.name = name.trim();
    }

    if (image !== undefined) {
      if (image !== null && typeof image !== "string") {
        return res.status(400).json({
          success: false,
          message: "Invalid profile image",
        });
      }

      if (typeof image === "string") {
        try {
          const imageURL = new URL(image);

          if (!["http:", "https:"].includes(imageURL.protocol)) {
            throw new Error("Invalid image URL");
          }
        } catch {
          return res.status(400).json({
            success: false,
            message: "Please provide a valid image URL",
          });
        }
      }

      updateData.image = image;
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid profile fields provided",
      });
    }

    updateData.updatedAt = new Date();

    const result = await req.app.locals.db
      .collection("user")
      .findOneAndUpdate(
        { _id: userId },
        { $set: updateData },
        { returnDocument: "after" }
      );

    if (!result) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const user = result;

    return res.json({
      success: true,
      message: "Profile updated successfully",
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        image: user.image || null,
        role: user.role || "customer",
      },
    });
  } catch (error) {
    console.error("Update profile error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to update profile",
    });
  }
});

// ==========================================
// GET: ADMIN ONLY - VIEW ALL USERS
// ==========================================

router.get("/admin/all", requireAdmin, async (req, res) => {
  try {
    const users = await req.app.locals.db
      .collection("user")
      .find(
        {},
        {
          projection: {
            _id: 1,
            name: 1,
            email: 1,
            image: 1,
            role: 1,
            createdAt: 1,
          },
        }
      )
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();

    return res.json({
      success: true,
      count: users.length,
      users: users.map((user) => ({
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        image: user.image || null,
        role: user.role || "customer",
        createdAt: user.createdAt || null,
      })),
    });
  } catch (error) {
    console.error("Get users error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve users",
    });
  }
});

// ==========================================
// PATCH: ADMIN ONLY - CHANGE CUSTOMER/VENDOR ROLE
// ==========================================

router.patch("/admin/:userId/role", requireAdmin, async (req, res) => {
  try {
    const targetUserId = getUserObjectId(req.params.userId);

    if (!targetUserId) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const { role } = req.body || {};

    if (
      typeof role !== "string" ||
      !["customer", "vendor"].includes(role.trim().toLowerCase())
    ) {
      return res.status(400).json({
        success: false,
        message: "Role must be either customer or vendor",
      });
    }

    const newRole = role.trim().toLowerCase();
    const usersCollection = req.app.locals.db.collection("user");

    const targetUser = await usersCollection.findOne({
      _id: targetUserId,
    });

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Never allow an admin account to be changed.
    if (targetUser.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "Admin accounts cannot be changed through this endpoint",
      });
    }

    if (
      targetUser.role !== undefined &&
      !["customer", "vendor"].includes(targetUser.role)
    ) {
      return res.status(409).json({
        success: false,
        message: "This user's current role cannot be changed",
      });
    }

    const updateResult = await usersCollection.updateOne(
      {
        _id: targetUserId,
        $or: [
          { role: "customer" },
          { role: "vendor" },
          { role: { $exists: false } },
        ],
      },
      {
        $set: {
          role: newRole,
          updatedAt: new Date(),
        },
      }
    );

    if (updateResult.matchedCount === 0) {
      return res.status(409).json({
        success: false,
        message:
          "User role changed or could not be updated. Refresh and try again.",
      });
    }

    const updatedUser = await usersCollection.findOne(
      { _id: targetUserId },
      {
        projection: {
          _id: 1,
          name: 1,
          email: 1,
          image: 1,
          role: 1,
          createdAt: 1,
        },
      }
    );

    return res.json({
      success: true,
      message: `User role updated to ${newRole} successfully`,
      user: {
        id: updatedUser._id.toString(),
        name: updatedUser.name,
        email: updatedUser.email,
        image: updatedUser.image || null,
        role: updatedUser.role,
        createdAt: updatedUser.createdAt || null,
      },
    });
  } catch (error) {
    console.error("Change user role error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to update user role",
    });
  }
});

// ==========================================
// GET: ADMIN ONLY - VIEW SUBSCRIPTION TRANSACTIONS
// ==========================================

router.get("/admin/transactions", requireAdmin, async (req, res) => {
  try {
    const db = req.app.locals.db;

    const transactions = await db
      .collection("transactions")
      .find({})
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();

    // Convert vendor IDs into strings for lookup.
    const vendorIdStrings = [
      ...new Set(
        transactions
          .map((transaction) =>
            transaction.vendorId
              ? String(transaction.vendorId)
              : null
          )
          .filter((id) => id && ObjectId.isValid(id))
      ),
    ];

    const vendorObjectIds = vendorIdStrings.map(
      (id) => new ObjectId(id)
    );

    // Fetch vendor information.
    const vendors = vendorObjectIds.length
      ? await db
          .collection("user")
          .find(
            {
              _id: {
                $in: vendorObjectIds,
              },
            },
            {
              projection: {
                name: 1,
                email: 1,
              },
            }
          )
          .toArray()
      : [];

    const vendorMap = new Map(
      vendors.map((vendor) => [
        vendor._id.toString(),
        vendor,
      ])
    );

    const formattedTransactions = transactions.map(
      (transaction) => {
        const vendorId = transaction.vendorId
          ? String(transaction.vendorId)
          : "";

        const vendor = vendorMap.get(vendorId);

        return {
          id: transaction._id.toString(),

          vendorId,

          vendorName: vendor?.name || "Unknown Vendor",

          vendorEmail: vendor?.email || "Unavailable",

          plan: transaction.plan || "premium",

          amount: Number(transaction.amount || 0),

          currency: (
            transaction.currency || "usd"
          ).toUpperCase(),

          status:
            transaction.status ||
            transaction.paymentStatus ||
            "unknown",

          createdAt: transaction.createdAt || null,
        };
      }
    );

    return res.json({
      success: true,
      count: formattedTransactions.length,
      transactions: formattedTransactions,
    });
  } catch (error) {
    console.error(
      "Admin transactions error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve transactions",
    });
  }
});

module.exports = router;