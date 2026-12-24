
const { MongoClient } = require("mongodb");

async function connectDB() {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error("MONGODB_URI is missing");
  }

  const client = new MongoClient(uri);

  try {
    await client.connect();

    const db = client.db("pizzahub");

    console.log("MongoDB connected");

    return {
      client,
      db,
    };
  } catch (error) {
    await client.close();
    throw error;
  }
}

module.exports = connectDB;
