# BidPulse

A live auction/bidding platform built to learn and apply microservice architecture, real-time communication, and the practical problems that come up when building a multi-service system from scratch (auth, concurrency, scheduled jobs, and third-party integrations).

## Objective

Build a working auction site where any user can both list items for auction and bid on other users' listings, with:
- Secure authentication (manual signup + Google OAuth)
- Real-time bid updates visible to everyone watching an auction, without polling or manual refresh
- A seller-approval workflow for both bidding and watching, applied consistently to public and private auctions
- Supporting features that a real transactional platform needs: post-sale shipment proof, a payment step, and a seller reputation system

## Outcome

A functioning three-part system:
- **AuthService** — handles signup, OTP email verification, login, and Google OAuth.
- **BidService** — owns everything about auctions: listing, bidding, approvals, watchlisting, live updates, shipment proof, simulated payment, and ratings.
- **Frontend** — a React single-page app covering the full user flow from registration through winning and paying for an auction.

All core flows are working and have been tested across multiple concurrent browser sessions on a local network, including real-time bid propagation via WebSockets.

## Tech stack and why

| Layer | Choice | Reason |
|---|---|---|
| Backend | Node.js + Express | Split into two independent services so identity (AuthService) and auction/bidding logic (BidService) aren't coupled — either can be worked on, deployed, or scaled separately. |
| Database | PostgreSQL | Auctions, bids, participants, ratings, and payments are relational and need consistency (e.g. a bid shouldn't be recorded against an auction that doesn't exist, or twice for the same request). |
| Cache / real-time state | Redis | Used for atomic bid validation — a Lua script checks and updates the current high bid and the approved-bidders set as a single atomic operation, avoiding race conditions when multiple bids land close together. |
| Real-time updates | Socket.IO | Broadcasts new bids to everyone viewing an auction immediately, instead of requiring a page refresh or polling the server. |
| Background jobs | BullMQ + node-cron | A cron job flips auction status on schedule (UPCOMING → LIVE → COMPLETED) and queues watchlist "auction ended" notification emails as jobs rather than sending them inline. |
| Auth | JWT + bcrypt + Google OAuth2 | Stateless tokens shared across both services without a shared session store; bcrypt for password hashing; OAuth as an alternative to manual signup. |
| Frontend | React + Vite | Fast dev feedback loop, component-based structure suited to the number of distinct pages/roles in this app. |
| Payments | Razorpay (test mode) | Demonstrates a full order-creation → checkout → signature-verification payment flow without handling real money. |
| Email | Nodemailer | OTP delivery during signup and auction-result notifications. |

## Core features

- Manual signup with OTP email verification, or Google OAuth login
- Two roles: `user` (can list and bid on different auctions with the same account) and `admin` (platform-wide oversight)
- Public and private auctions — bidding requires seller approval on **every** auction regardless of type; watching requires separate seller approval **only** on private auctions
- Real-time bid updates via WebSocket rooms (one room per auction)
- Mandatory post-auction shipment proof: sellers must submit courier/tracking details within a fixed window after an auction ends, visible only to the seller and the winning bidder
- Simulated payment flow (Razorpay test mode) for the winning bidder
- Seller reputation via a Wilson-score confidence rating (1–3 stars counted as negative, 4–5 as positive), computed from buyer ratings submitted within a time-limited window after an auction ends
- User search by name or email
- Admin panel: view and control every auction's status, look up a user's email by ID

## Architecture

```
mservices/
├── backend/
│   ├── AuthService/      (port 4000 — signup, OTP, login, Google OAuth)
│   └── BidService/        (port 3000 — auctions, bids, approvals, payments, ratings)
└── bidpulse-frontend/      (React + Vite, port 5173 in dev)
```

The two backend services are intentionally separate processes with their own `server.js`, own routes, and no shared code — they communicate over plain HTTP when one needs something from the other (e.g. BidService resolving a user's email via AuthService for notification emails), the same way they'd communicate with any external service.

## Running locally

Prerequisites: Node.js, PostgreSQL, Redis.

```bash
# AuthService
cd backend/AuthService && npm install && node src/server.js

# BidService
cd backend/BidService && npm install && node src/server.js

# Frontend
cd bidpulse-frontend && npm install && npm run dev
```

Each service needs its own `.env`. Variables used across the project:

```
JWT_SECRET=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=
EMAIL_USER=
EMAIL_APP_CODE=
REDIS_HOST=
REDIS_PORT=
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
FRONTEND_URL=
```

The frontend reads its backend URLs from its own `.env`:
```
VITE_AUTH_API_URL=http://localhost:4000
VITE_BID_API_URL=http://localhost:3000
VITE_SOCKET_URL=http://localhost:3000
```

## Known limitations
- Payments are Razorpay **test mode only** — no real transactions are possible or intended.
- No horizontal scaling consideration yet (single instance of each service, single Redis/Postgres).


### Concurrent Bidding Test — k6

Performed a concurrent bidding test on **BidPulse** using [Grafana k6](https://k6.io/) to evaluate how the system handles multiple bidders submitting bids for the same live auction.

#### Test Scenario

- **Auction ID:** `65`
- **Concurrent virtual users:** 7
- **Test accounts:** 7 registered bidder accounts
- **Iterations:** 1 bid request per virtual user
- **Total bid requests:** 7
- **Testing approach:** All bidders were authenticated before the bidding test. Each bidder submitted a different bid amount in a near-simultaneous burst.
- **Participation:** Joining requests were automated using k6, and the auction creator manually approved all seven bidders before the test.

#### Bidding Architecture Under Test

BidPulse uses Redis and a Lua script to handle concurrent bid comparisons.

1. Each incoming bid is checked against the current highest bid using a Redis Lua script.
2. The Lua script performs the comparison and highest-bid update atomically.
3. Accepted and rejected bid attempts are recorded in PostgreSQL.
4. When a new highest bid is accepted, the server broadcasts the update through Socket.IO.

This allows the application to check the current highest bid in Redis without querying PostgreSQL for every bid comparison.

#### Test Results

| Metric | Result |
| Concurrent virtual users | 7 |
| Total bid requests | 7 |
| Accepted bids | 2 |
| Rejected bids | 5 |
| Failed HTTP requests | 0 |
| HTTP failure rate | 0% |
| Average bid latency | 198.29 ms |
| Bid latency (p95) | 206 ms |
| HTTP request duration (p95) | 263.93 ms |

All seven bid requests were processed successfully. Two bids became the new highest bid at the time of execution, while the remaining five were rejected because their amounts did not exceed the current highest bid.

#### Redis and PostgreSQL Verification

After the test, the final highest bid was independently verified in Redis using:

`redis-cli GET auction:65:high_bid`

**Redis result:** `1800`

The PostgreSQL bid records also showed that the ₹1,800 bid was accepted (`ACC`), while the ₹1,700 bid was rejected (`REJ`).

This confirms that the final highest bid maintained in Redis matched the accepted bid records in PostgreSQL.

**Verification evidence:**

- **PostgreSQL:** [PostgreSQL bid records screenshot](screenshots/postgres-bid-records.png)
- **Redis:** [Redis highest bid verification screenshot](screenshots/redis-high-bid.png)

#### Conclusion

The test successfully demonstrated concurrent bid processing with seven authenticated bidders submitting bids against the same auction.

Redis Lua scripting ensured atomic comparison and updating of the highest bid within Redis. The test recorded zero HTTP failures and a 206 ms p95 bid latency.

**Scope:** This was an initial seven-user concurrency test on a single application instance. It demonstrates the concurrent bidding workflow under the tested conditions; it does not establish the maximum capacity or horizontal scalability of the system.
