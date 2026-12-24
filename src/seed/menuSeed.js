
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

  // New Pizza Items
  {
    itemName: "Tandoori Chicken Pizza",
    category: "Meat Lovers",
    price: 19,
    location: "Gulshan",
    status: "approved",
  },
  {
    itemName: "Peri Peri Chicken Pizza",
    category: "Meat Lovers",
    price: 20,
    location: "Banani",
    status: "approved",
  },
  {
    itemName: "Hawaiian Pizza",
    category: "Meat Lovers",
    price: 17,
    location: "Uttara",
    status: "approved",
  },
  {
    itemName: "Spicy Beef Pizza",
    category: "Meat Lovers",
    price: 21,
    location: "Dhanmondi",
    status: "approved",
  },
  {
    itemName: "Chicken Alfredo Pizza",
    category: "Specialty / Gourmet Pizzas",
    price: 22,
    location: "Gulshan",
    status: "approved",
  },
  {
    itemName: "BBQ Paneer Pizza",
    category: "Vegetarian Pizzas",
    price: 17,
    location: "Mirpur",
    status: "approved",
  },
  {
    itemName: "Mexican Fiesta Pizza",
    category: "Vegetarian Pizzas",
    price: 16,
    location: "Uttara",
    status: "approved",
  },
  {
    itemName: "Spinach & Corn Pizza",
    category: "Vegetarian Pizzas",
    price: 15,
    location: "Dhanmondi",
    status: "approved",
  },
  {
    itemName: "Mushroom Delight Pizza",
    category: "Vegetarian Pizzas",
    price: 18,
    location: "Banani",
    status: "approved",
  },
  {
    itemName: "Cheese Burst Pizza",
    category: "Specialty / Gourmet Pizzas",
    price: 20,
    location: "Gulshan",
    status: "approved",
  },
  {
    itemName: "Pesto Veggie Pizza",
    category: "Specialty / Gourmet Pizzas",
    price: 18,
    location: "Mirpur",
    status: "approved",
  },

  // New Side Items
  {
    itemName: "Chicken Wings",
    category: "Sides & Appetizers",
    price: 12,
    location: "Banani",
    status: "approved",
  },
  {
    itemName: "Loaded Nachos",
    category: "Sides & Appetizers",
    price: 10,
    location: "Dhanmondi",
    status: "approved",
  },
  {
    itemName: "Chocolate Lava Cake",
    category: "Beverages & Desserts",
    price: 9,
    location: "Gulshan",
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

    console.log(`Menu seed completed. Processed ${items.length} items.`);
  } catch (error) {
    console.error("Seed failed:", error.message);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

seedMenu();
