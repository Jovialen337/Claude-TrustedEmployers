export interface CitationResult {
  rule: string;
  where: string;
  ok: boolean;
  why: string | null;
  text?: string;
}
export interface CitationSource {
  law: string;
  paragraph: string;
  sitat?: string;
  note?: string | null;
}
export function parseReference(reference: string): { paragraph: string; numbers: number[] } | null;
export function resolve(source: CitationSource): { text: string; error?: undefined } | { error: string; text?: undefined };
export function numbersIn(text: string): Set<number>;
export function checkCitations(rules: { id: string; sources?: CitationSource[] }[]): CitationResult[];
export function checkThresholds(): CitationResult[];
