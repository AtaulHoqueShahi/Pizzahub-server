require("dotenv").config();

const connectDB = require("./src/config/db.js");

async function diagnoseVendorOrders() {
  let client;

  try {
    const connection = await connectDB();

    client = connection.client;

    const db = connection.db;

    console.log("\n========== TARGET MENU ITEM ==========\n");

    const targetMenu = await db.collection("menuItems").findOne(
      {
        itemName: "PizzaHub Test Supreme",
      },
      {
        projection: {
          itemName: 1,
          vendorId: 1,
          status: 1,
        },
      }
    );

    if (targetMenu) {
      console.log({
        itemName: targetMenu.itemName,
        menuItemId: String(targetMenu._id),
        vendorId:
          targetMenu.vendorId == null
            ? null
            : String(targetMenu.vendorId),
        vendorIdType: typeof targetMenu.vendorId,
        status: targetMenu.status,
      });
    } else {
      console.log("Target menu item not found");
    }

    console.log("\n========== RECENT ORDERS ==========\n");

    const orders = await db.collection("orders")
      .find(
        {},
        {
          projection: {
            orderNumber: 1,
            items: 1,
            createdAt: 1,
          },
        }
      )
      .sort({ createdAt: -1 })
      .limit(15)
      .toArray();

    for (const order of orders) {
      const items = (order.items || []).map((item) => ({
        itemName: item.itemName,

        menuItemId:
          item.menuItemId == null
            ? null
            : String(item.menuItemId),

        vendorId:
          item.vendorId == null
            ? null
            : String(item.vendorId),

        vendorIdType: typeof item.vendorId,

        vendorStatus: item.vendorStatus || null,

        matchesTargetVendor:
          targetMenu?.vendorId != null &&
          String(item.vendorId) === String(targetMenu.vendorId),
      }));

      console.log(
        JSON.stringify(
          {
            orderNumber: order.orderNumber,
            items,
          },
          null,
          2
        )
      );
    }

    console.log("\n========== DIAGNOSIS COMPLETED ==========\n");

  } catch (error) {
    console.error("Diagnostic error:", error.message);
  } finally {
    if (client) {
      await client.close();
    }
  }
}

diagnoseVendorOrders();