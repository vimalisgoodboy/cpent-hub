import crypto from 'node:crypto';
import type {
  EcCouncilNote,
  EcCouncilWorkingMode,
  PracticalStepItem,
  PracticalTaskAnalysis,
  PracticalTaskRecord,
  SourceClassification,
  SubmittedLabResult,
} from '../../src/types/eccouncil.ts';
import type { KnowledgeMemoryRecord } from '../../src/types/memory.ts';
import { getNvidiaApiKey } from '../config.ts';
import { listMemoryRecords } from '../memory/fileStore.ts';
import { fetchUserFirestoreKnowledge } from '../memory/firestoreRest.ts';
import { hybridSearchKnowledge } from '../memory/vectorSearch.ts';
import { requestNemotronCompletion } from '../nvidiaClient.ts';
import { detectCategoriesInText, detectToolsInText } from './extractor.ts';
import { searchEcCouncilKnowledgeBase, type RagSearchResults } from './rag.ts';
import type { EcCouncilPersistedData } from './store.ts';

function extractMissingInfo(taskDescription: string, targetDescription: string): string[] {
  const combined = `${taskDescription} ${targetDescription}`.trim();
  const missing: string[] = [];

  const hasIpOrHost = /\b(?:\d{1,3}\.){3}\d{1,3}\b|https?:\/\/\S+|<TARGET/i.test(combined);
  if (!hasIpOrHost) {
    missing.push('Target IP address, hostname, or URL (use <TARGET_HOST> placeholder)');
  }
  if (!/\bport|tcp|udp|:\d{2,5}\b/i.test(combined)) {
    missing.push('Confirmed open ports or target service versions');
  }
  if (!/\buser|cred|token|scope|unauthenticated|authenticated\b/i.test(combined)) {
    missing.push('Authentication context or initial privilege level');
  }
  return missing;
}

function buildResourceGroundedSteps(params: {
  rag: RagSearchResults;
  mode: EcCouncilWorkingMode;
  hasMatch: boolean;
}): PracticalStepItem[] {
  if (!params.hasMatch) {
    return [
      {
        stepNumber: 1,
        objective: 'Upload or index relevant technical documentation or scripts for this topic',
        toolOrCommand: 'Review Knowledge Base or Files before running external techniques',
        whyNeeded:
          'No directly relevant methodology or script was found in your uploaded files or saved knowledge base.',
        requiredParameters: ['Technical guide, lab manual, or script covering this technique'],
        expectedOutput: 'Indexed methodology or script with page reference in Files or Methodologies.',
        interpretation:
          'Once uploaded, Nemotron AI Workspace cites exact filenames and page numbers.',
        ifItFails:
          'If general penetration-testing reasoning is required without local files, review [EXTERNAL KNOWLEDGE] guidance carefully.',
        nextStep: 'Upload relevant documentation or script and re-run analysis.',
        classification: '[UNVERIFIED]',
      },
    ];
  }

  const topMethodology = params.rag.methodologies[0];
  const topScript = params.rag.scripts[0];
  const steps: PracticalStepItem[] = [];

  if (topScript) {
    steps.push({
      stepNumber: steps.length + 1,
      objective: `Review and prepare existing uploaded script: ${topScript.filename}`,
      toolOrCommand: `${topScript.language === 'Python' ? 'python3' : topScript.language === 'Bash' ? 'bash' : topScript.language} ${topScript.filename} ${topScript.inputParameters.map((p) => `<${p.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}>`).join(' ')}`.trim(),
      whyNeeded: `Existing script in your Scripts & Commands library already implements: ${topScript.purpose}`,
      requiredParameters: topScript.inputParameters,
      expectedOutput: topScript.expectedOutput,
      interpretation:
        'Verify stdout/exit status against expected lab output before advancing.',
      ifItFails:
        topScript.potentialErrors[0] ||
        'Inspect stderr output, check dependencies, and submit the error for troubleshooting.',
      nextStep: 'Submit command output to verify findings before running follow-up commands.',
      classification: '[UPLOADED RESOURCE]',
      sourceReference: `${topScript.sourceFilename} (${topScript.pageReference})`,
    });
  }

  if (topMethodology) {
    const sourceSteps = topMethodology.steps.slice(0, params.mode === 'learning' ? 3 : 6);
    sourceSteps.forEach((stepText, idx) => {
      const matchingCmd =
        topMethodology.requiredCommands[idx] ||
        params.rag.commands[idx]?.command ||
        stepText;

      steps.push({
        stepNumber: steps.length + 1,
        objective: stepText,
        toolOrCommand: matchingCmd,
        whyNeeded: topMethodology.objective,
        requiredParameters: ['<TARGET_HOST>', ...topMethodology.prerequisites.slice(0, 2)],
        expectedOutput: topMethodology.expectedOutput,
        interpretation: topMethodology.interpretation,
        ifItFails:
          topMethodology.troubleshooting[0] ||
          'Capture exact terminal output/error and submit it for troubleshooting.',
        nextStep:
          idx === sourceSteps.length - 1
            ? topMethodology.nextSteps[0] || 'Verify objective completion using captured evidence.'
            : 'Wait for output verification before moving to the next step.',
        classification: '[UPLOADED RESOURCE]',
        sourceReference: `${topMethodology.sourceFilename}, ${topMethodology.pageReference}`,
      });
    });
  } else {
    params.rag.commands.slice(0, 4).forEach((cmd) => {
      steps.push({
        stepNumber: steps.length + 1,
        objective: cmd.description,
        toolOrCommand: cmd.command,
        whyNeeded: `Documented in ${cmd.filename} (${cmd.sectionHeading}).`,
        requiredParameters: ['Replace any target placeholders with authorized scope parameters'],
        expectedOutput: 'Tool output matching the documented scenario.',
        interpretation: 'Review returned hosts, ports, paths, or error indicators.',
        ifItFails: 'Submit exact command output and error message for troubleshooting.',
        nextStep: 'Confirm evidence before proceeding.',
        classification: '[RESOURCE-BASED PROCEDURE]',
        sourceReference: `${cmd.filename}, Page ${cmd.pageNumber}`,
      });
    });
  }

  if (steps.length === 0 && params.rag.chunks[0]) {
    const topChunk = params.rag.chunks[0];
    steps.push({
      stepNumber: 1,
      objective: `Follow guidance in ${topChunk.sectionHeading}`,
      toolOrCommand: 'Review referenced passage before running commands in your authorized environment.',
      whyNeeded: topChunk.text.slice(0, 220),
      requiredParameters: ['Authorized target parameters'],
      expectedOutput: 'Confirmed baseline observation from target.',
      interpretation: 'Compare actual target response with documented behavior.',
      ifItFails: 'Submit target response or error output for troubleshooting.',
      nextStep: 'Proceed once baseline evidence is captured.',
      classification: '[UPLOADED RESOURCE]',
      sourceReference: `${topChunk.filename}, Page ${topChunk.pageNumber}`,
    });
  }

  return steps;
}

function buildDeterministicAnalysis(params: {
  taskDescription: string;
  targetDescription: string;
  mode: EcCouncilWorkingMode;
  rag: RagSearchResults;
  matchedMemories: Array<KnowledgeMemoryRecord & { score: number }>;
  aiNotice?: string;
}): PracticalTaskAnalysis {
  const combinedText = `${params.taskDescription}\n${params.targetDescription}`;
  const detectedCategories = detectCategoriesInText(combinedText);
  const detectedTools = detectToolsInText(combinedText);

  const topMethodology = params.rag.methodologies[0];
  const topScript = params.rag.scripts[0];
  const topPrevTask = params.rag.previousTasks[0];
  const topMemory = params.matchedMemories[0];
  const hasAnyMatch = params.rag.hasDirectMatch || params.matchedMemories.length > 0;

  const primaryStage =
    topMethodology?.category ||
    detectedCategories[0] ||
    (params.rag.chunks[0]?.categories[0] ?? 'Penetration Testing Assessment');

  const classificationsUsed: SourceClassification[] = [];
  if (params.rag.hasDirectMatch) {
    classificationsUsed.push('[UPLOADED RESOURCE]', '[RESOURCE-BASED PROCEDURE]');
  }
  if (topPrevTask || topMemory) {
    classificationsUsed.push('[SAVED METHODOLOGY]');
  }
  if (!hasAnyMatch) {
    classificationsUsed.push('[UNVERIFIED]');
  }

  let steps = buildResourceGroundedSteps({
    rag: params.rag,
    mode: params.mode,
    hasMatch: params.rag.hasDirectMatch,
  });

  if (!params.rag.hasDirectMatch && topMemory) {
    steps = [
      {
        stepNumber: 1,
        objective: `Apply saved knowledge entry: ${topMemory.title}`,
        toolOrCommand:
          topMemory.analysis.commandsIdentified[0] ||
          topMemory.analysis.procedures[0] ||
          `Review saved entry (${topMemory.originalFilePath})`,
        whyNeeded: `${topMemory.verificationLabel} — ${topMemory.analysis.aiSummary}`,
        requiredParameters:
          topMemory.analysis.importantParameters.length > 0
            ? topMemory.analysis.importantParameters
            : ['<TARGET_HOST>'],
        expectedOutput:
          'Verify outcome against your saved record before advancing.',
        interpretation:
          topMemory.verificationLabel === '[USER-CONFIRMED RESULT]'
            ? 'Previously confirmed working approach in your lab history.'
            : 'Saved knowledge record; validate against live target output.',
        ifItFails:
          topMemory.analysis.warnings[0] ||
          'Submit actual terminal error for troubleshooting.',
        nextStep: 'Confirm evidence and record outcome.',
        classification: '[SAVED METHODOLOGY]',
        sourceReference: topMemory.originalFilePath,
      },
    ];
  }

  const noMatchNotice = hasAnyMatch
    ? undefined
    : 'No directly relevant methodology or script was found in your uploaded files or knowledge base.';

  return {
    taskUnderstanding: {
      mainObjective: params.taskDescription.trim().slice(0, 320),
      targetOrEnvironment:
        params.targetDescription.trim() || 'Not explicitly specified (use authorized scope only)',
      availableInformation: [
        ...(detectedTools.length > 0 ? [`Mentioned tools/signals: ${detectedTools.join(', ')}`] : []),
        ...(params.targetDescription.trim() ? [params.targetDescription.trim()] : []),
      ],
      knownConstraints: [
        'Authorized penetration-testing / lab scope only',
        'Commands are never auto-executed without explicit user review',
      ],
      expectedOutcome:
        topMethodology?.expectedOutput ||
        'Verifiable evidence from authorized target output confirming objective completion.',
      missingInformation: extractMissingInfo(params.taskDescription, params.targetDescription),
    },
    workflowStage: {
      stage: primaryStage,
      relationshipToMethodology: topMethodology
        ? `Aligns with "${topMethodology.name}" (${topMethodology.sourceFilename}, ${topMethodology.pageReference}).`
        : topMemory
          ? `Grounded in saved knowledge "${topMemory.title}" (${topMemory.originalFilePath}).`
          : 'Categorized from task keywords; upload a matching methodology or technical guide for tighter phase mapping.',
    },
    resourceMatchSummary: {
      hasDirectMatch: hasAnyMatch,
      noMatchNotice,
      matchedResourceFiles: params.rag.chunks.slice(0, 5).map((c) => ({
        resourceId: c.resourceId,
        filename: c.filename,
        pageReference: `Page ${c.pageNumber}`,
        sectionHeading: c.sectionHeading,
        excerpt: c.text.slice(0, 260),
        score: c.score,
      })),
      matchedMethodologies: params.rag.methodologies.map((m) => ({
        id: m.id,
        name: m.name,
        sourceFilename: m.sourceFilename,
        pageReference: m.pageReference,
      })),
      matchedScripts: params.rag.scripts.map((s) => ({
        id: s.id,
        filename: s.filename,
        language: s.language,
        relevanceReason: s.purpose,
        sourceFilename: s.sourceFilename,
        pageReference: s.pageReference,
        requiredParameters: s.inputParameters,
        howItFits: `Reusable ${s.language} script covering ${s.labContext}.`,
        expectedOutput: s.expectedOutput,
        nextAction: 'Inspect script review card and run manually in authorized lab with target parameters.',
      })),
      matchedPreviousTasks: params.rag.previousTasks.map((t) => ({
        id: t.id,
        title: t.title,
        outcome: t.finalOutcome || t.status,
        methodologySelected: t.analysis.approach.recommendedMethodologyName,
      })),
      matchedMemories: params.matchedMemories.slice(0, 5).map((m) => ({
        id: m.id,
        title: m.title,
        category: m.category,
        verificationLabel: m.verificationLabel,
        sourceFilePath: m.originalFilePath,
        excerpt: m.originalText.slice(0, 260),
        score: m.score,
      })),
    },
    approach: {
      recommendedMethodologyName:
        topMethodology?.name ||
        (topMemory
          ? `Knowledge-Grounded: ${topMemory.title}`
          : params.rag.hasDirectMatch
            ? `Resource-Derived ${primaryStage}`
            : 'No Matching Methodology Found in Local Files'),
      whyRelevant: topMethodology
        ? `${topMethodology.applicableSituation} Source: ${topMethodology.sourceFilename} (${topMethodology.pageReference}).`
        : topMemory
          ? `Retrieved from Knowledge Base "${topMemory.title}" [${topMemory.verificationLabel}] (${topMemory.originalFilePath}).`
          : params.rag.hasDirectMatch
            ? `Supported by uploaded passages in ${params.rag.chunks[0]?.filename || 'Files'}.`
            : 'No directly relevant methodology or script was found in your uploaded files.',
      checkFirst: topMethodology
        ? topMethodology.prerequisites
        : topMemory?.analysis.prerequisites.length
          ? topMemory.analysis.prerequisites
          : ['Confirm target reachability and authorized scope', 'Check uploaded Files & Knowledge Base coverage'],
      prerequisites:
        topMethodology?.prerequisites ||
        topMemory?.analysis.prerequisites ||
        ['Authorized target access'],
      documentedTools: Array.from(
        new Set([
          ...(topMethodology?.requiredTools || []),
          ...params.rag.chunks.flatMap((c) => c.tools),
          ...params.matchedMemories.flatMap((m) => m.analysis.toolsIdentified),
        ]),
      ).slice(0, 10),
      reusableScriptFilename: topScript ? topScript.filename : null,
      classification: params.rag.hasDirectMatch
        ? '[UPLOADED RESOURCE]'
        : topMemory
          ? '[SAVED METHODOLOGY]'
          : '[UNVERIFIED]',
    },
    steps,
    verificationChecklist: [
      'Confirm command output directly demonstrates the requested objective without assumptions.',
      'Record exact command, stdout/stderr, and cited source file/page in task notes.',
      ...(topMethodology?.expectedObservations || []),
    ],
    classificationsUsed,
    usedLiveNemotron: false,
    aiNotice: params.aiNotice,
  };
}

export async function analyzePracticalTask(params: {
  taskDescription: string;
  targetDescription: string;
  mode: EcCouncilWorkingMode;
  attachedText?: string;
  attachedFilename?: string;
  model: string;
  storeData: EcCouncilPersistedData;
  idToken?: string | null;
}): Promise<PracticalTaskAnalysis> {
  const combinedQuery = [
    params.taskDescription,
    params.targetDescription,
    params.attachedText ? params.attachedText.slice(0, 1200) : '',
  ]
    .filter(Boolean)
    .join('\n');

  const rag = searchEcCouncilKnowledgeBase({
    query: combinedQuery,
    chunks: params.storeData.chunks,
    methodologies: params.storeData.methodologies,
    scripts: params.storeData.scripts,
    commands: params.storeData.commands,
    tasks: params.storeData.tasks,
  });

  const [localMemories, cloudData] = await Promise.all([
    listMemoryRecords(),
    params.idToken
      ? fetchUserFirestoreKnowledge(params.idToken)
      : Promise.resolve({ memories: [], chunks: [] }),
  ]);

  const byId = new Map(localMemories.map((m) => [m.id, m]));
  for (const m of cloudData.memories) {
    byId.set(m.id, m);
  }
  const allMemories = Array.from(byId.values());

  const hybridHits = hybridSearchKnowledge({
    query: combinedQuery,
    memories: allMemories,
    memoryChunks: cloudData.chunks,
    limit: 6,
  });

  const matchedMemories = hybridHits
    .filter((h): h is typeof h & { record: KnowledgeMemoryRecord } => Boolean(h.record))
    .map((h) => ({ ...h.record, score: h.score }))
    .slice(0, 5);

  const apiKey = getNvidiaApiKey();
  if (!apiKey) {
    return buildDeterministicAnalysis({
      taskDescription: params.taskDescription,
      targetDescription: params.targetDescription,
      mode: params.mode,
      rag,
      matchedMemories,
      aiNotice:
        'Resource retrieval (RAG), permanent memory lookup, methodology matching, and script lookup ran locally. Set NVIDIA_API_KEY on the backend server to enable live Nemotron reasoning synthesis.',
    });
  }

  const contextBlock = [
    '=== RETRIEVED PERMANENT MEMORIES (CROSS-CONVERSATION) ===',
    matchedMemories.length > 0
      ? matchedMemories
          .map(
            (m, i) =>
              `[Memory ${i + 1}] Title: ${m.title} | Status: ${m.verificationLabel} | Category: ${m.category} | File: ${m.originalFilePath}\nOriginal Entry:\n${m.originalText.slice(0, 1000)}`,
          )
          .join('\n---\n')
      : 'NO MATCHING PERMANENT MEMORIES FOUND.',
    '',
    '=== RETRIEVED UPLOADED RESOURCES ===',
    rag.chunks.length > 0
      ? rag.chunks
          .map(
            (c, i) =>
              `[Doc ${i + 1}] File: ${c.filename} | Page: ${c.pageNumber} | Section: ${c.sectionHeading}\n${c.text}`,
          )
          .join('\n---\n')
      : 'NO MATCHING RESOURCE PASSAGES FOUND.',
    '',
    '=== MATCHED METHODOLOGIES ===',
    rag.methodologies.length > 0
      ? rag.methodologies
          .map(
            (m) =>
              `- ${m.name} (${m.sourceFilename}, ${m.pageReference}) | Tools: ${m.requiredTools.join(', ')} | Steps: ${m.steps.join(' -> ')}`,
          )
          .join('\n')
      : 'NONE.',
    '',
    '=== MATCHED UPLOADED SCRIPTS (REUSE FIRST BEFORE WRITING NEW SCRIPTS) ===',
    rag.scripts.length > 0
      ? rag.scripts
          .map(
            (s) =>
              `- Script: ${s.filename} (${s.language}) | Purpose: ${s.purpose} | Params: ${s.inputParameters.join(', ')} | Source: ${s.sourceFilename} (${s.pageReference})\nCode preview:\n${s.originalContent.slice(0, 1400)}`,
          )
          .join('\n---\n')
      : 'NONE.',
    '',
    '=== SIMILAR PREVIOUS PRACTICAL TASKS ===',
    rag.previousTasks.length > 0
      ? rag.previousTasks
          .map(
            (t) =>
              `- Task: ${t.title} | Methodology: ${t.analysis.approach.recommendedMethodologyName} | Outcome: ${t.finalOutcome || t.status}`,
          )
          .join('\n')
      : 'NONE.',
  ].join('\n');

  const modeInstruction =
    params.mode === 'learning'
      ? 'Working Mode: LEARN MODE. Explain the underlying concepts, methodology, tools, and uploaded scripts clearly with concrete examples.'
      : params.mode === 'guided_lab'
        ? 'Working Mode: GUIDED MODE. Provide Step 1 clearly with objective, exact command, and expected output, and wait for the user to submit output before advancing to Step 2.'
        : 'Working Mode: COMPLETE PROCEDURE MODE. Provide the complete ordered procedure, commands with <PLACEHOLDER> tokens, expected output, verification, and troubleshooting.';

  const systemPrompt = [
    'You are Nemotron AI Workspace, a practical penetration-testing workbench assistant for authorized labs and assessments.',
    'STRICT RESOURCE-FIRST POLICY:',
    '1. Prioritize the retrieved uploaded documents, saved knowledge entries, and previously uploaded scripts/methodologies.',
    '2. If a supplied script matches, recommend reusing that exact filename and explain its parameters rather than inventing a new script.',
    '3. Never fabricate filenames, page numbers, IPs, hostnames, usernames, passwords, or tokens. Use <PLACEHOLDER> tokens.',
    '4. If no relevant material exists in the retrieved resources, explicitly state: "No directly relevant methodology or script was found in your uploaded resources."',
    '5. Tag claims clearly with: [UPLOADED RESOURCE], [SAVED METHODOLOGY], [RESOURCE-BASED PROCEDURE], [AI ANALYSIS], [EXTERNAL KNOWLEDGE], [UNVERIFIED].',
    '6. Never execute commands automatically and never assume a command succeeded without submitted output.',
  ].join('\n');

  const userPrompt = [
    modeInstruction,
    '',
    `TASK: ${params.taskDescription}`,
    `TARGET / ENVIRONMENT: ${params.targetDescription || 'Not specified'}`,
    params.attachedFilename
      ? `ATTACHED ARTIFACT (${params.attachedFilename}):\n${(params.attachedText || '').slice(0, 2000)}`
      : '',
    '',
    contextBlock,
    '',
    'Respond with a clear, structured penetration-testing analysis covering Task Understanding, Resource Search Findings, Recommended Approach (including reusable script check), Practical Ordered Steps, Verification, and Troubleshooting.',
  ]
    .filter(Boolean)
    .join('\n');

  const base = buildDeterministicAnalysis({
    taskDescription: params.taskDescription,
    targetDescription: params.targetDescription,
    mode: params.mode,
    rag,
    matchedMemories,
  });

  try {
    const completion = await requestNemotronCompletion({
      model: params.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
      maxTokens: 1600,
    });

    const usedTags = Array.from(
      new Set([
        ...base.classificationsUsed,
        '[AI ANALYSIS]' as SourceClassification,
        ...(!rag.hasDirectMatch ? (['[EXTERNAL KNOWLEDGE]'] as SourceClassification[]) : []),
      ]),
    );

    return {
      ...base,
      classificationsUsed: usedTags,
      usedLiveNemotron: true,
      rawAiNarrative: completion.content,
    };
  } catch (err) {
    return {
      ...base,
      usedLiveNemotron: false,
      aiNotice:
        err instanceof Error
          ? `Nemotron API unavailable (${err.message}). Showing verified local RAG analysis.`
          : 'Nemotron API unavailable. Showing verified local RAG analysis.',
    };
  }
}

export async function analyzeSubmittedResult(params: {
  task: PracticalTaskRecord;
  rawOutput: string;
  outputType: SubmittedLabResult['outputType'];
  attachmentFilename?: string;
  model: string;
  storeData: EcCouncilPersistedData;
}): Promise<SubmittedLabResult> {
  const raw = params.rawOutput.trim();
  const rag = searchEcCouncilKnowledgeBase({
    query: `${params.task.taskDescription} ${raw}`,
    chunks: params.storeData.chunks,
    methodologies: params.storeData.methodologies,
    scripts: params.storeData.scripts,
    commands: params.storeData.commands,
    tasks: params.storeData.tasks,
  });

  const errorLineMatch = raw
    .split('\n')
    .find((line) =>
      /\b(error|failed|denied|refused|timeout|timed out|exception|traceback|not found|unauthorized|forbidden|invalid)\b/i.test(
        line,
      ),
    );

  const hasErrorSignal = Boolean(errorLineMatch) || params.outputType === 'error_message';
  const hasSuccessSignal =
    !hasErrorSignal &&
    /\b(open|200 ok|listening|found|success|uid=0|root|authenticated|pwned|valid|completed)\b/i.test(
      raw,
    );

  const topResourceRef = rag.chunks[0]
    ? `${rag.chunks[0].filename}, Page ${rag.chunks[0].pageNumber}`
    : rag.methodologies[0]
      ? `${rag.methodologies[0].sourceFilename}, ${rag.methodologies[0].pageReference}`
      : undefined;

  const matchedTroubleshooting = rag.methodologies[0]?.troubleshooting[0];

  const defaultResult: SubmittedLabResult = {
    id: `res-${crypto.randomUUID().slice(0, 8)}`,
    submittedAt: new Date().toISOString(),
    outputType: params.outputType,
    rawOutput: raw,
    attachmentFilename: params.attachmentFilename,
    analysisSummary: hasErrorSignal
      ? `Detected error/failure indicator in submitted output: "${errorLineMatch || raw.slice(0, 140)}".`
      : hasSuccessSignal
        ? 'Submitted output shows positive service/execution indicators; review evidence carefully before confirming objective completion.'
        : 'Output recorded and analyzed. Confirm whether returned data satisfies the step objective.',
    succeededItems: hasSuccessSignal
      ? ['Command executed and returned target response indicators without fatal error strings.']
      : [],
    failedItems: hasErrorSignal
      ? [errorLineMatch || 'Error or unexpected failure observed in output.']
      : [],
    whatOutputIndicates: hasErrorSignal
      ? 'Target rejected the request, timed out, lacked permissions, or encountered a runtime/syntax dependency issue.'
      : 'Review extracted lines against the expected output defined in the current step.',
    objectiveAchieved: hasSuccessSignal && !hasErrorSignal,
    troubleshootingFix: hasErrorSignal
      ? {
          identifiedError: errorLineMatch || raw.slice(0, 180),
          possibleCauses: [
            'Target port/service unreachable or filtered by lab firewall',
            'Missing required script parameters, permissions, or runtime module',
          ],
          recommendedFix:
            matchedTroubleshooting ||
            (rag.chunks[0]
              ? `Check documented procedure in ${rag.chunks[0].filename} (Page ${rag.chunks[0].pageNumber}): ${rag.chunks[0].text.slice(0, 220)}`
              : 'Verify network reachability, script arguments, and required lab permissions before retrying.'),
          whyAppropriate: topResourceRef
            ? `Grounded in uploaded resource (${topResourceRef}) and matched against submitted stderr/output.`
            : 'Addresses the exact failure mode shown in the submitted output without guessing unverified commands.',
          verificationProcedure:
            'Re-run the corrected step in your authorized lab and submit the new terminal output here to confirm resolution.',
          sourceReference: topResourceRef,
        }
      : undefined,
    nextRecommendedStep: hasErrorSignal
      ? 'Apply the troubleshooting fix above and re-submit the resulting output.'
      : params.task.mode === 'guided_lab' &&
          params.task.guidedStepIndex + 1 < params.task.analysis.steps.length
        ? `Proceed to Step ${params.task.guidedStepIndex + 2}: ${params.task.analysis.steps[params.task.guidedStepIndex + 1].objective}`
        : 'Review verification checklist and save task notes if objective evidence is complete.',
    classifications: topResourceRef
      ? ['[UPLOADED RESOURCE]', '[RESOURCE-BASED PROCEDURE]']
      : ['[UNVERIFIED]'],
  };

  const apiKey = getNvidiaApiKey();
  if (!apiKey) {
    return defaultResult;
  }

  try {
    const completion = await requestNemotronCompletion({
      model: params.model,
      messages: [
        {
          role: 'system',
          content:
            'You are a cybersecurity lab result analyst. Analyze the ACTUAL submitted terminal output or error strictly based on evidence. Never assume prior commands succeeded. Cite retrieved technical resources if provided.',
        },
        {
          role: 'user',
          content: [
            `TASK OBJECTIVE: ${params.task.taskDescription}`,
            `SUBMITTED OUTPUT (${params.outputType}):\n${raw.slice(0, 4000)}`,
            rag.chunks.length > 0
              ? `RELEVANT RESOURCES:\n${rag.chunks
                  .slice(0, 3)
                  .map((c) => `[${c.filename}, p.${c.pageNumber}] ${c.text}`)
                  .join('\n')}`
              : 'No directly matching resource troubleshooting section found.',
            'Summarize: 1) What succeeded, 2) What failed, 3) What the output indicates, 4) Whether objective is achieved, 5) Recommended next step or troubleshooting fix.',
          ].join('\n\n'),
        },
      ],
      temperature: 0.2,
      maxTokens: 900,
    });

    return {
      ...defaultResult,
      analysisSummary: completion.content,
      classifications: Array.from(
        new Set([...defaultResult.classifications, '[AI ANALYSIS]' as SourceClassification]),
      ),
    };
  } catch {
    return defaultResult;
  }
}

export function buildStructuredNote(params: {
  task: PracticalTaskRecord;
  lessonsLearned?: string;
}): EcCouncilNote {
  const { task } = params;
  const toolsUsed = Array.from(
    new Set([
      ...task.analysis.approach.documentedTools,
      ...detectToolsInText(task.taskDescription),
    ]),
  );
  const scriptsReferenced = task.analysis.resourceMatchSummary.matchedScripts.map(
    (s) => `${s.filename} (${s.sourceFilename}, ${s.pageReference})`,
  );
  const commandsUsed = task.analysis.steps.map((s) => s.toolOrCommand);
  const results = task.submittedResults.map(
    (r) => `[${r.outputType}] ${r.analysisSummary}`,
  );
  const errorsAndSolutions = task.submittedResults
    .filter((r) => r.troubleshootingFix)
    .map(
      (r) =>
        `Error: ${r.troubleshootingFix!.identifiedError} -> Fix: ${r.troubleshootingFix!.recommendedFix}`,
    );
  const sourceReferences = Array.from(
    new Set([
      ...task.analysis.resourceMatchSummary.matchedResourceFiles.map(
        (f) => `${f.filename} (${f.pageReference})`,
      ),
      ...task.analysis.resourceMatchSummary.matchedMethodologies.map(
        (m) => `${m.name} — ${m.sourceFilename} (${m.pageReference})`,
      ),
    ]),
  );
  const verification =
    task.submittedResults.some((r) => r.objectiveAchieved)
      ? 'Verified via submitted lab output showing objective achievement.'
      : 'Pending final submitted lab verification evidence.';

  const lessons =
    params.lessonsLearned?.trim() ||
    'Always validate documented steps against live target responses before advancing.';

  const markdownContent = [
    `# Technical Lab Report Note: ${task.title}`,
    '',
    `- **Created:** ${new Date().toISOString()}`,
    `- **Working Mode:** ${task.mode}`,
    `- **Status:** ${task.status}`,
    '',
    `## Task Objective`,
    task.analysis.taskUnderstanding.mainObjective,
    '',
    `## Environment`,
    task.analysis.taskUnderstanding.targetOrEnvironment,
    '',
    `## Methodology`,
    `${task.analysis.approach.recommendedMethodologyName} — ${task.analysis.approach.whyRelevant}`,
    '',
    `## Tools Used`,
    toolsUsed.length > 0 ? toolsUsed.map((t) => `- ${t}`).join('\n') : '- None recorded',
    '',
    `## Scripts Referenced`,
    scriptsReferenced.length > 0
      ? scriptsReferenced.map((s) => `- ${s}`).join('\n')
      : '- None referenced',
    '',
    `## Commands Used`,
    commandsUsed.length > 0
      ? commandsUsed.map((c) => `- \`${c}\``).join('\n')
      : '- None recorded',
    '',
    `## Results`,
    results.length > 0 ? results.map((r) => `- ${r}`).join('\n') : '- No results submitted yet',
    '',
    `## Errors and Solutions`,
    errorsAndSolutions.length > 0
      ? errorsAndSolutions.map((e) => `- ${e}`).join('\n')
      : '- No errors encountered',
    '',
    `## Verification`,
    verification,
    '',
    `## Source References`,
    sourceReferences.length > 0
      ? sourceReferences.map((s) => `- ${s}`).join('\n')
      : '- No matching uploaded document cited',
    '',
    `## Lessons Learned`,
    lessons,
  ].join('\n');

  return {
    id: `note-${crypto.randomUUID().slice(0, 8)}`,
    taskId: task.id,
    title: task.title,
    taskObjective: task.analysis.taskUnderstanding.mainObjective,
    environment: task.analysis.taskUnderstanding.targetOrEnvironment,
    methodology: task.analysis.approach.recommendedMethodologyName,
    toolsUsed,
    scriptsReferenced,
    commandsUsed,
    results,
    errorsAndSolutions,
    verification,
    sourceReferences,
    lessonsLearned: lessons,
    markdownContent,
    createdAt: new Date().toISOString(),
  };
}
