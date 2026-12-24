# PizzaHub Server

Express API server for the PizzaHub pizza menu application.

## Features

- Express.js API
- MongoDB connection
- Read approved menu items
- Fetch an individual menu item by ID

## Technology

- Node.js
- Express.js
- JavaScript
- MongoDB

## Run locally

1. Open the server folder in a terminal.
2. Install packages with `npm install`.
3. Add your MongoDB connection string to the server's local `.env` file as `MONGODB_URI`.
4. Start the development server with `npm run dev`.
5. The API runs at http://localhost:5000.

## API routes

- `GET /` — Check that the API is running.
- `GET /api/menu` — Get approved menu items.
- `GET /api/menu/:id` — Get one approved menu item.

## Database

The server uses a MongoDB database named `pizzahub` and a `menuItems` collection.