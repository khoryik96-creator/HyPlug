import { ApiKeys } from "../components/ApiKeys";
import { ApolloIntegration } from "../components/ApolloIntegration";
import { LeadSearchSettings } from "../components/LeadSearchSettings";
import { Webhooks } from "../components/Webhooks";

/** Connecting other systems: Apollo (work emails), internet search for job leads, API keys and webhooks (owners and admins). */
export function Integrations() {
  return (
    <main>
      <h2>Integrations</h2>
      <ApolloIntegration />
      <LeadSearchSettings />
      <ApiKeys />
      <Webhooks />
    </main>
  );
}
