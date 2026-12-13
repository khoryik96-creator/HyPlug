// Settings > Your account: the person's own phone number, which clients see
// (with their name and email) on the shortlist links they send, to call them.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, unwrap } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";

export const myPhoneKey = ["my-phone"] as const;

export function MyPhone() {
  const client = useQueryClient();
  const saved = useQuery({ queryKey: myPhoneKey, queryFn: async () => unwrap(await api.GET("/v1/me/phone")) });
  return (
    <section className="panel my-phone" aria-label="Your phone">
      <h3>Your phone</h3>
      <p className="muted small">Clients see it on the shortlist links you send, with your name and email, so they can call you.</p>
      <ErrorMessage error={saved.error} />
      {saved.data && <PhoneForm saved={saved.data.phone} onSaved={(phone) => { client.setQueryData(myPhoneKey, { phone }); }} />}
    </section>
  );
}

// The box shows the number as saved (tidied by the server); the form stays
// mounted, so "Saved." stays until the next change.
function PhoneForm({ saved, onSaved }: { saved: string | null; onSaved: (phone: string | null) => void }) {
  const [phone, setPhone] = useState(saved ?? "");
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PUT("/v1/me/phone", { body: { phone: phone.trim() || null } })).phone,
    onSuccess: (now) => { setPhone(now ?? ""); onSaved(now); },
  });
  return (
    <form className="my-phone-form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <label className="field">Phone number, with the country code
        <input type="tel" maxLength={40} value={phone} placeholder="+60 12 345 6789" autoComplete="tel"
          onChange={(e) => { setPhone(e.target.value); save.reset(); }} />
      </label>
      <div className="row">
        <button type="submit" className="primary" disabled={save.isPending || phone.trim() === (saved ?? "")}>Save phone</button>
        {save.isSuccess && <span className="muted small" role="status">Saved.</span>}
      </div>
      <ErrorMessage error={save.error} />
    </form>
  );
}
