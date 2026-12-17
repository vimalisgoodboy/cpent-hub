export const TECHNICAL_CATEGORIES = [
  'Active Directory',
  'Windows',
  'Linux',
  'Web Applications',
  'APIs and JWT',
  'Network and Perimeter Security',
  'OSINT',
  'Social Engineering',
  'Reverse Engineering',
  'Binary Exploitation',
  'Fuzzing',
  'Pivoting',
  'IoT',
  'OT and SCADA',
  'Wireless',
  'Cloud',
  'Databases',
  'Mobile',
  'Reporting',
  'Scripting and Automation',
] as const;

export type TechnicalCategory = (typeof TECHNICAL_CATEGORIES)[number];

const CATEGORY_SET = new Set<string>(TECHNICAL_CATEGORIES);

const LOWER_TO_CATEGORY = new Map<string, TechnicalCategory>(
  TECHNICAL_CATEGORIES.map((c) => [c.toLowerCase(), c]),
);

export function isTechnicalCategory(value: string): value is TechnicalCategory {
  return CATEGORY_SET.has(value);
}

export function extractTechnicalCategoriesFromTags(tags: string[]): TechnicalCategory[] {
  const matched: TechnicalCategory[] = [];
  for (const raw of tags) {
    const cleaned = raw.replace(/^domain:/i, '').trim().toLowerCase();
    const hit = LOWER_TO_CATEGORY.get(cleaned);
    if (hit && !matched.includes(hit)) {
      matched.push(hit);
    }
  }
  return matched;
}

export function mergeTechnicalCategoryTag(
  tags: string[],
  category: string | undefined,
): string[] {
  if (!category || !isTechnicalCategory(category)) {
    return tags;
  }
  const hasAlready = tags.some(
    (t) => t.replace(/^domain:/i, '').trim().toLowerCase() === category.toLowerCase(),
  );
  if (hasAlready) {
    return tags;
  }
  return [category, ...tags].slice(0, 15);
}

export function matchesTechnicalCategoryFilter(
  selected: string,
  candidates: Array<string | undefined>,
): boolean {
  if (!selected || selected === 'all') {
    return true;
  }
  const target = selected.toLowerCase();
  return candidates.some((c) => {
    if (!c) return false;
    const normalized = c.replace(/^domain:/i, '').trim().toLowerCase();
    return normalized === target || normalized.includes(target);
  });
}
