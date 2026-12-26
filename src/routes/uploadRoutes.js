const express = require("express");
const multer = require("multer");

const router = express.Router();

const IMGBB_API_URL = "https://api.imgbb.com/1/upload";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },
  fileFilter: (req, file, callback) => {
    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
    ];

    if (!allowedTypes.includes(file.mimetype)) {
      return callback(
        new Error("Only JPG, PNG and WEBP images are allowed")
      );
    }

    callback(null, true);
  },
});

// Validate actual image file signatures.
function isValidImage(buffer, mimetype) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return false;
  }

  // JPEG
  if (
    mimetype === "image/jpeg" &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return true;
  }

  // PNG
  if (
    mimetype === "image/png" &&
    buffer.subarray(0, 8).equals(
      Buffer.from([
        0x89, 0x50, 0x4e, 0x47,
        0x0d, 0x0a, 0x1a, 0x0a,
      ])
    )
  ) {
    return true;
  }

  // WEBP
  if (
    mimetype === "image/webp" &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return true;
  }

  return false;
}

// Handle Multer errors.
function uploadSingleImage(req, res, next) {
  upload.single("image")(req, res, (error) => {
    if (!error) {
      return next();
    }

    if (error instanceof multer.MulterError) {
      const message =
        error.code === "LIMIT_FILE_SIZE"
          ? "Image size must not exceed 5MB"
          : "Image upload validation failed";

      return res.status(400).json({
        success: false,
        message,
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message || "Invalid image file",
    });
  });
}

// POST /api/vendor/upload-image
router.post("/", uploadSingleImage, async (req, res) => {
  try {
    const apiKey = process.env.IMGBB_API_KEY;

    if (!apiKey) {
      return res.status(503).json({
        success: false,
        message: "ImgBB API is not configured",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select an image to upload",
      });
    }

    if (!isValidImage(req.file.buffer, req.file.mimetype)) {
      return res.status(400).json({
        success: false,
        message: "Invalid image file",
      });
    }

    // Create multipart form data for ImgBB.
    const formData = new FormData();

    formData.append("key", apiKey);

    const imageBlob = new Blob(
      [req.file.buffer],
      {
        type: req.file.mimetype,
      }
    );

    formData.append(
      "image",
      imageBlob,
      req.file.originalname
    );

    // Upload image to ImgBB.
    const response = await fetch(IMGBB_API_URL, {
      method: "POST",
      body: formData,
      signal: AbortSignal.timeout(25000),
    });

    const result = await response.json().catch(() => null);

    if (!response.ok || !result?.success || !result?.data?.url) {
      console.error(
        "ImgBB upload failed:",
        result?.error?.message || response.statusText
      );

      return res.status(502).json({
        success: false,
        message: "Image hosting service could not upload the image",
      });
    }

    // Return public image URL to the frontend.
    return res.status(200).json({
      success: true,
      message: "Image uploaded successfully",
      imageUrl: result.data.url,
      displayUrl: result.data.display_url,
    });
  } catch (error) {
    console.error("Image upload error:", error.message);

    return res.status(500).json({
      success: false,
      message:
        error.name === "TimeoutError"
          ? "Image upload timed out. Please try again."
          : "Failed to upload image",
    });
  }
});

module.exports = router;