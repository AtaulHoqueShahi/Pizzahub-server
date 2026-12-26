# PizzaHub Server

PizzaHub Server is the backend API for the PizzaHub pizza ordering platform. It is built with Express.js and MongoDB and provides authentication, menu management, order processing, vendor operations, and administrative features.

## Live Project

- **Backend API:** https://pizzahub-server-omega.vercel.app/
- **Frontend Website:** https://pizzahub-tau.vercel.app/
- **Server Repository:** https://github.com/AtaulHoqueShahi/Pizzahub-server
- **Client Repository:** https://github.com/AtaulHoqueShahi/Pizzahub

## Features

- Express.js REST API.
- MongoDB database integration.
- Better Auth authentication.
- Google OAuth integration.
- JWT verification and role-based authorization.
- Customer, vendor, and admin access control.
- Pizza menu retrieval and management.
- Vendor menu creation, editing, and deletion.
- Admin menu review and approval.
- Vendor-specific order management.
- Customer order management.
- Order status synchronization.
- Free and Premium vendor subscription logic.
- Stripe subscription checkout and webhook integration.
- Admin user management.
- Admin subscription transaction API.
- ImgBB image upload integration.

## Technology Stack

- Node.js
- Express.js
- JavaScript
- MongoDB
- Better Auth
- JSON Web Token (JWT)
- Stripe
- ImgBB
- Nodemailer

## Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/AtaulHoqueShahi/Pizzahub-server.git
   ```

2. Navigate to the project directory:

   ```bash
   cd Pizzahub-server
   ```

3. Install dependencies:

   ```bash
   npm install
   ```

4. Create a `.env` file in the server root directory.

5. Configure the required environment variables.

6. Start the development server:

   ```bash
   npm run dev
   ```

The local API server runs at:

http://localhost:5000

## Environment Variables

Configure these variable names in the server `.env` file. Use your own private values; never commit actual secrets.

| Variable | Purpose |
|---|---|
| PORT | Backend server port |
| NODE_ENV | Application environment |
| MONGODB_URI | MongoDB connection string |
| BETTER_AUTH_URL | Better Auth base URL |
| BETTER_AUTH_SECRET | Authentication secret |
| CLIENT_URL | Frontend application URL |
| GOOGLE_CLIENT_ID | Google OAuth client ID |
| GOOGLE_CLIENT_SECRET | Google OAuth client secret |
| IMGBB_API_KEY | ImgBB image upload API key |
| SMTP_USER | Email account username |
| SMTP_FROM | Sender email address |
| ADMIN_RECOVERY_EMAIL | Authorized admin recovery email |
| ALLOW_LOCAL_ADMIN_RECOVERY | Local admin recovery control |
| STRIPE_SECRET_KEY | Stripe server-side secret key |
| STRIPE_PRICE_ID | Premium subscription price ID |
| STRIPE_WEBHOOK_SECRET | Stripe webhook signing secret |

## API Overview

The backend provides API functionality for:

- Authentication and user management.
- Menu listing and individual menu details.
- Vendor menu management.
- Admin menu approval.
- Customer order creation and management.
- Vendor order management.
- Vendor subscription management.
- Admin user management.
- Admin subscription transaction listing.

### Authentication and Authorization

Protected API routes use authentication middleware to verify user identity and role.

- Customer routes require customer authorization.
- Vendor routes require vendor authorization and resource ownership.
- Admin routes require administrator authorization.

Unauthorized requests should receive appropriate HTTP status codes.

## Database

The application uses MongoDB with the following main collections:

- `user` — authentication and user information.
- `menuItems` — pizza menu information.
- `orders` — customer orders and order statuses.
- `transactions` — vendor subscription transactions.

## Subscription and Payments

Stripe integration is intended for vendor Premium subscriptions.

Customer pizza orders use Cash on Delivery.

Subscription activation and payment status updates are handled through verified Stripe webhook events.

## Security Notes

- Never expose private environment variables.
- Never commit `.env` files.
- Keep Stripe secret credentials on the server only.
- Verify authentication and authorization on protected API routes.
- Validate user input and resource ownership before database operations.