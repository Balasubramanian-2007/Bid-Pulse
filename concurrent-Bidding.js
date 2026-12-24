
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';

const AUTH_URL = 'http://localhost:4000/auth';
const BID_URL = 'http://localhost:3000/api/v1';

const AUCTION_ID = __ENV.AUCTION_ID;
const BASE_BID = Number(__ENV.BASE_BID || 1000);
const BID_INCREMENT = Number(__ENV.BID_INCREMENT || 100);

const acceptedBids = new Counter('accepted_bids');
const rejectedBids = new Counter('rejected_bids');
const failedBids = new Counter('failed_bids');
const bidLatency = new Trend('bid_latency');

const bidders = new SharedArray('bidders', function () {
    return open('./bidders.csv')
        .trim()
        .split('\n')
        .slice(1)
        .map(line => {
            const [userID, password] = line.trim().split(',');
            return { userID, password };
        });
});

export const options = {
    scenarios: {
        concurrent_bidding: {
            executor: 'per-vu-iterations',
            vus: bidders.length,
            iterations: 1,
            maxDuration: '30s',
        },
    },
    thresholds: {
        bid_latency: ['p(95)<3000'],
    },
};

export function setup() {
    if (!AUCTION_ID) {
        throw new Error('Please provide AUCTION_ID');
    }

    const tokens = [];

    // Authenticate all bidders before the bidding test begins.
    for (const bidder of bidders) {
        const response = http.post(
            `${AUTH_URL}/login`,
            JSON.stringify({
                userID: bidder.userID,
                userPassword: bidder.password,
            }),
            {
                headers: { 'Content-Type': 'application/json' },
            }
        );

        if (response.status !== 200) {
            throw new Error(`Login failed for ${bidder.userID}`);
        }

        const token = response.json('Token');

        if (!token) {
            throw new Error(`Token missing for ${bidder.userID}`);
        }

        tokens.push(token);
    }

    return { tokens };
}

export default function (data) {
    const bidderIndex = __VU - 1;
    const token = data.tokens[bidderIndex];

    // Each virtual user submits a distinct bid.
    const bidAmount = BASE_BID + (__VU * BID_INCREMENT);

    const start = Date.now();

    const response = http.post(
        `${BID_URL}/auctions/${AUCTION_ID}/bid`,
        JSON.stringify({
            amount: bidAmount,
        }),
        {
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
            },
        }
    );

    bidLatency.add(Date.now() - start);

    const message = response.json('message') || '';

    if (
        response.status === 200 &&
        message.includes('1 st position')
    ) {
        acceptedBids.add(1);
        check(response, {
            'bid accepted': () => true,
        });
    } else if (
        response.status === 200 &&
        message.includes('Rejected')
    ) {
        rejectedBids.add(1);
        check(response, {
            'bid processed but rejected': () => true,
        });
    } else {
        failedBids.add(1);
        check(response, {
            'bid request processed correctly': () => false,
        });

        console.error(
            `Unexpected response for VU ${__VU}: status=${response.status}, body=${response.body}`
        );
    }
}
