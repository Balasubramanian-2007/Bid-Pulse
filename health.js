
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  vus: 1,
  duration: '10s',
};

export default function () {

  const response = http.get(
    'http://localhost:3000/health'
  );

  check(response, {
    'Health check successful': (r) => r.status === 200,
    'Service is UP': (r) => r.json('status') === 'UP',
  });

}
