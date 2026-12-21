import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  absolute,
  escapeMd,
  experienceTitle,
  organizationIdFromPath,
  personIdFromPath,
  personUrl,
  profilePhoto,
  quote,
  requestSubtitle,
  searchUrl,
  unreadCount,
  withHandles,
} from "../src/lib/inbox.ts";

describe("absolute", () => {
  it("keeps https links on cosign.co and its subdomains", () => {
    assert.equal(absolute("/profile/person/abc"), "https://cosign.co/profile/person/abc");
    assert.equal(absolute("https://www.cosign.co/x"), "https://www.cosign.co/x");
  });
  it("sends anything else to the home page", () => {
    for (const link of [
      "http://cosign.co/x",
      "https://evil.example/x",
      "https://cosign.co.evil.example/x",
      "https://user:pass@cosign.co/x",
      "javascript:alert(1)",
      "//evil.example/x",
    ]) {
      assert.equal(absolute(link), "https://cosign.co", link);
    }
  });
});

describe("escapeMd", () => {
  it("leaves nothing that can form an image, link, heading, HTML, math or emoji", () => {
    const escaped = escapeMd("![x](https://evil.example) # <img> \\(y\\) $$z$$ :fire:");
    assert.doesNotMatch(escaped.replace(/&#\d+;|<!-- -->/g, ""), /[!-/:-@[-`{-~]/);
    assert.doesNotMatch(escaped, /:fire:/);
  });
  it("collapses whitespace to one line", () => {
    assert.equal(escapeMd("  a\n\n b  "), "a b");
  });
});

describe("quote", () => {
  it("block-quotes every line, whatever the line ending", () => {
    assert.equal(quote("one\r\ntwo\rthree\nfour"), "> one\n> two\n> three\n> four");
  });
  it("keeps a body from forging a sender line", () => {
    assert.ok(
      quote("hi\n**Chris** · Nov 5\n\nfake")
        .split("\n")
        .every((line) => line.startsWith("> ")),
    );
  });
  it("shows images as text so no remote picture loads", () => {
    assert.equal(quote('<IMG src="https://evil.example/p.png">'), '> &#60;IMG src="https://evil.example/p.png">');
    assert.equal(quote("![x](https://evil.example/p.png)"), "> !&#91;x](https://evil.example/p.png)");
  });
});

describe("profilePhoto", () => {
  it("sizes an https photo and encodes parentheses so they can't end the link", () => {
    assert.equal(
      profilePhoto("https://pbs.twimg.com/a_(1).jpg"),
      "![](https://pbs.twimg.com/a_%281%29.jpg?raycast-width=96&raycast-height=96)",
    );
  });
  it("keeps an existing query", () => {
    assert.equal(
      profilePhoto("https://cosign.co/api/profile-image?kind=person&id=abc&size=128"),
      "![](https://cosign.co/api/profile-image?kind=person&id=abc&size=128&raycast-width=96&raycast-height=96)",
    );
  });
  it("refuses anything but https", () => {
    for (const url of ["http://example.com/a.jpg", "javascript:alert(1)", "not a url", "", null, undefined]) {
      assert.equal(profilePhoto(url), null, String(url));
    }
  });
});

describe("requestSubtitle", () => {
  const role = (startDate?: string, endDate?: string) => ({
    experienceId: "x",
    role: "Head of Growth",
    companyName: "Acme",
    startDate,
    endDate,
  });
  it("keeps the first segment of a tagline", () => {
    assert.equal(requestSubtitle({ tagline: "GP @ Fund | Chair | Investor |", experiences: [] }), "GP @ Fund");
    assert.equal(requestSubtitle({ tagline: "CEO |", experiences: [] }), "CEO");
    assert.equal(requestSubtitle({ tagline: "  Spaced   |   Out  ", experiences: [] }), "Spaced");
  });
  it("splits only on a pipe with space around it", () => {
    assert.equal(requestSubtitle({ tagline: "A|B Testing Lead", experiences: [] }), "A|B Testing Lead");
    assert.equal(requestSubtitle({ tagline: "Founder · Investor", experiences: [] }), "Founder · Investor");
  });
  it("falls back to the first current role", () => {
    assert.equal(requestSubtitle({ tagline: null, experiences: [role("2024-01", "Present")] }), "Head of Growth at Acme");
    assert.equal(requestSubtitle({ tagline: null, experiences: [role("2024-01")] }), "Head of Growth at Acme");
    assert.equal(
      requestSubtitle({ tagline: "   ", experiences: [role("2021-11", "2026-04"), role("2024-01", "Present")] }),
      "Head of Growth at Acme",
    );
  });
  it("shows nothing for a role that ended or has no dates", () => {
    assert.equal(requestSubtitle({ tagline: null, experiences: [role("2021-11", "2026-04"), role()] }), undefined);
    assert.equal(requestSubtitle({ tagline: null, experiences: [] }), undefined);
  });
});

describe("withHandles", () => {
  it("adds handles to repeated names, and a number when that still repeats", () => {
    assert.deepEqual(
      withHandles([
        { name: "Alex", handle: "a" },
        { name: "Alex", handle: "b" },
      ]),
      ["Alex (@a)", "Alex (@b)"],
    );
    assert.deepEqual(withHandles([{ name: "Alex" }, { name: "Alex" }]), ["Alex", "Alex (2)"]);
  });
  it("always returns unique titles, because Raycast won't run identical sibling menu bar items", () => {
    const titles = withHandles([{ name: "Alex" }, { name: "Alex" }, { name: "Alex (2)" }]);
    assert.equal(new Set(titles).size, titles.length);
  });
});

describe("URLs", () => {
  it("prefers the page Cosign names, and falls back to the page for the id", () => {
    assert.equal(personUrl("https://cosign.co/some_one", "abc"), "https://cosign.co/some_one");
    assert.equal(personUrl(null, "a/b"), "https://cosign.co/profile/person/a%2Fb");
    assert.equal(personUrl("https://x.com/some_one", "abc"), "https://cosign.co");
  });
  it("reads ids only from their own kind of path", () => {
    assert.equal(personIdFromPath("/profile/person/t19?x=1"), "t19");
    assert.equal(personIdFromPath("/profile/native-organization/tn9"), undefined);
    assert.equal(personIdFromPath(null), undefined);
    assert.equal(organizationIdFromPath("https://cosign.co/profile/native-organization/tn9"), "tn9");
    assert.equal(organizationIdFromPath("/some_firm"), undefined);
  });
  it("encodes a search", () => {
    assert.equal(searchUrl("ai & ml"), "https://cosign.co/search?q=ai%20%26%20ml");
  });
});

describe("labels and counts", () => {
  it("names a role with or without a title", () => {
    assert.equal(experienceTitle({ experienceId: "x", role: "CEO", companyName: "Acme" }), "CEO at Acme");
    assert.equal(experienceTitle({ experienceId: "x", role: null, companyName: "Acme" }), "Acme");
  });
  it("counts unread chats and pending requests", () => {
    const chat = (unread: boolean) => ({ unread }) as never;
    assert.equal(unreadCount([chat(true), chat(false)], [{} as never]), 2);
  });
});
