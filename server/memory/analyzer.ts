import type {
  MemoryCategoryFolder,
  MemoryProvenanceType,
  MemoryStructuredAnalysis,
  MemoryVerificationLabel,
} from '../../src/types/memory.ts';
import { getNvidiaApiKey } from '../config.ts';
import {
  detectCategoriesInText,
  detectToolsInText,
  extractCommandsFromPages,
} from '../eccouncil/extractor.ts';
import { requestNemotronCompletion } from '../nvidiaClient.ts';

function inferProvenanceAndVerification(params: {
  text: string;
  sourceInfo: string;
  category: MemoryCategoryFolder;
  requestedProvenance?: MemoryProvenanceType;
}): {
  provenance: MemoryProvenanceType;
  verificationLabel: MemoryVerificationLabel;
} {
  if (params.requestedProvenance) {
    const map: Record<MemoryProvenanceType, MemoryVerificationLabel> = {
      official_exam_info: params.sourceInfo.trim()
        ? '[OFFICIAL REFERENCE]'
        : '[UNVERIFIED]',
      ec_council_material: params.sourceInfo.trim()
        ? '[OFFICIAL REFERENCE]'
        : '[UNVERIFIED]',
      instructor_provided: '[UNVERIFIED]',
      personal_notes: '[PERSONAL EXPERIENCE]',
      practical_lab_experience: '[PERSONAL EXPERIENCE]',
      technical_reference: '[UNVERIFIED]',
      unverified_observation: '[UNVERIFIED]',
    };
    return {
      provenance: params.requestedProvenance,
      verificationLabel: map[params.requestedProvenance],
    };
  }

  const combined = `${params.sourceInfo} ${params.text}`.toLowerCase();
  if (
    params.category === 'saved-solutions' ||
    /\b(confirmed|verified working|worked in lab|succeeded|solved)\b/i.test(combined)
  ) {
    return {
      provenance: 'practical_lab_experience',
      verificationLabel: '[USER-CONFIRMED RESULT]',
    };
  }
  if (params.category === 'lab-experiences') {
    return {
      provenance: 'practical_lab_experience',
      verificationLabel: '[PERSONAL EXPERIENCE]',
    };
  }
  if (
    (params.category === 'official-information' || params.category === 'exam-instructions') &&
    /\b(ec-council|official|proctor|exam portal|handbook|syllabus)\b/i.test(params.sourceInfo)
  ) {
    return {
      provenance: 'official_exam_info',
      verificationLabel: '[OFFICIAL REFERENCE]',
    };
  }
  if (/\binstructor|mentor|trainer\b/i.test(combined)) {
    return {
      provenance: 'instructor_provided',
      verificationLabel: '[UNVERIFIED]',
    };
  }
  if (params.category === 'personal-notes' || params.category === 'exam-tips') {
    return {
      provenance: 'personal_notes',
      verificationLabel: '[PERSONAL EXPERIENCE]',
    };
  }
  return {
    provenance: 'unverified_observation',
    verificationLabel: '[UNVERIFIED]',
  };
}

function deterministicAnalyzeText(params: {
  title: string;
  text: string;
  category: MemoryCategoryFolder;
  sourceInfo: string;
  requestedProvenance?: MemoryProvenanceType;
}): MemoryStructuredAnalysis {
  const lines = params.text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const tools = detectToolsInText(params.text);
  const categories = detectCategoriesInText(params.text);
  const normalizedLinesForCmd = lines
    .map((l) => l.replace(/^(?:\d+\.|step\s+\d+[:.)]?|[-*])\s*(?:run|execute|use|check(?:\s+with)?|try)?[:\s]*/i, ''))
    .join('\n');

  const commands = Array.from(
    new Set([
      ...extractCommandsFromPages({
        resourceId: 'memory-draft',
        filename: params.title,
        pages: [{ pageNumber: 1, sectionHeading: params.title, text: params.text }],
      }).map((c) => c.command),
      ...extractCommandsFromPages({
        resourceId: 'memory-draft',
        filename: params.title,
        pages: [
          {
            pageNumber: 1,
            sectionHeading: params.title,
            text: normalizedLinesForCmd,
          },
        ],
      }).map((c) => c.command),
    ]),
  );

  const scripts = Array.from(
    new Set(
      (params.text.match(/\b[a-zA-Z0-9_\-./]+\.(?:py|sh|ps1|js|ts|rb|pl)\b/g) || []),
    ),
  );

  const paramMatches = Array.from(
    new Set(
      (params.text.match(/(?:^|\s)(--?[a-zA-Z0-9_-]{1,24}|<[A-Z0-9_]+>)/g) || []).map((s) =>
        s.trim(),
      ),
    ),
  ).slice(0, 12);

  const examInstructions = lines
    .filter((l) =>
      /\b(exam|proctor|duration|hours|submission|report|attempt|allowed|prohibited|must|required|deadline|scope)\b/i.test(
        l,
      ),
    )
    .slice(0, 6);

  const procedures = lines
    .filter((l) => /^(?:\d+\.|step\s+\d+|[-*]\s+)/i.test(l))
    .map((l) => l.replace(/^(?:\d+\.|step\s+\d+[:.)]?|[-*])\s+/i, ''))
    .slice(0, 8);

  const warnings = lines
    .filter((l) =>
      /\b(warning|caution|never|do not|avoid|prohibited|danger|critical|fail|error|timeout)\b/i.test(
        l,
      ),
    )
    .slice(0, 6);

  const practicalTips = lines
    .filter((l) => /\b(tip|hint|remember|note|recommend|best practice|shortcut)\b/i.test(l))
    .slice(0, 6);

  const dates = Array.from(
    new Set(
      params.text.match(
        /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/gi,
      ) || [],
    ),
  );

  const prerequisites = lines
    .filter((l) => /\b(prerequisite|require|before|depends on|dependency|install|need)\b/i.test(l))
    .slice(0, 5);

  const importantFacts = lines
    .filter((l) => l.length >= 20 && l.length <= 220)
    .slice(0, 6);

  const { provenance, verificationLabel } = inferProvenanceAndVerification({
    text: params.text,
    sourceInfo: params.sourceInfo,
    category: params.category,
    requestedProvenance: params.requestedProvenance,
  });

  const shortSummary =
    lines.slice(0, 2).join(' ').slice(0, 240) ||
    `${params.title} (${params.category})`;

  return {
    mainTopic: categories[0] || params.title,
    shortSummary,
    aiSummary: [
      `Entry "${params.title}" stored under ${params.category}.`,
      tools.length > 0 ? `Detected tools: ${tools.join(', ')}.` : '',
      commands.length > 0 ? `Extracted ${commands.length} command(s).` : '',
      examInstructions.length > 0
        ? `Captured ${examInstructions.length} operational rule(s) or constraint(s).`
        : '',
    ]
      .filter(Boolean)
      .join(' '),
    importantFacts,
    examInstructions,
    technicalConcepts: categories,
    methodologiesIdentified: categories.map((c) => `${c} workflow`),
    toolsIdentified: tools,
    commandsIdentified: commands.slice(0, 15),
    scriptsIdentified: scripts,
    importantParameters: paramMatches,
    prerequisites,
    procedures,
    practicalTips,
    warnings,
    importantDates: dates,
    dependencies: tools,
    suggestedProvenance: provenance,
    suggestedVerificationLabel: verificationLabel,
    usedLiveNemotron: false,
  };
}

export async function analyzeKnowledgeText(params: {
  title: string;
  text: string;
  category: MemoryCategoryFolder;
  sourceInfo: string;
  requestedProvenance?: MemoryProvenanceType;
  runAiAnalysis: boolean;
  model: string;
}): Promise<MemoryStructuredAnalysis> {
  const baseline = deterministicAnalyzeText({
    title: params.title,
    text: params.text,
    category: params.category,
    sourceInfo: params.sourceInfo,
    requestedProvenance: params.requestedProvenance,
  });

  if (!params.runAiAnalysis) {
    return baseline;
  }

  const apiKey = getNvidiaApiKey();
  if (!apiKey) {
    return baseline;
  }

  try {
    const completion = await requestNemotronCompletion({
      model: params.model,
      messages: [
        {
          role: 'system',
          content: [
            'Analyze the user-submitted cybersecurity and penetration-testing technical knowledge text and return STRICT JSON ONLY (no markdown fences).',
            'Never invent commands, dates, or official verification. Only extract what is explicitly supported by the text.',
            'JSON schema: {"mainTopic":string,"shortSummary":string,"aiSummary":string,"importantFacts":string[],"examInstructions":string[],"technicalConcepts":string[],"methodologiesIdentified":string[],"toolsIdentified":string[],"commandsIdentified":string[],"scriptsIdentified":string[],"importantParameters":string[],"prerequisites":string[],"procedures":string[],"practicalTips":string[],"warnings":string[],"importantDates":string[],"dependencies":string[]}',
          ].join('\n'),
        },
        {
          role: 'user',
          content: `Title: ${params.title}\nCategory: ${params.category}\nSource: ${params.sourceInfo || 'User pasted text'}\n\nText:\n${params.text.slice(0, 6000)}`,
        },
      ],
      temperature: 0.1,
      maxTokens: 1200,
    });

    const jsonMatch = completion.content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        ...baseline,
        aiSummary: completion.content.slice(0, 900),
        usedLiveNemotron: true,
      };
    }

    const parsed = JSON.parse(jsonMatch[0]) as Partial<MemoryStructuredAnalysis>;
    const mergeStrArr = (val: unknown, fallback: string[]) => {
      if (!Array.isArray(val)) {
        return fallback;
      }
      const aiItems = val
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim());
      return Array.from(new Set([...aiItems, ...fallback])).slice(0, 18);
    };

    return {
      ...baseline,
      mainTopic: typeof parsed.mainTopic === 'string' && parsed.mainTopic.trim() ? parsed.mainTopic.trim() : baseline.mainTopic,
      shortSummary: typeof parsed.shortSummary === 'string' && parsed.shortSummary.trim() ? parsed.shortSummary.trim() : baseline.shortSummary,
      aiSummary: typeof parsed.aiSummary === 'string' && parsed.aiSummary.trim() ? parsed.aiSummary.trim() : baseline.aiSummary,
      importantFacts: mergeStrArr(parsed.importantFacts, baseline.importantFacts),
      examInstructions: mergeStrArr(parsed.examInstructions, baseline.examInstructions),
      technicalConcepts: mergeStrArr(parsed.technicalConcepts, baseline.technicalConcepts),
      methodologiesIdentified: mergeStrArr(parsed.methodologiesIdentified, baseline.methodologiesIdentified),
      toolsIdentified: mergeStrArr(parsed.toolsIdentified, baseline.toolsIdentified),
      commandsIdentified: mergeStrArr(parsed.commandsIdentified, baseline.commandsIdentified),
      scriptsIdentified: mergeStrArr(parsed.scriptsIdentified, baseline.scriptsIdentified),
      importantParameters: mergeStrArr(parsed.importantParameters, baseline.importantParameters),
      prerequisites: mergeStrArr(parsed.prerequisites, baseline.prerequisites),
      procedures: mergeStrArr(parsed.procedures, baseline.procedures),
      practicalTips: mergeStrArr(parsed.practicalTips, baseline.practicalTips),
      warnings: mergeStrArr(parsed.warnings, baseline.warnings),
      importantDates: mergeStrArr(parsed.importantDates, baseline.importantDates),
      dependencies: mergeStrArr(parsed.dependencies, baseline.dependencies),
      usedLiveNemotron: true,
    };
  } catch {
    return baseline;
  }
}
