
const express = require("express");
const { ObjectId } = require("mongodb");

const router = express.Router();

const getVendorId = (user) =>
  String(user?.id || user?._id || "");

// =====================================================
// GET VENDOR MENU
// =====================================================

router.get("/my", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const vendorId = getVendorId(req.user);

    const menuItems = await db
      .collection("menuItems")
      .find({ vendorId })
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      success: true,
      menuItems,
    });
  } catch (error) {
    console.error("Vendor menu fetch failed:", error);

    return res.status(500).json({
      message: "Failed to load vendor menu",
    });
  }
});

// =====================================================
// CREATE MENU ITEM
// =====================================================

router.post("/", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const vendorId = getVendorId(req.user);

    const {
      itemName,
      category,
      price,
      location,
      description,
      ingredients,
      imageUrl,
    } = req.body;

    if (
      !itemName ||
      !category ||
      price === undefined ||
      !location ||
      !description ||
      !imageUrl
    ) {
      return res.status(400).json({
        message: "Please provide all required menu fields",
      });
    }

    const numericPrice = Number(price);

    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({
        message: "Please provide a valid price",
      });
    }

    const newItem = {
      vendorId,
      itemName: String(itemName).trim(),
      category: String(category).trim(),
      price: numericPrice,
      location: String(location).trim(),
      description: String(description).trim(),
      ingredients: Array.isArray(ingredients) ? ingredients : [],
      imageUrl: String(imageUrl).trim(),
      status: "pending",
      isAvailable: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("menuItems").insertOne(newItem);

    return res.status(201).json({
      success: true,
      message: "Menu item submitted for admin approval",
      menuItem: {
        ...newItem,
        _id: result.insertedId,
      },
    });
  } catch (error) {
    console.error("Vendor menu creation failed:", error);

    return res.status(500).json({
      message: "Failed to create menu item",
    });
  }
});

// =====================================================
// UPDATE MENU AVAILABILITY
// =====================================================

router.patch("/:id/availability", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const vendorId = getVendorId(req.user);
    const { id } = req.params;
    const { isAvailable } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid menu item ID",
      });
    }

    if (typeof isAvailable !== "boolean") {
      return res.status(400).json({
        message: "isAvailable must be true or false",
      });
    }

    const result = await db.collection("menuItems").updateOne(
      {
        _id: new ObjectId(id),
        vendorId,
        status: "approved",
      },
      {
        $set: {
          isAvailable,
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        message: "Approved menu item not found",
      });
    }

    return res.json({
      success: true,
      message: isAvailable
        ? "Menu item is now available"
        : "Menu item is now unavailable",
      isAvailable,
    });
  } catch (error) {
    console.error("Availability update failed:", error);

    return res.status(500).json({
      message: "Failed to update availability",
    });
  }
});

// =====================================================
// UPDATE MENU ITEM
// Updated items go back to pending approval
// =====================================================

router.patch("/:id", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const vendorId = getVendorId(req.user);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid menu item ID",
      });
    }

    const {
      itemName,
      category,
      price,
      location,
      description,
      ingredients,
      imageUrl,
    } = req.body;

    if (
      !itemName ||
      !category ||
      price === undefined ||
      !location ||
      !description ||
      !imageUrl
    ) {
      return res.status(400).json({
        message: "Please provide all required menu fields",
      });
    }

    const numericPrice = Number(price);

    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({
        message: "Please provide a valid price",
      });
    }

    const result = await db.collection("menuItems").updateOne(
      {
        _id: new ObjectId(id),
        vendorId,
      },
      {
        $set: {
          itemName: String(itemName).trim(),
          category: String(category).trim(),
          price: numericPrice,
          location: String(location).trim(),
          description: String(description).trim(),
          ingredients: Array.isArray(ingredients) ? ingredients : [],
          imageUrl: String(imageUrl).trim(),
          status: "pending",
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        message: "Menu item not found",
      });
    }

    return res.json({
      success: true,
      message: "Menu item updated and submitted for approval",
    });
  } catch (error) {
    console.error("Vendor menu update failed:", error);

    return res.status(500).json({
      message: "Failed to update menu item",
    });
  }
});

// =====================================================
// DELETE MENU ITEM
// =====================================================

router.delete("/:id", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const vendorId = getVendorId(req.user);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid menu item ID",
      });
    }

    const result = await db.collection("menuItems").deleteOne({
      _id: new ObjectId(id),
      vendorId,
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        message: "Menu item not found",
      });
    }

    return res.json({
      success: true,
      message: "Menu item deleted successfully",
    });
  } catch (error) {
    console.error("Vendor menu deletion failed:", error);

    return res.status(500).json({
      message: "Failed to delete menu item",
    });
  }
});

module.exports = router;
