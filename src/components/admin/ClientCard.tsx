"use client";

import { toggleClientActive, updateClientDomains } from "@/app/panel-admina/klienci/actions";
import { Card } from "../ui/Card";
import { Checkbox } from "../ui/Input";
import { buttonClasses } from "../ui/Button";
import { StatusToggle } from "./StatusToggle";

type DomainOption = { id: string; name: string; color: string };

export type ClientCardData = {
  id: string;
  name: string;
  active: boolean;
  domainIds: string[];
};

export function ClientCard({
  client,
  domains,
}: {
  client: ClientCardData;
  domains: DomainOption[];
}) {
  return (
    <Card as="article">
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-[0.9375rem] font-semibold text-foreground">{client.name}</h3>
        <form action={toggleClientActive}>
          <input type="hidden" name="id" value={client.id} />
          <StatusToggle active={client.active} onLabel="Aktywny" offLabel="Wyłączony" />
        </form>
      </div>

      <form action={updateClientDomains} className="mt-4">
        <input type="hidden" name="clientId" value={client.id} />
        <fieldset>
          <legend className="text-[0.8125rem] font-medium text-secondary">Interesujące dziedziny</legend>
          <div className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
            {domains.map((domain) => (
              <Checkbox
                key={domain.id}
                name="domainIds"
                value={domain.id}
                defaultChecked={client.domainIds.includes(domain.id)}
                label={domain.name}
              />
            ))}
          </div>
        </fieldset>
        <button type="submit" className={buttonClasses({ variant: "secondary", size: "sm", className: "mt-3" })}>
          Zapisz dziedziny
        </button>
      </form>
    </Card>
  );
}
