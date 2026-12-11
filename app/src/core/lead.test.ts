import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanTarget, leadLinks } from "./lead.ts";

const FIXTURES = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "fixtures",
  "lead",
);

describe("leadLinks", () => {
  it.each(["Coffee", "Cat", "Periodic_table"])(
    "matches the golden list for %s",
    (name) => {
      const wikitext = readFileSync(join(FIXTURES, `${name}.wikitext`), "utf8");
      const golden = readFileSync(join(FIXTURES, `${name}.links.txt`), "utf8")
        .trim()
        .split("\n");
      expect(leadLinks(wikitext)).toEqual(golden);
    },
  );

  it("ignores templates, refs, files, comments and later sections", () => {
    const text = `{{Infobox|x=[[Hidden]]}}'''A''' is a [[b_thing|B]] near [[C#Sec]].<ref>[[Ref link]]</ref>
<!-- [[Commented]] --> [[File:X.jpg|thumb|[[Caption link]]]] [[Category:Things]] [[fr:Chose]] [[b thing]]
== History ==
[[Later]]`;
    expect(leadLinks(text)).toEqual(["B thing", "C"]);
  });

  it("cleans targets", () => {
    expect(cleanTarget("wikt:cat")).toBeNull();
    expect(cleanTarget("Star Wars: Episode IV|film")).toBe(
      "Star Wars: Episode IV",
    );
    expect(cleanTarget("new&nbsp;York")).toBe("New York");
  });
});
