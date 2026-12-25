
const express = require("express");
const { ObjectId } = require("mongodb");

const router = express.Router();

// GET: View pending menu submissions
router.get("/pending", async (req, res) => {
  try {
    const db = req.app.locals.db;

    const items = await db
      .collection("menuItems")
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

// PATCH: Approve or reject a menu submission
router.patch("/:id/status", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const { id } = req.params;
    const { status } = req.body;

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

    const now = new Date();

    const result = await db.collection("menuItems").updateOne(
      {
        _id: new ObjectId(id),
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
      return res.status(404).json({
        success: false,
        message: "Pending menu item not found",
      });
    }

    const updatedItem = await db.collection("menuItems").findOne({
      _id: new ObjectId(id),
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
    console.error("Menu review error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to review menu item",
    });
  }
});

module.exports = router;
