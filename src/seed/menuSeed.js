require("dotenv").config();
const { MongoClient } = require("mongodb");

async function seedMenu() {
  const client = new MongoClient(process.env.MONGODB_URI);

  try {
    await client.connect();

    const db = client.db("pizzahub");
    const menu = db.collection("menuItems");

    const items = [
      {
        itemName: "Margherita Pizza",
        category: "Classic Pizzas",
        price: 12,
        location: "Dhaka",
        status: "approved",
        createdAt: new Date(),
      },
      {
        itemName: "Pepperoni Pizza",
        category: "Meat Lovers",
        price: 16,
        location: "Dhaka",
        status: "approved",
        createdAt: new Date(),
      },
    ];

    for (const item of items) {
      await menu.updateOne(
        { itemName: item.itemName },
        { $setOnInsert: item },
        { upsert: true }
      );
    }

    console.log("Menu seed completed!");
  } catch (error) {
    console.error("Seed failed:", error.message);
  } finally {
    await client.close();
  }
}

seedMenu();