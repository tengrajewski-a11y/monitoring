/** Stan formularzy dziennika zwracany przez Server Actions (wspólny dla klienta i serwera). */
export type FormState = {
  ok: boolean;
  message?: string;
  /** Adres utworzonego/zmienionego rekordu (link „Zobacz” albo przekierowanie). */
  href?: string;
  /** Zmienia się przy każdym sukcesie — sygnał do wyczyszczenia formularza. */
  nonce?: number;
};

export function success(message: string, href?: string): FormState {
  return { ok: true, message, href, nonce: Date.now() };
}

export function failure(message: string): FormState {
  return { ok: false, message };
}
