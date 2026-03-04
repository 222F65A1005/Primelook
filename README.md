# Prime Look Studio — Backend Server

Full Node.js + Express backend for the Prime Look Studio website.

## 🚀 Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Setup environment
# copy & optionally populate values interactively
npm run init-env      # runs scripts/init-env.js
# then edit .env with your actual email credentials if necessary

# 3. Initialise the database (only once)
npm run setup

# 4. Run (development, auto‑reload)
npm run dev

# 5. Run (production)
npm start
```

Open:
- **Website:**  http://localhost:3000
- **Admin:**    http://localhost:3000/admin  (admin / primelook@2025)
- **Admin Payments:** http://localhost:3000/admin/payments
- **User:**     http://localhost:3000/user/login  (Booking ID + Phone)
- **API Docs:** http://localhost:3000/api/health

---

## 📁 Project Structure

```
primelook-backend/
├── server.js              # Main app entry point
├── db.js                  # SQLite database + seeding
├── mailer.js              # Nodemailer email module
├── package.json
├── .env.example
├── .gitignore
│
├── routes/
│   ├── bookings.js        # Booking CRUD + availability
│   ├── contacts.js        # Contact form submissions
│   ├── services.js        # Services API
│   ├── branches.js        # Branches API
│   ├── admin.js           # Admin dashboard HTML
│   └── auth.js            # Login / logout
│
├── middleware/
│   └── auth.js            # Session auth guard
│
├── public/                # ← Put primelook.html here as index.html
│   └── index.html
│
└── data/                  # Auto-created
    └── primelook.db       # SQLite database
```

---

## 🔌 API Reference

### Bookings

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/bookings` | No | Create appointment |
| GET | `/api/bookings` | Admin | List all bookings |
| GET | `/api/bookings/stats` | Admin | Dashboard stats |
| GET | `/api/bookings/availability?date=&branch=` | No | Available slots |
| GET | `/api/bookings/:id` | Admin | Single booking |
| PATCH | `/api/bookings/:id` | Admin | Update status/notes |
| DELETE | `/api/bookings/:id` | Admin | Delete booking |

#### POST /api/bookings — Request Body
```json
{
  "name":    "Rahul Sharma",
  "phone":   "+91 98765 43210",
  "email":   "rahul@example.com",
  "service": "Hair Bonding",
  "branch":  "Banjara Hills",
  "date":    "2025-04-20",
  "time":    "11:00 AM",
  "message": "First visit, heard about you from a friend"
}
```

#### PATCH /api/bookings/:id — Update Status
```json
{
  "status": "confirmed",
  "notes":  "Called client, confirmed for 11am"
}
```

Status values: `pending` | `confirmed` | `cancelled` | `rejected`

---

### Contact

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/contact` | No | Submit contact form |
| GET | `/api/contact` | Admin | List messages |
| PATCH | `/api/contact/:id` | Admin | Update status |

---

### Services & Branches

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/services` | No | All active services |
| POST | `/api/services` | Admin | Add service |
| PUT | `/api/services/:id` | Admin | Update service |
| DELETE | `/api/services/:id` | Admin | Delete service |
| GET | `/api/branches` | No | All active branches |
| POST | `/api/branches` | Admin | Add branch |
| PUT | `/api/branches/:id` | Admin | Update branch |
| DELETE | `/api/branches/:id` | Admin | Delete branch |

Admin panel also supports **Disable/Enable** for services and branches.
Disabled items stay in DB but are hidden from website APIs (`/api/services`, `/api/branches`).

---

### Auth

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/auth/login` | Login (JSON) |
| POST | `/auth/logout` | Logout |
| GET | `/auth/me` | Current session |

### User Portal

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/user/login` | Customer login page |
| POST | `/user/login` | Login with `bookingId` + `phone` |
| GET | `/user/dashboard` | View personal details, count, total amount, appointments |
| POST | `/user/payment` | Save payment (confirmed bookings only, `upi`/`card`) + paid amount |
| GET | `/user/logout` | Logout customer session |

```bash
# Login via API
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"primelook@2025"}'
```

---

## 🗄️ Database

Uses **SQLite** via `better-sqlite3` (zero config, no external DB needed).

Tables: `bookings`, `contacts`, `services`, `branches`, `admin_users`, `gallery`, `testimonials`

Default admin: `admin` / `primelook@2025` (change via `ADMIN_PASSWORD` in `.env` before first run)

---

## 📧 Email Setup

1. Create or choose an SMTP account (Gmail, your domain host, Mailgun/SendGrid/etc.).
   * **Gmail:** enable 2‑step verification and generate an App Password
     <https://myaccount.google.com/apppasswords>.
2. Copy `.env.example` to `.env` and run `npm run init-env` to populate values.
3. Edit `.env` with the credentials you obtained:
   ```ini
   MAIL_HOST=smtp.gmail.com      # or your provider's SMTP host
   MAIL_PORT=587                 # usually 587 or 465
   MAIL_USER=your.account@domain.com
   MAIL_PASS=your-smtp-password-or-app-password
   MAIL_FROM="Prime Look Studio <noreply@yourdomain.com>"
   ADMIN_EMAIL=admin@yourdomain.com
   ```

If no `MAIL_USER`/`MAIL_PASS` are set the server will log messages
(`📧 [DEV EMAIL] …`) instead of sending them.

Emails sent on new booking:
- ✅ **Client confirmation** (if email provided)
- ✅ **Appointment details** (same recipient, optional)
- ✅ **Admin notification** (to ADMIN_EMAIL)

## 📱 SMS Setup (Booking Confirmation)

You can send SMS to the customer phone immediately after booking using Twilio.

1. Create a Twilio account and get:
   - `TWILIO_ACCOUNT_SID`
   - `TWILIO_AUTH_TOKEN`
   - `TWILIO_FROM_NUMBER` (Twilio phone number)
2. Add these values in `.env`:
   ```ini
   SMS_ENABLED=true
   SMS_PROVIDER=twilio
   SMS_DEFAULT_COUNTRY_CODE=+91
   TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   TWILIO_AUTH_TOKEN=your_twilio_auth_token
   TWILIO_FROM_NUMBER=+1XXXXXXXXXX
   ```
3. Restart the server.

If `SMS_ENABLED` is not `true`, SMS is skipped automatically.

Quick test:
```bash
npm run test-sms -- "+91 98765 43210"
```

If SMS still does not arrive, check server logs for Twilio error code/message. Common reasons:
- Twilio trial account can send only to verified numbers.
- `TWILIO_FROM_NUMBER` is wrong or not SMS-capable.
- Destination number format is invalid (must be E.164, e.g. `+919876543210`).

---

## 🔐 Security Features

- Rate limiting (100 req/15min API, 10 bookings/hour)
- Helmet.js security headers
- bcryptjs password hashing
- Express session auth for admin
- Input validation on all routes
- SQL injection protected (parameterized queries)
- Login brute-force protection (`/admin/login`, `/auth/login`, `/user/login`)
- Secure session cookie settings (`httpOnly`, `sameSite`, `secure` in production)
- Strict CORS allowlist (set `CORS_ORIGIN` as comma-separated origins)
- Cryptography at rest (AES-256-GCM) for sensitive text fields (`bookings.message`, `contacts.message`)

Recommended `.env` for production:
```ini
NODE_ENV=production
SESSION_SECRET=change-this-to-a-long-random-secret
CORS_ORIGIN=https://yourdomain.com,https://www.yourdomain.com
APP_ENCRYPTION_KEY=64-char-hex-key
SESSION_COOKIE_SECURE=true
```

If login works but dashboard shows blank/keeps redirecting on local HTTP, set:
```ini
SESSION_COOKIE_SECURE=false
```

---

## 🚢 Production Deployment

```bash
# Set NODE_ENV
NODE_ENV=production

# Use a process manager
npm install -g pm2
pm2 start server.js --name primelook
pm2 save
pm2 startup

# Serve behind Nginx reverse proxy
# nginx config example:
# location / { proxy_pass http://localhost:3000; }
```
