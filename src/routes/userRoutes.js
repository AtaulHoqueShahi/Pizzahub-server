
const express = require("express");
const { ObjectId } = require("mongodb");

const router = express.Router();

function getUserObjectId(userId) {
  if (!ObjectId.isValid(userId)) {
    return null;
  }

  return new ObjectId(userId);
}

// GET: Current user's profile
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

// PATCH: Update current user's profile
router.patch("/me", async (req, res) => {
  try {
    const userId = getUserObjectId(req.user.id);

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const { name, image } = req.body;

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

          if (
            !["http:", "https:"].includes(imageURL.protocol)
          ) {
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

// GET: Admin only - View all users
router.get("/admin/all", async (req, res) => {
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

module.exports = router;
