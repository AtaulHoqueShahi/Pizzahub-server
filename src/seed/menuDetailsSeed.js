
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
  {
    itemName: "Tandoori Chicken Pizza",
    description: "A flavorful pizza topped with tandoori chicken, onions and creamy sauce.",
    ingredients: ["Tandoori chicken", "Mozzarella", "Red onion", "Creamy sauce"],
  },
  {
    itemName: "Peri Peri Chicken Pizza",
    description: "A spicy pizza topped with peri peri chicken and fresh vegetables.",
    ingredients: ["Chicken", "Peri peri sauce", "Bell peppers", "Mozzarella"],
  },
  {
    itemName: "Hawaiian Pizza",
    description: "A sweet and savory pizza topped with pineapple and chicken.",
    ingredients: ["Chicken", "Pineapple", "Mozzarella", "Tomato sauce"],
  },
  {
    itemName: "Spicy Beef Pizza",
    description: "A bold pizza with seasoned beef, jalapenos and melted cheese.",
    ingredients: ["Beef", "Jalapenos", "Mozzarella", "Tomato sauce"],
  },
  {
    itemName: "Chicken Alfredo Pizza",
    description: "A creamy pizza topped with chicken and rich Alfredo sauce.",
    ingredients: ["Chicken", "Alfredo sauce", "Mozzarella", "Parsley"],
  },
  {
    itemName: "BBQ Paneer Pizza",
    description: "A vegetarian pizza featuring paneer, barbecue sauce and colorful peppers.",
    ingredients: ["Paneer", "BBQ sauce", "Bell peppers", "Mozzarella"],
  },
  {
    itemName: "Mexican Fiesta Pizza",
    description: "A Mexican-inspired vegetarian pizza with beans, corn and spicy peppers.",
    ingredients: ["Sweet corn", "Black beans", "Jalapenos", "Mozzarella"],
  },
  {
    itemName: "Spinach & Corn Pizza",
    description: "A delicious vegetarian pizza with spinach, sweet corn and cheese.",
    ingredients: ["Spinach", "Sweet corn", "Mozzarella", "Garlic"],
  },
  {
    itemName: "Mushroom Delight Pizza",
    description: "A delicious pizza topped with mushrooms, herbs and mozzarella cheese.",
    ingredients: ["Mushrooms", "Mozzarella", "Oregano", "Olive oil"],
  },
  {
    itemName: "Cheese Burst Pizza",
    description: "A rich cheese-filled pizza with a golden crust and creamy center.",
    ingredients: ["Mozzarella", "Cheddar", "Cream cheese", "Tomato sauce"],
  },
  {
    itemName: "Pesto Veggie Pizza",
    description: "A fresh vegetarian pizza topped with basil pesto and colorful vegetables.",
    ingredients: ["Basil pesto", "Bell peppers", "Olives", "Mozzarella"],
  },
  {
    itemName: "Chicken Wings",
    description: "Crispy chicken wings served with a flavorful house sauce.",
    ingredients: ["Chicken wings", "Seasoning", "House sauce"],
  },
  {
    itemName: "Loaded Nachos",
    description: "Crunchy nachos topped with melted cheese, corn and fresh vegetables.",
    ingredients: ["Tortilla chips", "Cheese", "Sweet corn", "Jalapenos"],
  },
  {
    itemName: "Chocolate Lava Cake",
    description: "A soft chocolate cake with a warm and rich chocolate center.",
    ingredients: ["Chocolate", "Flour", "Butter", "Sugar"],
  },
];

async function updateDetails() {
  const client = new MongoClient(process.env.MONGODB_URI);

  try {
    await client.connect();

    const menu = client.db("pizzahub").collection("menuItems");

    for (const { itemName, description, ingredients } of details) {
      const result = await menu.updateOne(
        { itemName },
        { $set: { description, ingredients } }
      );

      if (result.matchedCount === 0) {
        console.log(`Item not found: ${itemName}`);
      }
    }

    console.log(`Menu details updated for ${details.length} items.`);
  } catch (error) {
    console.error("Update failed:", error.message);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

updateDetails();
