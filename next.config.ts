import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typedRoutes: true,
  experimental: {
    /* Keep prefetched/dynamic RSC payloads on the client long enough that moving
       between tabs does not wait on a fresh server render. Navigation links use
       prefetch={true}, which uses the `static` TTL (5 min by default); `dynamic`
       covers routes reached by a link that was not fully prefetched, such as a
       deep link or an expired prefetch. */
    staleTimes: {
      dynamic: 30,
      static: 300,
    },
  },
};

export default nextConfig;
