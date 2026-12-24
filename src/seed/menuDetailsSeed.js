require("dotenv").config();
const { MongoClient } = require("mongodb");

const details = [
  {
    itemName: "Margherita Pizza",
    description: "A classic tomato and mozzarella pizza finished with fresh basil.",
    ingredients: ["Tomato", "Mozzarella", "Basil", "Olive oil"],
  },
  {
    itemName: "Pepperoni Pizza",
    description: "A cheesy pizza topped with savory pepperoni slices.",
    ingredients: ["Pepperoni", "Mozzarella", "Tomato sauce"],
  },
  {
    itemName: "Garden Veggie Pizza",
    description: "A colorful vegetable pizza with peppers, onions and mushrooms.",
    ingredients: ["Bell peppers", "Onion", "Mushrooms", "Mozzarella"],
  },
  {
    itemName: "Smoky BBQ Chicken Pizza",
    description: "Chicken and red onion with smoky barbecue sauce.",
    ingredients: ["Chicken", "BBQ sauce", "Red onion", "Mozzarella"],
  },
  {
    itemName: "Four Cheese Pizza",
    description: "A rich pizza with a blend of four cheeses.",
    ingredients: ["Mozzarella", "Cheddar", "Parmesan", "Gorgonzola"],
  },
  {
    itemName: "Garlic Cheese Bread",
    description: "Toasted bread with garlic butter and melted cheese.",
    ingredients: ["Bread", "Garlic", "Butter", "Mozzarella"],
  },
];

async function updateDetails() {
  const client = new MongoClient(process.env.MONGODB_URI);

  try {
    await client.connect();

    const menu = client.db("pizzahub").collection("menuItems");

    for (const { itemName, description, ingredients } of details) {
      await menu.updateOne(
        { itemName },
        { $set: { description, ingredients } }
      );
    }

    console.log("Menu details updated.");
  } catch (error) {
    console.error("Update failed:", error.message);
  } finally {
    await client.close();
  }
}

updateDetails();