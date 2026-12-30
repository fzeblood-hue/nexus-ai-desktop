import test from "node:test";
import assert from "node:assert/strict";
import { publicOrigin } from "../src/lib/local/request-origin.ts";

const SITE = "https://nexus-ai-desktop.onrender.com";

function withSiteUrl(value, fn) {
  const previous = process.env.NEXT_PUBLIC_SITE_URL;
  if (value === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = value;
  try {
    return fn();
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = previous;
  }
}

function req(url, headers = {}) {
  return new Request(url, { headers });
}

test("Render proxy with internal loopback host falls back to NEXT_PUBLIC_SITE_URL", () => {
  withSiteUrl(SITE, () => {
    const origin = publicOrigin(
      req("https://localhost:10000/api/local-auth/google", {
        host: "localhost:10000",
        "x-forwarded-host": "localhost:10000",
        "x-forwarded-proto": "https",
        "x-forwarded-for": "203.0.113.9"
      })
    );
    assert.equal(origin, SITE);
  });
});

test("forwarded public host is used as-is over https", () => {
  withSiteUrl(undefined, () => {
    const origin = publicOrigin(
      req("https://localhost:10000/api/local-auth/google", {
        host: "localhost:10000",
        "x-forwarded-host": "nexus-ai-desktop.onrender.com",
        "x-forwarded-proto": "https"
      })
    );
    assert.equal(origin, SITE);
  });
});

test("custom public host keeps its port and scheme", () => {
  withSiteUrl(SITE, () => {
    assert.equal(
      publicOrigin(req("http://localhost:3000/", { host: "nexus.example.com", "x-forwarded-proto": "https" })),
      "https://nexus.example.com"
    );
    assert.equal(
      publicOrigin(req("http://localhost:3000/", { host: "nexus.example.com:8443", "x-forwarded-proto": "https" })),
      "https://nexus.example.com:8443"
    );
  });
});

test("local development keeps localhost even when NEXT_PUBLIC_SITE_URL points at production", () => {
  withSiteUrl(SITE, () => {
    const origin = publicOrigin(
      req("http://localhost:3100/api/local-auth/google", {
        host: "localhost:3100",
        "x-forwarded-host": "localhost:3100",
        "x-forwarded-proto": "http"
      })
    );
    assert.equal(origin, "http://localhost:3100");
  });
});

test("comma-separated forwarded host uses the first entry", () => {
  withSiteUrl(SITE, () => {
    const origin = publicOrigin(
      req("https://localhost:10000/", {
        "x-forwarded-host": "nexus.example.com, internal.proxy",
        "x-forwarded-proto": "https"
      })
    );
    assert.equal(origin, "https://nexus.example.com");
  });
});

test("malformed host values are ignored", () => {
  withSiteUrl(SITE, () => {
    const origin = publicOrigin(
      req("https://localhost:10000/", {
        "x-forwarded-host": "evil.example/path",
        host: "localhost:10000",
        "x-forwarded-proto": "https"
      })
    );
    assert.equal(origin, SITE);
  });
});
