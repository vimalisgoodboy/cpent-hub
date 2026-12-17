export type EcCouncilWorkingMode =
  | 'learning'
  | 'guided_lab'
  | 'complete_procedure';

export type SourceClassification =
  | '[UPLOADED RESOURCE]'
  | '[SAVED METHODOLOGY]'
  | '[RESOURCE-BASED PROCEDURE]'
  | '[AI ANALYSIS]'
  | '[EXTERNAL KNOWLEDGE]'
  | '[UNVERIFIED]'
  | '[EC-COUNCIL RESOURCE]'
  | '[MY PREVIOUS METHODOLOGY]';

export type ProcessingStatus = 'processing' | 'processed' | 'failed';
export type IndexingStatus = 'pending' | 'indexed' | 'failed';

export interface ExtractedPageContent {
  pageNumber: number;
  sectionHeading: string;
  text: string;
}

export interface EcCouncilCommandRecord {
  id: string;
  command: string;
  tool: string;
  description: string;
  resourceId: string;
  filename: string;
  pageNumber: number;
  sectionHeading: string;
}

export interface EcCouncilResource {
  id: string;
  filename: string;
  fileType: string;
  mimeType: string;
  sizeBytes: number;
  description: string;
  topics: string[];
  categories: string[];
  toolsCovered: string[];
  scriptsIncluded: string[];
  commandsIncluded: string[];
  methodologiesCovered: string[];
  prerequisites: string[];
  labEnvironmentNotes: string[];
  pagesAndSections: Array<{
    pageNumber: number;
    sectionHeading: string;
  }>;
  pages: ExtractedPageContent[];
  processingStatus: ProcessingStatus;
  indexingStatus: IndexingStatus;
  processingError?: string;
  uploadedAt: string;
  processedAt?: string;
}

export interface EcCouncilRagChunk {
  id: string;
  resourceId: string;
  filename: string;
  pageNumber: number;
  sectionHeading: string;
  categories: string[];
  tools: string[];
  text: string;
}

export interface EcCouncilMethodology {
  id: string;
  name: string;
  category: string;
  purpose: string;
  applicableSituation: string;
  objective: string;
  prerequisites: string[];
  requiredTools: string[];
  requiredCommands: string[];
  scriptsInvolved: string[];
  expectedObservations: string[];
  steps: string[];
  expectedOutput: string;
  interpretation: string;
  commonMistakes: string[];
  troubleshooting: string[];
  nextSteps: string[];
  sourceResourceId: string;
  sourceFilename: string;
  pageReference: string;
  createdAt: string;
}

export interface EcCouncilScript {
  id: string;
  filename: string;
  language: string;
  purpose: string;
  whatItDoes: string;
  dependencies: string[];
  requiredPermissions: string;
  inputParameters: string[];
  expectedOutput: string;
  importantFunctions: string[];
  networkInteractions: string[];
  potentialErrors: string[];
  limitations: string[];
  potentialImpact: string;
  potentialRisks: string[];
  labContext: string;
  sourceResourceId: string;
  sourceFilename: string;
  pageReference: string;
  originalContent: string;
  requiresApproval: true;
  createdAt: string;
}

export interface PracticalStepItem {
  stepNumber: number;
  objective: string;
  toolOrCommand: string;
  whyNeeded: string;
  requiredParameters: string[];
  expectedOutput: string;
  interpretation: string;
  ifItFails: string;
  nextStep: string;
  classification: SourceClassification;
  sourceReference?: string;
}

export interface SubmittedLabResult {
  id: string;
  submittedAt: string;
  outputType: 'terminal_output' | 'error_message' | 'screenshot_ocr' | 'note';
  rawOutput: string;
  attachmentFilename?: string;
  analysisSummary: string;
  succeededItems: string[];
  failedItems: string[];
  whatOutputIndicates: string;
  objectiveAchieved: boolean;
  troubleshootingFix?: {
    identifiedError: string;
    possibleCauses: string[];
    recommendedFix: string;
    whyAppropriate: string;
    verificationProcedure: string;
    sourceReference?: string;
  };
  nextRecommendedStep: string;
  classifications: SourceClassification[];
}

export interface PracticalTaskAnalysis {
  taskUnderstanding: {
    mainObjective: string;
    targetOrEnvironment: string;
    availableInformation: string[];
    knownConstraints: string[];
    expectedOutcome: string;
    missingInformation: string[];
  };
  workflowStage: {
    stage: string;
    relationshipToMethodology: string;
  };
  resourceMatchSummary: {
    hasDirectMatch: boolean;
    noMatchNotice?: string;
    matchedResourceFiles: Array<{
      resourceId: string;
      filename: string;
      pageReference: string;
      sectionHeading: string;
      excerpt: string;
      score: number;
    }>;
    matchedMethodologies: Array<{
      id: string;
      name: string;
      sourceFilename: string;
      pageReference: string;
    }>;
    matchedScripts: Array<{
      id: string;
      filename: string;
      language: string;
      relevanceReason: string;
      sourceFilename: string;
      pageReference: string;
      requiredParameters: string[];
      howItFits: string;
      expectedOutput: string;
      nextAction: string;
    }>;
    matchedPreviousTasks: Array<{
      id: string;
      title: string;
      outcome: string;
      methodologySelected: string;
    }>;
    matchedMemories?: Array<{
      id: string;
      title: string;
      category: string;
      verificationLabel: string;
      sourceFilePath: string;
      excerpt: string;
      score: number;
    }>;
  };
  approach: {
    recommendedMethodologyName: string;
    whyRelevant: string;
    checkFirst: string[];
    prerequisites: string[];
    documentedTools: string[];
    reusableScriptFilename: string | null;
    classification: SourceClassification;
  };
  steps: PracticalStepItem[];
  verificationChecklist: string[];
  classificationsUsed: SourceClassification[];
  usedLiveNemotron: boolean;
  aiNotice?: string;
  rawAiNarrative?: string;
}

export interface PracticalTaskRecord {
  id: string;
  title: string;
  taskDescription: string;
  targetDescription: string;
  mode: EcCouncilWorkingMode;
  attachedFilename?: string;
  attachedText?: string;
  analysis: PracticalTaskAnalysis;
  guidedStepIndex: number;
  submittedResults: SubmittedLabResult[];
  status: 'in_progress' | 'completed';
  finalOutcome?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EcCouncilNote {
  id: string;
  taskId: string;
  title: string;
  taskObjective: string;
  environment: string;
  methodology: string;
  toolsUsed: string[];
  scriptsReferenced: string[];
  commandsUsed: string[];
  results: string[];
  errorsAndSolutions: string[];
  verification: string;
  sourceReferences: string[];
  lessonsLearned: string;
  markdownContent: string;
  createdAt: string;
}

export interface EcCouncilWorkspaceSnapshot {
  resources: EcCouncilResource[];
  methodologies: EcCouncilMethodology[];
  scripts: EcCouncilScript[];
  commands: EcCouncilCommandRecord[];
  tasks: PracticalTaskRecord[];
  notes: EcCouncilNote[];
  chunkCount: number;
  nvidiaConfigured: boolean;
  activeModel: string;
}
