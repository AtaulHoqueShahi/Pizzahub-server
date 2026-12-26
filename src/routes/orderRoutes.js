
const express = require("express");
const { ObjectId } = require("mongodb");

const router = express.Router();

const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "ready_for_pickup",
  "out_for_delivery",
  "delivered",
  "cancelled",
];

const VENDOR_ITEM_STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "ready_for_pickup",
  "out_for_delivery",
  "delivered",
  "cancelled",
];

const STATUS_PRIORITY = {
  pending: 0,
  confirmed: 1,
  preparing: 2,
  ready_for_pickup: 3,
  out_for_delivery: 4,
  delivered: 5,
};

// =====================================================
// ADMIN AUTHORIZATION
// =====================================================

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({
      success: false,
      message: "Admin access required",
    });
  }

  next();
}

// =====================================================
// VENDOR AUTHORIZATION
// =====================================================

function requireVendor(req, res, next) {
  if (!req.user || req.user.role !== "vendor") {
    return res.status(403).json({
      success: false,
      message: "Vendor access required",
    });
  }

  next();
}

// =====================================================
// CALCULATE OVERALL CUSTOMER ORDER STATUS
// =====================================================

function calculateOrderStatus(items, currentStatus = "pending") {
  const vendorItems = items.filter(
    (item) => item.vendorId
  );

  // Preserve existing status if there are no vendor items.
  if (vendorItems.length === 0) {
    return currentStatus;
  }

  const statuses = vendorItems.map((item) =>
    VENDOR_ITEM_STATUSES.includes(item.vendorStatus)
      ? item.vendorStatus
      : "pending"
  );

  const activeStatuses = statuses.filter(
    (status) => status !== "cancelled"
  );

  // Cancel the overall order only when all vendor items
  // have been cancelled.
  if (activeStatuses.length === 0) {
    return "cancelled";
  }

  // The least advanced active item determines
  // the overall customer order status.
  return activeStatuses.reduce((slowest, current) => {
    return STATUS_PRIORITY[current] < STATUS_PRIORITY[slowest]
      ? current
      : slowest;
  }, activeStatuses[0]);
}

// =====================================================
// FORMAT ORDER FOR A SPECIFIC VENDOR
// =====================================================

function formatVendorOrder(order, vendorId) {
  const vendorItems = order.items.filter(
    (item) => item.vendorId === vendorId
  );

  const vendorSubtotal = Number(
    vendorItems
      .reduce((total, item) => total + item.lineTotal, 0)
      .toFixed(2)
  );

  return {
    _id: order._id,
    orderNumber: order.orderNumber,
    status: order.status,
    items: vendorItems,
    vendorSubtotal,
    deliveryAddress: order.deliveryAddress,
    contactPhone: order.contactPhone,
    notes: order.notes,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

// =====================================================
// CUSTOMER: CREATE ORDER
// POST /api/orders
// =====================================================

router.post("/", async (req, res) => {
  try {
    const db = req.app.locals.db;

    const {
      items,
      deliveryAddress,
      contactPhone,
      notes = "",
    } = req.body || {};

    if (
      !Array.isArray(items) ||
      items.length === 0 ||
      items.length > 20
    ) {
      return res.status(400).json({
        success: false,
        message: "Add between 1 and 20 menu items",
      });
    }

    if (
      typeof deliveryAddress !== "string" ||
      deliveryAddress.trim().length < 5 ||
      deliveryAddress.trim().length > 300
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid delivery address",
      });
    }

    if (
      typeof contactPhone !== "string" ||
      !/^[+\d][\d\s()-]{6,19}$/.test(contactPhone.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid contact phone number",
      });
    }

    if (
      typeof notes !== "string" ||
      notes.length > 500
    ) {
      return res.status(400).json({
        success: false,
        message: "Notes must not exceed 500 characters",
      });
    }

    // Validate and combine duplicate menu items.
    const quantityMap = new Map();

    for (const item of items) {
      if (
        typeof item.menuItemId !== "string" ||
        !/^[a-fA-F0-9]{24}$/.test(item.menuItemId) ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > 20
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid menu item or quantity",
        });
      }

      const id = item.menuItemId;

      quantityMap.set(
        id,
        (quantityMap.get(id) || 0) + item.quantity
      );

      if (quantityMap.get(id) > 20) {
        return res.status(400).json({
          success: false,
          message: "Maximum quantity per pizza is 20",
        });
      }
    }

    const menuItemIds = [...quantityMap.keys()].map(
      (id) => new ObjectId(id)
    );

    // Get approved menu items from MongoDB.
    const menuItems = await db
      .collection("menuItems")
      .find({
        _id: { $in: menuItemIds },
        status: "approved",
      })
      .toArray();

    if (menuItems.length !== menuItemIds.length) {
      return res.status(400).json({
        success: false,
        message: "One or more menu items are unavailable",
      });
    }

    const menuMap = new Map(
      menuItems.map((item) => [
        item._id.toString(),
        item,
      ])
    );

    const orderItems = [];

    for (const [id, quantity] of quantityMap.entries()) {
      const menuItem = menuMap.get(id);
      const unitPrice = Number(menuItem.price);

      if (
        !Number.isFinite(unitPrice) ||
        unitPrice <= 0
      ) {
        return res.status(400).json({
          success: false,
          message: "A menu item has an invalid price",
        });
      }

      orderItems.push({
        menuItemId: menuItem._id,

        itemName: menuItem.itemName,
        category: menuItem.category,
        location: menuItem.location,

        // Vendor ownership comes from MongoDB,
        // never from the client request.
        vendorId: menuItem.vendorId || null,

        // Each vendor manages their own item status.
        vendorStatus: menuItem.vendorId
          ? "pending"
          : null,

        unitPrice,
        quantity,

        lineTotal: Number(
          (unitPrice * quantity).toFixed(2)
        ),
      });
    }

    const subtotal = Number(
      orderItems
        .reduce(
          (total, item) => total + item.lineTotal,
          0
        )
        .toFixed(2)
    );

    const now = new Date();
    const orderId = new ObjectId();

    const order = {
      _id: orderId,

      orderNumber: `PH-${orderId
        .toString()
        .slice(-8)
        .toUpperCase()}`,

      customerId: req.user.id,

      items: orderItems,

      subtotal,
      total: subtotal,

      deliveryAddress: deliveryAddress.trim(),
      contactPhone: contactPhone.trim(),
      notes: notes.trim(),

      paymentMethod: "cash_on_delivery",
      paymentStatus: "unpaid",

      status: "pending",

      createdAt: now,
      updatedAt: now,
    };

    await db.collection("orders").insertOne(order);

    return res.status(201).json({
      success: true,
      message: "Order placed successfully",
      order,
    });
  } catch (error) {
    console.error("Create order error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to place order",
    });
  }
});

// =====================================================
// CUSTOMER: GET OWN ORDERS
// GET /api/orders/my
// =====================================================

router.get("/my", async (req, res) => {
  try {
    const db = req.app.locals.db;

    const page = Math.max(
      1,
      Number(req.query.page) || 1
    );

    const limit = Math.min(
      50,
      Math.max(1, Number(req.query.limit) || 10)
    );

    const filter = {
      customerId: req.user.id,
    };

    if (req.query.status) {
      if (
        !ORDER_STATUSES.includes(
          String(req.query.status)
        )
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid order status",
        });
      }

      filter.status = String(req.query.status);
    }

    const ordersCollection = db.collection("orders");

    const [orders, totalOrders] = await Promise.all([
      ordersCollection
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .toArray(),

      ordersCollection.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      orders,
      pagination: {
        page,
        limit,
        totalOrders,
        totalPages: Math.ceil(totalOrders / limit),
      },
    });
  } catch (error) {
    console.error("Customer orders error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to load orders",
    });
  }
});

// =====================================================
// VENDOR: GET OWN ORDERS
// GET /api/orders/vendor/my
// =====================================================

router.get(
  "/vendor/my",
  requireVendor,
  async (req, res) => {
    try {
      const db = req.app.locals.db;

      const page = Math.max(
        1,
        Number(req.query.page) || 1
      );

      const limit = Math.min(
        50,
        Math.max(1, Number(req.query.limit) || 10)
      );

      const itemFilter = {
        vendorId: req.user.id,
      };

      if (req.query.status) {
        if (
          !VENDOR_ITEM_STATUSES.includes(
            String(req.query.status)
          )
        ) {
          return res.status(400).json({
            success: false,
            message: "Invalid vendor order status",
          });
        }

        itemFilter.vendorStatus = String(req.query.status);
      }

      const filter = {
        items: {
          $elemMatch: itemFilter,
        },
      };

      const ordersCollection = db.collection("orders");

      const [orders, totalOrders] = await Promise.all([
        ordersCollection
          .find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .toArray(),

        ordersCollection.countDocuments(filter),
      ]);

      // Return only this vendor's items.
      const vendorOrders = orders.map((order) =>
        formatVendorOrder(order, req.user.id)
      );

      return res.json({
        success: true,
        orders: vendorOrders,
        pagination: {
          page,
          limit,
          totalOrders,
          totalPages: Math.ceil(totalOrders / limit),
        },
      });
    } catch (error) {
      console.error("Vendor orders error:", error.message);

      return res.status(500).json({
        success: false,
        message: "Failed to load vendor orders",
      });
    }
  }
);

// =====================================================
// VENDOR: UPDATE OWN MENU ITEM ORDER STATUS
// PATCH /api/orders/vendor/:orderId/items/:menuItemId/status
// =====================================================

router.patch(
  "/vendor/:orderId/items/:menuItemId/status",
  requireVendor,
  async (req, res) => {
    try {
      const db = req.app.locals.db;

      const { orderId, menuItemId } = req.params;
      const { status } = req.body || {};

      if (
        !/^[a-fA-F0-9]{24}$/.test(orderId) ||
        !/^[a-fA-F0-9]{24}$/.test(menuItemId)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid order or menu item ID",
        });
      }

      if (!VENDOR_ITEM_STATUSES.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid vendor order status",
        });
      }

      const ordersCollection = db.collection("orders");

      const orderObjectId = new ObjectId(orderId);
      const menuItemObjectId = new ObjectId(menuItemId);

      // Update only the matching vendor-owned menu item.
      const result = await ordersCollection.updateOne(
        {
          _id: orderObjectId,

          items: {
            $elemMatch: {
              menuItemId: menuItemObjectId,
              vendorId: req.user.id,
            },
          },
        },
        {
          $set: {
            "items.$.vendorStatus": status,
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Order or your menu item was not found",
        });
      }

      // Load the complete order after updating the item.
      const updatedOrder = await ordersCollection.findOne({
        _id: orderObjectId,
      });

      if (!updatedOrder) {
        return res.status(404).json({
          success: false,
          message: "Updated order could not be found",
        });
      }

      // Calculate the overall customer order status
      // using all vendor-managed items in this order.
      const customerOrderStatus = calculateOrderStatus(
        updatedOrder.items,
        updatedOrder.status
      );

      // Synchronize the global order status.
      if (customerOrderStatus !== updatedOrder.status) {
        await ordersCollection.updateOne(
          { _id: orderObjectId },
          {
            $set: {
              status: customerOrderStatus,
              updatedAt: new Date(),
            },
          }
        );
      }

      // Load the final updated order.
      const finalOrder = await ordersCollection.findOne({
        _id: orderObjectId,
      });

      if (!finalOrder) {
        return res.status(404).json({
          success: false,
          message: "Updated order could not be found",
        });
      }

      return res.json({
        success: true,
        message: "Your item order status updated successfully",
        order: formatVendorOrder(
          finalOrder,
          req.user.id
        ),
      });
    } catch (error) {
      console.error("Vendor order update error:", error.message);

      return res.status(500).json({
        success: false,
        message: "Failed to update vendor order status",
      });
    }
  }
);

// =====================================================
// ADMIN: GET ALL ORDERS
// GET /api/orders/admin/all
// =====================================================

router.get(
  "/admin/all",
  requireAdmin,
  async (req, res) => {
    try {
      const db = req.app.locals.db;

      const page = Math.max(
        1,
        Number(req.query.page) || 1
      );

      const limit = Math.min(
        50,
        Math.max(1, Number(req.query.limit) || 20)
      );

      const ordersCollection = db.collection("orders");

      const [orders, totalOrders] = await Promise.all([
        ordersCollection
          .find({})
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .toArray(),

        ordersCollection.countDocuments({}),
      ]);

      return res.json({
        success: true,
        orders,
        pagination: {
          page,
          limit,
          totalOrders,
          totalPages: Math.ceil(totalOrders / limit),
        },
      });
    } catch (error) {
      console.error("Admin orders error:", error.message);

      return res.status(500).json({
        success: false,
        message: "Failed to load all orders",
      });
    }
  }
);

// =====================================================
// ADMIN: UPDATE GLOBAL ORDER STATUS
// PATCH /api/orders/admin/:id/status
// =====================================================

router.patch(
  "/admin/:id/status",
  requireAdmin,
  async (req, res) => {
    try {
      const db = req.app.locals.db;

      const { id } = req.params;
      const { status } = req.body || {};

      if (!/^[a-fA-F0-9]{24}$/.test(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid order ID",
        });
      }

      if (!ORDER_STATUSES.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid order status",
        });
      }

      const result = await db.collection("orders").updateOne(
        { _id: new ObjectId(id) },
        {
          $set: {
            status,
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Order not found",
        });
      }

      const updatedOrder = await db.collection("orders").findOne({
        _id: new ObjectId(id),
      });

      return res.json({
        success: true,
        message: "Order status updated",
        order: updatedOrder,
      });
    } catch (error) {
      console.error("Update order status error:", error.message);

      return res.status(500).json({
        success: false,
        message: "Failed to update order status",
      });
    }
  }
);

// =====================================================
// CUSTOMER / ADMIN: GET SINGLE ORDER
// GET /api/orders/:id
// Keep this route AFTER specific routes.
// =====================================================

router.get("/:id", async (req, res) => {
  try {
    const db = req.app.locals.db;
    const { id } = req.params;

    if (!/^[a-fA-F0-9]{24}$/.test(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID",
      });
    }

    const order = await db.collection("orders").findOne({
      _id: new ObjectId(id),
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (
      req.user.role !== "admin" &&
      order.customerId !== req.user.id
    ) {
      return res.status(403).json({
        success: false,
        message: "You cannot access this order",
      });
    }

    return res.json({
      success: true,
      order,
    });
  } catch (error) {
    console.error("Single order error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to load order",
    });
  }
});

module.exports = router;
