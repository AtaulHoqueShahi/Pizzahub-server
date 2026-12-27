
const express = require("express");
const { ObjectId } = require("mongodb");

const router = express.Router();

// =====================================================
// ORDER STATUS CONFIGURATION
// =====================================================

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

// Vendor status transition rules.
// A pending order can only be accepted or rejected once.
const VENDOR_STATUS_TRANSITIONS = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["preparing"],
  preparing: ["ready_for_pickup"],
  ready_for_pickup: ["out_for_delivery"],
  out_for_delivery: ["delivered"],
  delivered: [],
  cancelled: [],
};

// Overall completed/cancelled orders cannot be changed by vendors.
function isTerminalOrderStatus(status) {
  const normalizedStatus = String(status || "").toLowerCase();

  return (
    normalizedStatus === "cancelled" ||
    normalizedStatus === "delivered"
  );
}

// =====================================================
// DATE HELPERS
// =====================================================

function isValidDateString(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function getTodayInBangladesh() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = {};

  for (const part of parts) {
    if (part.type !== "literal") {
      values[part.type] = part.value;
    }
  }

  return `${values.year}-${values.month}-${values.day}`;
}

// =====================================================
// CUSTOMER AUTHORIZATION
// =====================================================

function requireCustomer(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: "Authentication required",
    });
  }

  if (req.user.role !== "customer") {
    return res.status(403).json({
      success: false,
      message: "Customer access required",
    });
  }

  next();
}

// =====================================================
// ADMIN AUTHORIZATION
// =====================================================

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: "Authentication required",
    });
  }

  if (req.user.role !== "admin") {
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
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: "Authentication required",
    });
  }

  if (req.user.role !== "vendor") {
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

function calculateOrderStatus(
  items,
  currentStatus = "pending"
) {
  const vendorItems = items.filter(
    (item) => item.vendorId
  );

  // Preserve status if no vendor-managed items exist.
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

  // All vendor items cancelled.
  if (activeStatuses.length === 0) {
    return "cancelled";
  }

  // The slowest active item determines overall status.
  return activeStatuses.reduce((slowest, current) => {
    return STATUS_PRIORITY[current] <
      STATUS_PRIORITY[slowest]
      ? current
      : slowest;
  }, activeStatuses[0]);
}

// =====================================================
// FORMAT ORDER FOR A SPECIFIC VENDOR
// =====================================================

function formatVendorOrder(order, vendorId) {
  const vendorItems = order.items.filter(
    (item) =>
      String(item.vendorId) === String(vendorId)
  );

  const vendorSubtotal = Number(
    vendorItems
      .reduce(
        (total, item) => total + item.lineTotal,
        0
      )
      .toFixed(2)
  );

  return {
    _id: order._id,
    orderNumber: order.orderNumber,
    status: order.status,
    items: vendorItems,
    vendorSubtotal,

    deliveryDate: order.deliveryDate,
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

router.post("/", requireCustomer, async (req, res) => {
  try {
    const db = req.app.locals.db;

    const {
      items,
      deliveryDate,
      deliveryAddress,
      contactPhone,
      notes = "",
    } = req.body || {};

    // Validate items.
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

    // Validate delivery date.
    if (!isValidDateString(deliveryDate)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid delivery date",
      });
    }

    if (deliveryDate < getTodayInBangladesh()) {
      return res.status(400).json({
        success: false,
        message: "Delivery date cannot be in the past",
      });
    }

    // Validate delivery address.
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

    // Validate phone.
    if (
      typeof contactPhone !== "string" ||
      !/^[+\d][\d\s()-]{6,19}$/.test(
        contactPhone.trim()
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid contact phone number",
      });
    }

    // Validate notes.
    if (
      typeof notes !== "string" ||
      notes.trim().length > 500
    ) {
      return res.status(400).json({
        success: false,
        message: "Notes must not exceed 500 characters",
      });
    }

    // Combine duplicate menu items and validate quantities.
    const quantityMap = new Map();

    for (const item of items) {
      if (
        !item ||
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

    // Fetch approved menu items from MongoDB.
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

    // Prevent duplicate active orders for the same
    // customer, menu item and delivery date.
    const existingDuplicateOrder = await db
      .collection("orders")
      .findOne({
        customerId: req.user.id,
        deliveryDate,
        status: {
          $nin: ["cancelled", "delivered"],
        },
        items: {
          $elemMatch: {
            menuItemId: { $in: menuItemIds },
          },
        },
      });

    if (existingDuplicateOrder) {
      return res.status(409).json({
        success: false,
        message:
          `You already have an active order for one or more ` +
          `of these pizzas on ${deliveryDate}.`,
        existingOrderNumber:
          existingDuplicateOrder.orderNumber,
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

        // Ownership always comes from MongoDB.
        vendorId: menuItem.vendorId || null,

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

      deliveryDate,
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

router.get("/my", requireCustomer, async (req, res) => {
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
// CUSTOMER: CANCEL OWN PENDING ORDER
// PATCH /api/orders/:id/cancel
// =====================================================

router.patch(
  "/:id/cancel",
  requireCustomer,
  async (req, res) => {
    try {
      const db = req.app.locals.db;
      const { id } = req.params;

      if (!/^[a-fA-F0-9]{24}$/.test(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid order ID",
        });
      }

      const ordersCollection = db.collection("orders");
      const orderObjectId = new ObjectId(id);

      const order = await ordersCollection.findOne({
        _id: orderObjectId,
      });

      if (!order) {
        return res.status(404).json({
          success: false,
          message: "Order not found",
        });
      }

      if (order.customerId !== req.user.id) {
        return res.status(403).json({
          success: false,
          message: "You cannot cancel this order",
        });
      }

      if (order.status !== "pending") {
        return res.status(409).json({
          success: false,
          message: "Only pending orders can be cancelled",
        });
      }

      // Update only if the order is still pending
      // and belongs to the logged-in customer.
      const result = await ordersCollection.updateOne(
        {
          _id: orderObjectId,
          customerId: req.user.id,
          status: "pending",
        },
        {
          $set: {
            status: "cancelled",
            updatedAt: new Date(),
            "items.$[vendorItem].vendorStatus": "cancelled",
          },
        },
        {
          arrayFilters: [
            {
              "vendorItem.vendorId": {
                $exists: true,
                $ne: null,
              },
            },
          ],
        }
      );

      if (result.matchedCount === 0) {
        return res.status(409).json({
          success: false,
          message: "This order can no longer be cancelled",
        });
      }

      const updatedOrder = await ordersCollection.findOne({
        _id: orderObjectId,
      });

      return res.json({
        success: true,
        message: "Order cancelled successfully",
        order: updatedOrder,
      });
    } catch (error) {
      console.error("Cancel order error:", error.message);

      return res.status(500).json({
        success: false,
        message: "Failed to cancel order",
      });
    }
  }
);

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
//
// PENDING: ACCEPT OR REJECT ONCE.
// CONFIRMED -> PREPARING
// PREPARING -> READY FOR PICKUP
// READY FOR PICKUP -> OUT FOR DELIVERY
// OUT FOR DELIVERY -> DELIVERED
// DELIVERED / CANCELLED: TERMINAL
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

      // Find only this vendor's menu item in the order.
      const existingOrder = await ordersCollection.findOne({
        _id: orderObjectId,
        items: {
          $elemMatch: {
            menuItemId: menuItemObjectId,
            vendorId: req.user.id,
          },
        },
      });

      if (!existingOrder) {
        return res.status(404).json({
          success: false,
          message: "Order or your menu item was not found",
        });
      }

      // IMPORTANT:
      // Stop Vendor updates when the overall order is terminal.
      // This is checked independently from individual item status.
      const overallStatus = String(
        existingOrder.status || ""
      ).toLowerCase();

      if (isTerminalOrderStatus(overallStatus)) {
        return res.status(409).json({
          success: false,
          message:
            `This order is already ${overallStatus} and cannot be changed.`,
          currentStatus: overallStatus,
          allowedNextStatuses: [],
        });
      }

      const vendorItem = existingOrder.items.find(
        (item) =>
          String(item.menuItemId) === String(menuItemObjectId) &&
          String(item.vendorId) === String(req.user.id)
      );

      if (!vendorItem) {
        return res.status(404).json({
          success: false,
          message: "Your menu item was not found in this order",
        });
      }

      const currentStatus = VENDOR_ITEM_STATUSES.includes(
        vendorItem.vendorStatus
      )
        ? vendorItem.vendorStatus
        : "pending";

      const allowedNextStatuses =
        VENDOR_STATUS_TRANSITIONS[currentStatus] || [];

      // Reject invalid or repeated transitions.
      if (!allowedNextStatuses.includes(status)) {
        let message;

        if (currentStatus === "pending") {
          message =
            "Pending orders can only be accepted (Confirmed) or rejected (Cancelled). This decision can only be made once.";
        } else if (
          currentStatus === "delivered" ||
          currentStatus === "cancelled"
        ) {
          message =
            `This order item is already ${currentStatus} and cannot be changed.`;
        } else {
          message =
            `Invalid status transition. From ${currentStatus}, ` +
            `the next allowed status is: ` +
            `${allowedNextStatuses.join(", ") || "none"}.`;
        }

        return res.status(409).json({
          success: false,
          message,
          currentStatus,
          allowedNextStatuses,
        });
      }

      // Compare-and-update prevents repeated decisions
      // and simultaneous stale status updates.
      const statusCondition = vendorItem.vendorStatus
        ? vendorItem.vendorStatus
        : { $in: [null, "pending"] };

      const result = await ordersCollection.updateOne(
        {
          _id: orderObjectId,
          // Also check the global status in the database update,
          // to avoid changing an order cancelled after the initial read.
          status: {
            $nin: ["cancelled", "delivered"],
          },
          items: {
            $elemMatch: {
              menuItemId: menuItemObjectId,
              vendorId: req.user.id,
              vendorStatus: statusCondition,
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
        return res.status(409).json({
          success: false,
          message:
            "Order status was changed by another action or the order is already completed. Refresh and try again.",
        });
      }

      // Load updated order.
      const updatedOrder = await ordersCollection.findOne({
        _id: orderObjectId,
      });

      if (!updatedOrder) {
        return res.status(404).json({
          success: false,
          message: "Updated order could not be found",
        });
      }

      // Recheck overall status after update.
      if (isTerminalOrderStatus(updatedOrder.status)) {
        return res.status(409).json({
          success: false,
          message:
            `This order is already ${updatedOrder.status} and cannot be changed.`,
          currentStatus: updatedOrder.status,
          allowedNextStatuses: [],
        });
      }

      // Calculate customer-facing overall order status.
      const customerOrderStatus = calculateOrderStatus(
        updatedOrder.items,
        updatedOrder.status
      );

      // Synchronize customer order status.
      if (customerOrderStatus !== updatedOrder.status) {
        await ordersCollection.updateOne(
          {
            _id: orderObjectId,
            status: {
              $nin: ["cancelled", "delivered"],
            },
          },
          {
            $set: {
              status: customerOrderStatus,
              updatedAt: new Date(),
            },
          }
        );
      }

      // Load final order.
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
      console.error(
        "Vendor order update error:",
        error.message
      );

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
//
// Admin status changes synchronize all
// vendor-managed items in the order.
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

      const orderObjectId = new ObjectId(id);
      const now = new Date();

      const ordersCollection = db.collection("orders");

      // Update global status and vendor item statuses together.
      const result = await ordersCollection.updateOne(
        {
          _id: orderObjectId,
        },
        {
          $set: {
            status,
            updatedAt: now,
            "items.$[vendorItem].vendorStatus": status,
          },
        },
        {
          arrayFilters: [
            {
              "vendorItem.vendorId": {
                $exists: true,
                $ne: null,
              },
            },
          ],
        }
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Order not found",
        });
      }

      const updatedOrder = await ordersCollection.findOne({
        _id: orderObjectId,
      });

      return res.json({
        success: true,
        message:
          "Order and vendor item statuses updated successfully",
        order: updatedOrder,
      });
    } catch (error) {
      console.error(
        "Update order status error:",
        error.message
      );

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

    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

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

    // Only the order owner or Admin can view it.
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
