const express = require("express");
const { ObjectId } = require("mongodb");

const router = express.Router();

const MENU_COLLECTION = "menuItems";

function validateMenuData(data) {
  const {
    itemName,
    category,
    price,
    location,
    description,
    ingredients,
    imageUrl,
  } = data;

  if (
    typeof itemName !== "string" ||
    itemName.trim().length < 3 ||
    itemName.trim().length > 80
  ) {
    return "Item name must contain 3-80 characters";
  }

  if (
    typeof category !== "string" ||
    category.trim().length < 2 ||
    category.trim().length > 50
  ) {
    return "Please provide a valid category";
  }

  if (
    typeof price !== "number" ||
    !Number.isFinite(price) ||
    price <= 0 ||
    price > 100000
  ) {
    return "Please provide a valid price";
  }

  if (
    typeof location !== "string" ||
    location.trim().length < 2 ||
    location.trim().length > 100
  ) {
    return "Please provide a valid location";
  }

  if (
    typeof description !== "string" ||
    description.trim().length < 10 ||
    description.trim().length > 1000
  ) {
    return "Description must contain 10-1000 characters";
  }

  if (
    !Array.isArray(ingredients) ||
    ingredients.length < 1 ||
    ingredients.length > 20 ||
    ingredients.some(
      (ingredient) =>
        typeof ingredient !== "string" ||
        ingredient.trim().length < 1 ||
        ingredient.trim().length > 50
    )
  ) {
    return "Provide between 1 and 20 valid ingredients";
  }

  // Image URL is optional.
  if (imageUrl !== undefined && imageUrl !== "") {
    if (
      typeof imageUrl !== "string" ||
      imageUrl.length > 2048
    ) {
      return "Invalid image URL";
    }

    try {
      const parsedUrl = new URL(imageUrl);

      const validHost =
        parsedUrl.hostname === "ibb.co" ||
        parsedUrl.hostname.endsWith(".ibb.co");

      if (
        parsedUrl.protocol !== "https:" ||
        !validHost
      ) {
        return "Please provide a valid ImgBB image URL";
      }
    } catch {
      return "Invalid image URL";
    }
  }

  return null;
}

function sanitizeMenuData(data) {
  return {
    itemName: data.itemName.trim(),
    category: data.category.trim(),
    price: data.price,
    location: data.location.trim(),
    description: data.description.trim(),
    ingredients: data.ingredients.map((item) => item.trim()),
    imageUrl: data.imageUrl?.trim() || "",
  };
}

// ==========================================
// GET: VENDOR'S OWN MENU ITEMS
// ==========================================

router.get("/my", async (req, res) => {
  try {
    const db = req.app.locals.db;

    const menuItems = await db
      .collection(MENU_COLLECTION)
      .find({
        vendorId: req.user.id,
      })
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      success: true,
      total: menuItems.length,
      menuItems,
    });
  } catch (error) {
    console.error("Vendor menu query error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to load your menu items",
    });
  }
});

// ==========================================
// POST: ADD A NEW MENU ITEM
// ==========================================

router.post("/", async (req, res) => {
  try {
    const db = req.app.locals.db;

    const validationError = validateMenuData(req.body || {});

    if (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError,
      });
    }

    const menuItem = {
      ...sanitizeMenuData(req.body),

      // Ownership comes from authenticated user.
      vendorId: req.user.id,

      // New menu items require admin approval.
      status: "pending",

      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db
      .collection(MENU_COLLECTION)
      .insertOne(menuItem);

    return res.status(201).json({
      success: true,
      message: "Menu item submitted for admin approval",
      menuItem: {
        ...menuItem,
        _id: result.insertedId,
      },
    });
  } catch (error) {
    console.error("Vendor menu creation error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to create menu item",
    });
  }
});

// ==========================================
// PATCH: UPDATE A VENDOR'S OWN MENU ITEM
// ==========================================

router.patch("/:id", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const { id } = req.params;

    if (!/^[a-fA-F0-9]{24}$/.test(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid menu item ID",
      });
    }

    const validationError = validateMenuData(req.body || {});

    if (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError,
      });
    }

    const result = await db.collection(MENU_COLLECTION).updateOne(
      {
        _id: new ObjectId(id),
        vendorId: req.user.id,
      },
      {
        $set: {
          ...sanitizeMenuData(req.body),

          // Any edit requires a fresh admin review.
          status: "pending",
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Menu item not found or not owned by you",
      });
    }

    const updatedItem = await db
      .collection(MENU_COLLECTION)
      .findOne({
        _id: new ObjectId(id),
        vendorId: req.user.id,
      });

    return res.json({
      success: true,
      message: "Menu item updated and submitted for review",
      menuItem: updatedItem,
    });
  } catch (error) {
    console.error("Vendor menu update error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to update menu item",
    });
  }
});

// ==========================================
// DELETE: DELETE A VENDOR'S OWN MENU ITEM
// ==========================================

router.delete("/:id", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const { id } = req.params;

    if (!/^[a-fA-F0-9]{24}$/.test(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid menu item ID",
      });
    }

    const result = await db.collection(MENU_COLLECTION).deleteOne({
      _id: new ObjectId(id),
      vendorId: req.user.id,
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Menu item not found or not owned by you",
      });
    }

    return res.json({
      success: true,
      message: "Menu item deleted successfully",
    });
  } catch (error) {
    console.error("Vendor menu deletion error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to delete menu item",
    });
  }
});

module.exports = router;