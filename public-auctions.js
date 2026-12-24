
// import http from 'k6/http';
// import { check, sleep } from 'k6';

// export const options = {
//   vus: 5,
//   duration: '10s',
// };

// export default function () {

//   const response = http.get(
//     'http://localhost:3000/api/v1/auctions/public'
//   );

//   check(response, {
//     'Status is 200': (r) => r.status === 200,
//   });

//   sleep(1);
// }


import http from 'k6/http';
import { check, sleep } from 'k6';

// export const options = {
//   vus: 50,
//   duration: '30s',
// };


export const options = {
  stages: [
    { duration: '15s', target: 25 },
    { duration: '15s', target: 50 },
    { duration: '15s', target: 75 },
    { duration: '15s', target: 100 },
    { duration: '15s', target: 0 },
  ],
};


export default function () {

  const response = http.get(
    'http://localhost:3000/api/v1/auctions/public'
  );

  check(response, {
    'Status is 200': (r) => r.status === 200,
  });

  sleep(1);
}
