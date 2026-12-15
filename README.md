# Saffron & Stone

A responsive restaurant ordering website with a React/Vite storefront, an Express/MongoDB API, customer accounts, a role-protected admin dashboard, and server-verified Razorpay checkout.

## Requirements

- Node.js 20.19 or newer and npm
- MongoDB running locally, or a MongoDB Atlas connection string
- Razorpay test/live API keys only if enabling online payments

## Run locally (Windows PowerShell)

From this project folder:

```powershell
npm install
npm run setup
```

`npm run setup` creates a private `.env` with a random JWT secret and admin password. It never overwrites an existing `.env`. Save the generated admin password printed in the terminal. Edit `.env` if you want to use a different admin email/password or a MongoDB Atlas URI instead of the local default.

```powershell
npm run seed
npm run dev
```

Make sure your local MongoDB service is running before seeding or starting the API. Open <http://localhost:5173>. The API health check is at <http://localhost:5000/api/health>. `npm run dev` starts both the Vite frontend and Express API.

The seed command creates the starter menu, categories, and the admin account configured in `.env`. Sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` to access the dashboard. Normal registrations always receive the customer role.

After changing or installing dependencies, stop an already running dev server with `Ctrl+C` and run `npm run dev` again. If Vite shows `504 (Outdated Optimize Dep)`, the old process is still serving a stale dependency cache; the Vite config forces fresh prebundling of `qrcode` and `jspdf`. For LAN/mobile testing, use the Network URL printed by Vite and allow Node.js through Windows Firewall on your private network.

## Razorpay setup

Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in `.env` using Razorpay test credentials for development. The browser checkout uses the public key ID; the secret stays on the server. An order is marked paid/confirmed only after the backend validates Razorpay's HMAC signature. If keys are missing, online payment returns an explicit configuration error; Cash on Delivery still works.

## QR table ordering

The seed command creates tables T1–T5 with unique random QR tokens. Admins can add/rename/activate/deactivate tables, download or print individual QR images, download a PDF sheet of every table QR, change table occupancy, and inspect each table's order history. Each QR opens the website with an opaque table token. The API resolves that token to an active MongoDB table and issues a short-lived signed table session; the order API uses that server-validated session, never a table number supplied in the order body. Guests can place dine-in orders without accounts, add kitchen instructions, and choose cash at the table or Razorpay.

The separate Kitchen display is available to admin accounts and to a kitchen account configured with `KITCHEN_EMAIL` and `KITCHEN_PASSWORD` before running the seed command. It polls for new paid/Cash-on-Delivery orders, shows table, item quantities and kitchen notes, and supports the Pending → Confirmed → Preparing → Ready → Served workflow. Enable sound in the display after opening it; browsers require a user gesture before playing notifications.

QR tokens are bearer links: keep printed codes physically at their assigned tables and replace a code if it is copied or exposed. A QR code cannot prove physical location by itself; the server locks every order to the table represented by the signed QR session and ignores client-supplied table IDs.

## Project layout

```text
src/
  App.jsx                 Storefront, account, checkout, order tracking and admin screens
  data/menu.js            Display-only starter menu used while the API is unavailable
  lib/api.js              API requests, session helpers and INR formatting
  index.css               Tailwind layers and site styles
server/
  index.js                Express app, security middleware and MongoDB startup
  models/                 User, food, category and order schemas
  middleware/             JWT role checks and centralized API errors
  routes/                 Auth, menu, order, payment and admin endpoints
  seed.js                 Starter records and initial admin account
  uploads/                Local development image uploads
```

## Features

- Searchable, category-filtered menu; persistent browser cart; quantity controls; responsive mobile navigation.
- Customer registration/login, checkout with delivery contact details, order confirmation and order-status tracking.
- Cash on Delivery and Razorpay checkout with server-side signature verification.
- Admin-only menu CRUD, category management, image uploads (JPEG/PNG/WebP, 5 MB maximum), order status changes, customer list, dashboard totals and day/week/month sales charts.
- API validation, bcrypt password hashes, JWT auth, role checks, login rate limiting, Helmet headers and centralized errors.

The admin dashboard refreshes order data when opened or manually refreshed. Local uploaded images are suitable for development; use durable object storage (for example S3-compatible storage) and a managed MongoDB deployment for production. Configure HTTPS, CORS, secrets, backups, monitoring and a production-grade payment webhook/reconciliation process before accepting real payments.

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/menu`
- `POST /api/orders`, `GET /api/orders/mine`, `POST /api/orders/:id/verify-payment`
- Admin-only endpoints under `/api/admin` for dashboard/reports, orders, customers, menu, image upload and categories.

Authenticated endpoints require `Authorization: Bearer <JWT>`. The server calculates prices and delivery charges from MongoDB records; client-submitted prices are never trusted.
