const express = require("express");
const { ObjectId } = require("mongodb");

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const { search = "", category = "", location = "", sort = "" } =
      req.query;

    const filter = { status: "approved" };

    if (search) {
      filter.itemName = {
        $regex: String(search),
        $options: "i",
      };
    }

    if (category) {
      filter.category = String(category);
    }

    if (location) {
      filter.location = String(location);
    }

    const sortRule =
      sort === "asc"
        ? { price: 1 }
        : sort === "desc"
          ? { price: -1 }
          : {};

    const items = await db
      .collection("menuItems")
      .find(filter)
      .sort(sortRule)
      .toArray();

    res.json(items);
  } catch (error) {
    console.error("Menu query failed:", error.message);
    res.status(500).json({ message: "Failed to load menu items" });
  }
});

router.get("/:id", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid pizza ID" });
    }

    const db = req.app.locals.db;

    const item = await db.collection("menuItems").findOne({
      _id: new ObjectId(req.params.id),
      status: "approved",
    });

    if (!item) {
      return res.status(404).json({ message: "Pizza not found" });
    }

    res.json(item);
  } catch (error) {
    console.error("Menu item query failed:", error.message);
    res.status(500).json({ message: "Failed to load pizza" });
  }
});

module.exports = router;