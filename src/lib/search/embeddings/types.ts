/** Dostawca osadzeń wektorowych (embeddings) — wymienny przez EMBEDDINGS_PROVIDER. */
export interface EmbeddingProvider {
  /** Identyfikator modelu zapisywany przy wektorach, np. "local:Xenova/multilingual-e5-small:384". */
  readonly id: string;
  readonly dims: number;
  /**
   * Domyślny próg odległości kosinusowej dla wyników semantycznych (wyżej = odrzucamy).
   * Modele mają różne rozkłady podobieństw (e5 „ściska” wyniki w okolice 0.75–0.9).
   */
  readonly defaultMaxDistance: number;
  /** Osadzenia fragmentów dokumentów (z prefiksem „passage:” dla e5). */
  embedDocuments(texts: string[]): Promise<number[][]>;
  /** Osadzenie zapytania (z prefiksem „query:” dla e5). */
  embedQuery(text: string): Promise<number[]>;
}

export type EmbeddingsProviderName = "local" | "openai" | "none";

export function modelId(provider: string, model: string, dims: number): string {
  return `${provider}:${model}:${dims}`;
}
