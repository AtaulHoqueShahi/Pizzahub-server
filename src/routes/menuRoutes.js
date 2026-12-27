
const express = require("express");
const { ObjectId } = require("mongodb");

const router = express.Router();

// =====================================================
// PUBLIC MENU LIST
// Search, Category, Location and Price Sorting
// =====================================================

router.get("/", async (req, res) => {
  try {
    const db = req.app.locals.db;

    const {
      search = "",
      category = "",
      location = "",
      sort = "",
    } = req.query;

    const query = {
      status: "approved",
      isAvailable: { $ne: false },
    };

    if (category && category !== "All") {
      query.category = category;
    }

    if (location) {
      query.location = {
        $regex: String(location),
        $options: "i",
      };
    }

    if (search) {
      query.$or = [
        { itemName: { $regex: String(search), $options: "i" } },
        { description: { $regex: String(search), $options: "i" } },
        { category: { $regex: String(search), $options: "i" } },
      ];
    }

    const sortOption =
      sort === "asc"
        ? { price: 1 }
        : sort === "desc"
          ? { price: -1 }
          : { createdAt: -1 };

    const menuItems = await db
      .collection("menuItems")
      .find(query)
      .sort(sortOption)
      .toArray();

    return res.json({
      success: true,
      menuItems,
      total: menuItems.length,
    });
  } catch (error) {
    console.error("Menu query failed:", error.message);

    return res.status(500).json({
      message: "Failed to load menu items",
    });
  }
});

// =====================================================
// PUBLIC MENU ITEM DETAILS
// =====================================================

router.get("/:id", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        message: "Invalid pizza ID",
      });
    }

    const db = req.app.locals.db;

    const item = await db.collection("menuItems").findOne({
      _id: new ObjectId(req.params.id),
      status: "approved",
      isAvailable: { $ne: false },
    });

    if (!item) {
      return res.status(404).json({
        message: "Menu item not found or currently unavailable",
      });
    }

    return res.json({
      success: true,
      menuItem: item,
    });
  } catch (error) {
    console.error("Menu item query failed:", error);

    return res.status(500).json({
      message: "Failed to load menu item",
    });
  }
});

module.exports = router;
