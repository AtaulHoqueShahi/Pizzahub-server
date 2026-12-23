const express = require("express");
const menuItems = require("../data/menuItems");

const router = express.Router();

router.get("/", (req, res) => {
  res.json(menuItems);
});

module.exports = router;
