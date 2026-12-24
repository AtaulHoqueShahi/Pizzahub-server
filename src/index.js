const express = require("express");
require("dotenv").config();

const connectDB = require("./config/db");
const menuRoutes = require("./routes/menuRoutes");

const app = express();
const port = process.env.PORT || 5000;

app.use(express.json());

app.get("/", (req, res) => {
  res.json({ message: "PizzaHub API is running!" });
});

app.use("/api/menu", menuRoutes);

async function start() {
  try {
    app.locals.db = await connectDB();

    app.listen(port, () => {
      console.log(`Server running at http://localhost:${port}`);
    });
  } catch (error) {
console.error("MongoDB error:", error.message);
    process.exit(1);
  }
}

start();