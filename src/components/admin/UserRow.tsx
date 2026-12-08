"use client";

import { useState } from "react";
import { toggleUserActive, updateUserRole } from "@/app/panel-admina/uzytkownicy/actions";
import { Td, Tr } from "../ui/List";
import { Select } from "../ui/Input";
import { buttonClasses } from "../ui/Button";
import { StatusToggle } from "./StatusToggle";

type ClientOption = { id: string; name: string };

export type UserRowData = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  clientId: string | null;
  active: boolean;
};

export function UserRow({ user, clients }: { user: UserRowData; clients: ClientOption[] }) {
  const [role, setRole] = useState(user.role);

  return (
    <Tr>
      <Td className="min-w-[180px]">
        <p className="text-sm font-medium text-foreground">{user.name || "—"}</p>
        <p className="text-xs text-muted">{user.email}</p>
      </Td>
      <Td className="min-w-[260px]">
        <form action={updateUserRole} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={user.id} />
          <Select
            size="sm"
            name="role"
            aria-label={`Rola: ${user.email}`}
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value="AGENCY">Zespół agencji</option>
            <option value="ADMIN">Administrator</option>
            <option value="CLIENT">Klient</option>
          </Select>
          {role === "CLIENT" && (
            <Select size="sm" name="clientId" aria-label={`Klient: ${user.email}`} defaultValue={user.clientId ?? ""}>
              <option value="">— klient —</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
          <button type="submit" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            Zapisz
          </button>
        </form>
      </Td>
      <Td className="text-right">
        <form action={toggleUserActive}>
          <input type="hidden" name="id" value={user.id} />
          <StatusToggle active={user.active} onLabel="Aktywny" offLabel="Wyłączony" />
        </form>
      </Td>
    </Tr>
  );
}
