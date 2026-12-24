
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';

const AUTH_URL = 'http://localhost:4000/auth';
const BID_URL = 'http://localhost:3000/api/v1';

const AUCTION_ID = __ENV.AUCTION_ID;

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
    vus: 1,
    iterations: 1,
};

export default function () {
    if (!AUCTION_ID) {
        throw new Error('Please provide AUCTION_ID');
    }

    let successfulRequests = 0;

    for (const bidder of bidders) {
        // Login
        const loginResponse = http.post(
            `${AUTH_URL}/login`,
            JSON.stringify({
                userID: bidder.userID,
                userPassword: bidder.password,
            }),
            {
                headers: { 'Content-Type': 'application/json' },
            }
        );

        const loginOK = check(loginResponse, {
            'login successful': (r) => r.status === 200,
        });

        if (!loginOK) {
            console.error(`Login failed for ${bidder.userID}: ${loginResponse.status}`);
            continue;
        }

        const token = loginResponse.json('Token');

        if (!token) {
            console.error(`Token missing for ${bidder.userID}`);
            continue;
        }

        // Send joining request. No request body is required.
        const joinResponse = http.post(
            `${BID_URL}/auctions/${AUCTION_ID}/join`,
            null,
            {
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            }
        );

        const message = joinResponse.json('message') || '';

        const joinOK = check(joinResponse, {
            'join request accepted': (r) =>
                r.status === 200 &&
                r.json('message') === 'Bid request sent successfully',
        });

        if (joinOK) {
            successfulRequests++;
            console.log(`Join request sent: ${bidder.userID}`);
        } else {
            console.log(
                `Join request not newly created for ${bidder.userID}: ${message}`
            );
        }
    }

    console.log(
        `Join requests successfully created: ${successfulRequests}/${bidders.length}`
    );
}
