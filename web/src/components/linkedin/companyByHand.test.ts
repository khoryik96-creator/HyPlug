import { describe, expect, it } from "vitest";

import { formFromCompany } from "../companyFormState";
import { companyByHand } from "./companyByHand";

const form = (more: Partial<ReturnType<typeof formFromCompany>>) => ({ ...formFromCompany(null), ...more });
const contoh = { url: "https://www.linkedin.com/company/contoh-logistik/", name: "Contoh Logistik", subtitle: "" };

describe("going on by hand after a search LinkedIn could not answer", () => {
  it("puts the name looked for in an empty Name, or over one put there before, never over one typed", () => {
    const named = (name: string, held: string | undefined, looked: string) => companyByHand(form({ name }), held === undefined ? {} : { name: held }, null, looked).form.name;
    expect(named("", undefined, "Bluewater Logistics")).toBe("Bluewater Logistics");
    expect(named("Bluewatr Logistics", "Bluewatr Logistics", "Bluewater Logistics")).toBe("Bluewater Logistics");
    expect(named("Bluewater", "Bluewater", "Bluewater Logistics")).toBe("Bluewater Logistics");
    expect(named("Bluewatr Logistics", undefined, "Bluewater Logistics")).toBe("Bluewatr Logistics");
    expect(named("Bluewater Logistics", "Bluewater Logistics", "")).toBe("Bluewater Logistics");
  });

  it("keeps a fuller name over the shorter one it was looked for by", () => {
    for (const looked of ["Bluewater", "Bluewater Logistics", "bluewater logistics bhd"]) {
      expect(companyByHand(form({ name: "Bluewater Logistics Sdn Bhd" }), { name: "Bluewater Logistics Sdn Bhd" }, null, looked).form.name, looked).toBe("Bluewater Logistics Sdn Bhd");
    }
  });

  it("another company than the one picked: what its page put in goes with it, what was typed stays", () => {
    const now = form({ name: "Contoh Logistik", linkedinUrl: contoh.url, website: "https://contoh.example.com", city: "Ipoh", phone: "+60312345678", about: "Our notes." });
    const held = { name: "Contoh Logistik", website: "https://contoh.example.com", city: "Ipoh", about: "Freight." };
    const by = companyByHand(now, held, contoh, "Bluewater Logistics");
    expect(by).toEqual({ form: form({ name: "Bluewater Logistics", phone: "+60312345678", about: "Our notes." }), held: { name: "Bluewater Logistics" }, another: true });
    // The same company looked for again, in other words: nothing goes.
    for (const looked of ["Contoh", "Contoh Logistik", "Contoh Logistik Malaysia"]) expect(companyByHand(now, held, contoh, looked), looked).toEqual({ form: now, held, another: false });
  });
});
