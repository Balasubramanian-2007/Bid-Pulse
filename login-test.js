
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 5 },
    { duration: '30s', target: 10 },
    { duration: '30s', target: 50 },
    { duration: '30s', target: 100 },
    { duration: '30s', target: 200 },
    { duration: '10s', target: 0 },
  ],
};

export default function () {
  const url = 'http://localhost:4000/auth/login';

  const payload = JSON.stringify({
    userID: 'testk6',
    userPassword: 'testk6',
  });

  const params = {
    headers: {
      'Content-Type': 'application/json',
    },
  };

  // Step 1: Login
  const response = http.post(url, payload, params);

  let token = '';

  if (response.status === 200) {
    try {
      token = response.json('Token') || '';
    } catch (error) {
      token = '';
    }
  }

  check(response, {
    'Login returned HTTP 200': (r) => r.status === 200,
    'JWT token generated': () => token.length > 0,
  });

  // Step 2: Access protected endpoint
  if (token.length > 0) {
    const protectedUrl =
      'http://localhost:3000/api/v1/auctions/mine';

    const authParams = {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    };

    const protectedResponse = http.get(protectedUrl, authParams);

    check(protectedResponse, {
      'Protected endpoint returned 200': (r) => r.status === 200,
    });
  }

  sleep(1);
}
