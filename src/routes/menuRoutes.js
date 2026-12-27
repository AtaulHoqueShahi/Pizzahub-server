
import express from "express";
import { ObjectId } from "mongodb";

const router = express.Router();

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

    res.json({
      success: true,
      menuItems,
      total: menuItems.length,
    });
  } catch (error) {
    console.error("Menu query failed:", error.message);
    res.status(500).json({
      message: "Failed to load menu items",
    });
  }
});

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

    res.json({
      success: true,
      menuItem: item,
    });
  } catch (error) {
    console.error("Menu item query failed:", error);
    res.status(500).json({
      message: "Failed to load menu item",
    });
  }
});

export default router;
