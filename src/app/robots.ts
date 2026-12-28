import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/download"],
        disallow: ["/api/", "/dashboard", "/chat", "/compare", "/models", "/settings", "/login", "/register", "/forgot-password", "/reset-password", "/verify-email", "/auth/"]
      }
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL
  };
}
