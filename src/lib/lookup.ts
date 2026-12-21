import { IRREGULAR, normalize } from "./text";
const forms = new Map<string, string>();
for (const [base, variants] of IRREGULAR) for (const v of variants) if (v !== base) forms.set(v, base);
for (const [v, w] of Object.entries({
  buses: "bus",
  gases: "gas",
  being: "be",
  dying: "die",
  lying: "lie",
  tying: "tie",
  indices: "index",
  analyses: "analysis",
  criteria: "criterion",
  leaves: "leaf",
  lives: "life",
  wives: "wife",
  knives: "knife",
  wolves: "wolf",
  geese: "goose",
  heroes: "hero",
  potatoes: "potato",
  tomatoes: "tomato",
}))
  forms.set(v, w);

export function lookupForm(raw: string, has: (s: string) => boolean) {
  const s = normalize(raw);
  if (has(s)) return s;
  const w = s.replace(/'s$|s'$/, "");
  const candidates = [w, forms.get(w)];
  if (/(ies|ied)$/.test(w)) candidates.push(w.slice(0, -3) + "y");
  if (/(ches|shes|sses|xes|zes|oes)$/.test(w)) candidates.push(w.slice(0, -2));
  if (w.endsWith("s") && !/(ss|us|is)$/.test(w)) candidates.push(w.slice(0, -1));
  const stem = w.replace(/(ing|ed)$/, "");
  if (stem !== w && stem.length >= 2) {
    if (stem.endsWith("i")) candidates.push(stem.slice(0, -1) + "y");
    if (/([bdglmnprt])\1$/.test(stem)) candidates.push(stem.slice(0, -1));
    candidates.push(stem + "e", stem);
  }
  return candidates.find((t): t is string => !!t && has(t));
}
