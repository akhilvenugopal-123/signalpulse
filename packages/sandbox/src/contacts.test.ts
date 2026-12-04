import { describe, expect, it } from "vitest";

import { DEMO_SELLER } from "./answer-keys";
import { companies } from "./companies";
import { contactDomains, findContact } from "./contacts";

describe("contacts", () => {
  it("gives every sandbox company one contact, on the company's own domain", () => {
    expect([...contactDomains].sort()).toEqual(companies.map((c) => c.domain).sort());
    for (const company of companies) {
      const contact = findContact(company.domain)!;
      expect(contact.email.endsWith(`@${company.domain}`), contact.email).toBe(true);
    }
  });

  it("keeps every address on a reserved .example domain", () => {
    const addresses = [...contactDomains.map((d) => findContact(d)!.email), DEMO_SELLER.rep.email];
    for (const address of addresses) expect(address).toMatch(/^[a-z.]+@[a-z.]+\.example$/);
  });
});
