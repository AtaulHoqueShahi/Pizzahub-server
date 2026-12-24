const { MongoClient } = require("mongodb");

async function connectDB() {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  console.log("MongoDB connected");
  return client.db("pizzahub");
}

module.exports = connectDB;