import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import type {
  EcCouncilWorkspaceSnapshot,
  EcCouncilWorkingMode,
  PracticalTaskRecord,
  SubmittedLabResult,
} from '../../src/types/eccouncil.ts';
import { getNvidiaApiKey } from '../config.ts';
import { extractBearerIdToken } from '../memory/firestoreRest.ts';
import { requestNemotronCompletion } from '../nvidiaClient.ts';
import { getWorkspaceData } from '../store.ts';
import {
  analyzePracticalTask,
  analyzeSubmittedResult,
  buildStructuredNote,
} from '../eccouncil/analyzer.ts';
import { buildResourceRecord } from '../eccouncil/extractor.ts';
import { parseUploadedResource } from '../eccouncil/parser.ts';
import {
  buildChunksForResource,
  searchEcCouncilKnowledgeBase,
} from '../eccouncil/rag.ts';
import {
  deleteEcCouncilResource,
  deletePracticalTask,
  getEcCouncilData,
  saveEcCouncilNote,
  saveIngestedResource,
  savePracticalTask,
  updatePracticalTask,
} from '../eccouncil/store.ts';

export const eccouncilRouter = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 10,
  },
});

const VALID_MODES = new Set<EcCouncilWorkingMode>([
  'learning',
  'guided_lab',
  'complete_procedure',
]);

eccouncilRouter.get('/workspace', async (_req, res) => {
  const [ecData, mainData] = await Promise.all([
    getEcCouncilData(),
    getWorkspaceData(),
  ]);

  const snapshot: EcCouncilWorkspaceSnapshot = {
    resources: ecData.resources,
    methodologies: ecData.methodologies,
    scripts: ecData.scripts,
    commands: ecData.commands,
    tasks: ecData.tasks,
    notes: ecData.notes,
    chunkCount: ecData.chunks.length,
    nvidiaConfigured: Boolean(getNvidiaApiKey()),
    activeModel: mainData.settings.selectedModel,
  };

  res.json(snapshot);
});

eccouncilRouter.post('/resources/upload', upload.array('files', 10), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) || [];
  if (files.length === 0) {
    res.status(400).json({ error: 'Select at least one file to upload.' });
    return;
  }

  const description =
    typeof req.body?.description === 'string'
      ? req.body.description.slice(0, 500)
      : undefined;

  const ingestedResults = [];

  for (const file of files) {
    const resourceId = `res-${crypto.randomUUID().slice(0, 8)}`;
    const parsed = await parseUploadedResource({
      filename: file.originalname,
      mimeType: file.mimetype,
      buffer: file.buffer,
    });

    const bundle = buildResourceRecord({
      resourceId,
      parsed,
      sizeBytes: file.size,
      mimeType: file.mimetype,
      description,
    });

    const chunks = buildChunksForResource(bundle.resource);

    await saveIngestedResource({
      ...bundle,
      chunks,
    });

    ingestedResults.push({
      resource: bundle.resource,
      chunksIndexed: chunks.length,
      methodologiesExtracted: bundle.methodologies.length,
      scriptsExtracted: bundle.scripts.length,
      commandsExtracted: bundle.commands.length,
    });
  }

  res.status(201).json({ results: ingestedResults });
});

eccouncilRouter.post('/resources/text', async (req, res) => {
  const body = req.body as {
    filename?: unknown;
    content?: unknown;
    description?: unknown;
  };

  if (typeof body?.content !== 'string' || !body.content.trim()) {
    res.status(400).json({ error: 'Resource content cannot be empty.' });
    return;
  }

  const filename =
    typeof body.filename === 'string' && body.filename.trim()
      ? body.filename.trim().slice(0, 140)
      : `lab-note-${Date.now()}.md`;

  const description =
    typeof body.description === 'string' ? body.description.slice(0, 500) : undefined;

  const resourceId = `res-${crypto.randomUUID().slice(0, 8)}`;
  const buffer = Buffer.from(body.content, 'utf8');
  const parsed = await parseUploadedResource({
    filename,
    mimeType: 'text/plain',
    buffer,
  });

  const bundle = buildResourceRecord({
    resourceId,
    parsed,
    sizeBytes: buffer.length,
    mimeType: 'text/plain',
    description,
  });

  const chunks = buildChunksForResource(bundle.resource);
  await saveIngestedResource({
    ...bundle,
    chunks,
  });

  res.status(201).json({
    resource: bundle.resource,
    chunksIndexed: chunks.length,
    methodologiesExtracted: bundle.methodologies.length,
    scriptsExtracted: bundle.scripts.length,
    commandsExtracted: bundle.commands.length,
  });
});

eccouncilRouter.delete('/resources/:id', async (req, res) => {
  const deleted = await deleteEcCouncilResource(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Resource not found.' });
    return;
  }
  res.json({ deleted: true });
});

eccouncilRouter.post('/scripts/:id/explain', async (req, res) => {
  const [ecData, mainData] = await Promise.all([
    getEcCouncilData(),
    getWorkspaceData(),
  ]);
  const script = ecData.scripts.find((s) => s.id === req.params.id);
  if (!script) {
    res.status(404).json({ error: 'Script not found.' });
    return;
  }

  const apiKey = getNvidiaApiKey();
  if (!apiKey) {
    res.json({
      script,
      usedLiveNemotron: false,
      explanation: [
        `[UPLOADED RESOURCE] Script: ${script.filename} (${script.language})`,
        `Purpose: ${script.purpose}`,
        `What It Does: ${script.whatItDoes}`,
        `Input Parameters: ${script.inputParameters.join('; ')}`,
        `Dependencies: ${script.dependencies.join(', ') || 'Standard library'}`,
        `Required Permissions: ${script.requiredPermissions}`,
        `Expected Output: ${script.expectedOutput}`,
        `Potential Risks: ${script.potentialRisks.join('; ')}`,
      ].join('\n'),
    });
    return;
  }

  try {
    const completion = await requestNemotronCompletion({
      model: mainData.settings.selectedModel,
      messages: [
        {
          role: 'system',
          content:
            'Explain this uploaded penetration-testing script accurately based strictly on its source code. Cover purpose, parameters, dependencies, required permissions, expected output, network interactions, and safety risks. Never execute or modify the original script.',
        },
        {
          role: 'user',
          content: `Filename: ${script.filename}\nLanguage: ${script.language}\n\nCode:\n${script.originalContent.slice(0, 6000)}`,
        },
      ],
      temperature: 0.2,
      maxTokens: 1000,
    });

    res.json({
      script,
      usedLiveNemotron: true,
      explanation: completion.content,
    });
  } catch {
    res.json({
      script,
      usedLiveNemotron: false,
      explanation: [
        `[UPLOADED RESOURCE] Script: ${script.filename} (${script.language})`,
        `Purpose: ${script.purpose}`,
        `Input Parameters: ${script.inputParameters.join('; ')}`,
        `Expected Output: ${script.expectedOutput}`,
      ].join('\n'),
    });
  }
});

eccouncilRouter.get('/search', async (req, res) => {
  const query = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
  const data = await getEcCouncilData();
  if (!query) {
    res.json({
      chunks: [],
      methodologies: data.methodologies,
      scripts: data.scripts,
      commands: data.commands,
      previousTasks: data.tasks,
      hasDirectMatch: false,
    });
    return;
  }

  const results = searchEcCouncilKnowledgeBase({
    query,
    chunks: data.chunks,
    methodologies: data.methodologies,
    scripts: data.scripts,
    commands: data.commands,
    tasks: data.tasks,
  });

  res.json(results);
});

eccouncilRouter.post('/tasks/analyze', upload.single('attachment'), async (req, res) => {
  const taskDescription =
    typeof req.body?.taskDescription === 'string' ? req.body.taskDescription.trim() : '';
  const targetDescription =
    typeof req.body?.targetDescription === 'string' ? req.body.targetDescription.trim() : '';
  const rawMode = typeof req.body?.mode === 'string' ? req.body.mode : 'complete_procedure';
  const mode: EcCouncilWorkingMode = VALID_MODES.has(rawMode as EcCouncilWorkingMode)
    ? (rawMode as EcCouncilWorkingMode)
    : 'complete_procedure';

  if (!taskDescription) {
    res.status(400).json({ error: 'Describe the practical task or question first.' });
    return;
  }

  let attachedFilename: string | undefined;
  let attachedText: string | undefined;

  if (req.file) {
    const parsed = await parseUploadedResource({
      filename: req.file.originalname,
      mimeType: req.file.mimetype,
      buffer: req.file.buffer,
    });
    attachedFilename = parsed.filename;
    attachedText = parsed.success
      ? parsed.rawText
      : `Attachment extraction failed (${parsed.error || 'unreadable file'})`;
  }

  const [ecData, mainData] = await Promise.all([
    getEcCouncilData(),
    getWorkspaceData(),
  ]);

  const analysis = await analyzePracticalTask({
    taskDescription,
    targetDescription,
    mode,
    attachedFilename,
    attachedText,
    model: mainData.settings.selectedModel,
    storeData: ecData,
    idToken: extractBearerIdToken(req.headers.authorization),
  });

  const now = new Date().toISOString();
  const title =
    taskDescription.split('\n')[0].slice(0, 80) || 'Practical Lab Task';

  const taskRecord: PracticalTaskRecord = {
    id: `task-${crypto.randomUUID().slice(0, 8)}`,
    title,
    taskDescription,
    targetDescription,
    mode,
    attachedFilename,
    attachedText,
    analysis,
    guidedStepIndex: 0,
    submittedResults: [],
    status: 'in_progress',
    createdAt: now,
    updatedAt: now,
  };

  await savePracticalTask(taskRecord);
  res.status(201).json({ task: taskRecord });
});

eccouncilRouter.patch('/tasks/:id/mode', async (req, res) => {
  const rawMode = (req.body as { mode?: unknown })?.mode;
  if (typeof rawMode !== 'string' || !VALID_MODES.has(rawMode as EcCouncilWorkingMode)) {
    res.status(400).json({ error: 'Invalid working mode.' });
    return;
  }
  const updated = await updatePracticalTask(req.params.id, (task) => ({
    ...task,
    mode: rawMode as EcCouncilWorkingMode,
    updatedAt: new Date().toISOString(),
  }));
  if (!updated) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  res.json({ task: updated });
});

eccouncilRouter.post(
  '/tasks/:id/submit-result',
  upload.single('attachment'),
  async (req, res) => {
    const [ecData, mainData] = await Promise.all([
      getEcCouncilData(),
      getWorkspaceData(),
    ]);
    const existingTask = ecData.tasks.find((t) => t.id === req.params.id);
    if (!existingTask) {
      res.status(404).json({ error: 'Practical task not found.' });
      return;
    }

    let rawOutput =
      typeof req.body?.rawOutput === 'string' ? req.body.rawOutput.trim() : '';
    let attachmentFilename: string | undefined;
    const requestedType =
      typeof req.body?.outputType === 'string' ? req.body.outputType : 'terminal_output';

    if (req.file) {
      const parsed = await parseUploadedResource({
        filename: req.file.originalname,
        mimeType: req.file.mimetype,
        buffer: req.file.buffer,
      });
      attachmentFilename = parsed.filename;
      if (parsed.success && parsed.rawText) {
        rawOutput = rawOutput
          ? `${rawOutput}\n\n[Extracted from ${parsed.filename}]\n${parsed.rawText}`
          : parsed.rawText;
      } else if (!rawOutput) {
        res.status(400).json({
          error:
            parsed.error ||
            'Could not extract text from uploaded screenshot/attachment.',
        });
        return;
      }
    }

    if (!rawOutput) {
      res.status(400).json({
        error: 'Provide terminal output, error message, or screenshot attachment.',
      });
      return;
    }

    const validTypes = new Set<SubmittedLabResult['outputType']>([
      'terminal_output',
      'error_message',
      'screenshot_ocr',
      'note',
    ]);
    const outputType: SubmittedLabResult['outputType'] = validTypes.has(
      requestedType as SubmittedLabResult['outputType'],
    )
      ? (requestedType as SubmittedLabResult['outputType'])
      : req.file
        ? 'screenshot_ocr'
        : 'terminal_output';

    const resultAnalysis = await analyzeSubmittedResult({
      task: existingTask,
      rawOutput,
      outputType,
      attachmentFilename,
      model: mainData.settings.selectedModel,
      storeData: ecData,
    });

    const updated = await updatePracticalTask(existingTask.id, (task) => {
      const shouldAdvanceStep =
        task.mode === 'guided_lab' &&
        resultAnalysis.objectiveAchieved &&
        task.guidedStepIndex + 1 < task.analysis.steps.length;

      return {
        ...task,
        guidedStepIndex: shouldAdvanceStep
          ? task.guidedStepIndex + 1
          : task.guidedStepIndex,
        submittedResults: [...task.submittedResults, resultAnalysis],
        updatedAt: new Date().toISOString(),
      };
    });

    res.json({ task: updated, result: resultAnalysis });
  },
);

eccouncilRouter.post('/tasks/:id/complete', async (req, res) => {
  const ecData = await getEcCouncilData();
  const existingTask = ecData.tasks.find((t) => t.id === req.params.id);
  if (!existingTask) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }

  const body = req.body as { finalOutcome?: unknown; lessonsLearned?: unknown };
  const finalOutcome =
    typeof body?.finalOutcome === 'string' && body.finalOutcome.trim()
      ? body.finalOutcome.trim()
      : 'Completed with verified lab evidence';
  const lessonsLearned =
    typeof body?.lessonsLearned === 'string' ? body.lessonsLearned.trim() : undefined;

  const updated = await updatePracticalTask(existingTask.id, (task) => ({
    ...task,
    status: 'completed',
    finalOutcome,
    updatedAt: new Date().toISOString(),
  }));

  const note = buildStructuredNote({
    task: updated || existingTask,
    lessonsLearned,
  });
  await saveEcCouncilNote(note);

  res.json({ task: updated, note });
});

eccouncilRouter.delete('/tasks/:id', async (req, res) => {
  const deleted = await deletePracticalTask(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  res.json({ deleted: true });
});
