require("dotenv").config();
const { MongoClient } = require("mongodb");

const items = [
  {
    itemName: "Margherita Pizza",
    category: "Classic Pizzas",
    price: 12,
    location: "Dhaka",
    status: "approved",
  },
  {
    itemName: "Pepperoni Pizza",
    category: "Meat Lovers",
    price: 16,
    location: "Dhaka",
    status: "approved",
  },
  {
    itemName: "Garden Veggie Pizza",
    category: "Vegetarian Pizzas",
    price: 14,
    location: "Dhanmondi",
    status: "approved",
  },
  {
    itemName: "Smoky BBQ Chicken Pizza",
    category: "Meat Lovers",
    price: 18,
    location: "Banani",
    status: "approved",
  },
  {
    itemName: "Four Cheese Pizza",
    category: "Specialty / Gourmet Pizzas",
    price: 17,
    location: "Gulshan",
    status: "approved",
  },
  {
    itemName: "Garlic Cheese Bread",
    category: "Sides & Appetizers",
    price: 8,
    location: "Dhanmondi",
    status: "approved",
  },
];

async function seedMenu() {
  const client = new MongoClient(process.env.MONGODB_URI);

  try {
    await client.connect();

    const collection = client
      .db("pizzahub")
      .collection("menuItems");

    for (const item of items) {
      await collection.updateOne(
        { itemName: item.itemName },
        {
          $setOnInsert: {
            ...item,
            createdAt: new Date(),
          },
        },
        { upsert: true }
      );
    }

    console.log("Menu seed completed.");
  } catch (error) {
    console.error("Seed failed:", error.message);
  } finally {
    await client.close();
  }
}

seedMenu();