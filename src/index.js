const express = require("express");
require("dotenv").config();

const menuRoutes = require("./routes/menuRoutes");

const app = express();
const port = process.env.PORT || 5000;

app.use(express.json());

app.get("/", (req, res) => {
  res.json({ message: "PizzaHub API is running!" });
});

app.use("/api/menu", menuRoutes);

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});