import crypto from 'node:crypto';
import type {
  EcCouncilCommandRecord,
  EcCouncilMethodology,
  EcCouncilResource,
  EcCouncilScript,
  ExtractedPageContent,
} from '../../src/types/eccouncil.ts';
import type { ParsedResourceResult } from './parser.ts';

const KNOWN_TOOLS = [
  'nmap',
  'masscan',
  'rustscan',
  'netdiscover',
  'arp-scan',
  'whois',
  'dig',
  'dnsenum',
  'fierce',
  'amass',
  'subfinder',
  'nikto',
  'gobuster',
  'ffuf',
  'feroxbuster',
  'dirb',
  'dirsearch',
  'wpscan',
  'sqlmap',
  'burpsuite',
  'curl',
  'wget',
  'hydra',
  'medusa',
  'john',
  'hashcat',
  'cewl',
  'crunch',
  'enum4linux',
  'enum4linux-ng',
  'smbclient',
  'smbmap',
  'rpcclient',
  'nbtscan',
  'ldapsearch',
  'kerbrute',
  'impacket',
  'psexec.py',
  'secretsdump.py',
  'GetNPUsers.py',
  'GetUserSPNs.py',
  'crackmapexec',
  'netexec',
  'bloodhound',
  'sharphound',
  'evil-winrm',
  'msfconsole',
  'msfvenom',
  'searchsploit',
  'linpeas',
  'winpeas',
  'pspy',
  'chisel',
  'ligolo',
  'socat',
  'nc',
  'ncat',
  'ssh',
  'tcpdump',
  'tshark',
  'wireshark',
  'responder',
  'mitm6',
  'python3',
  'powershell',
];

const WORKFLOW_CATEGORY_PATTERNS: Array<{ category: string; pattern: RegExp }> = [
  { category: 'Information Gathering', pattern: /\b(information gathering|osint|whois|passive recon)\b/i },
  { category: 'Reconnaissance', pattern: /\b(reconnaissance|footprinting|subdomain|shodan|dnsenum)\b/i },
  { category: 'Network Scanning', pattern: /\b(nmap|masscan|port scan|service detection|network scan|banner grabbing)\b/i },
  { category: 'Enumeration', pattern: /\b(enumeration|smbclient|enum4linux|rpcclient|snmp|ldapsearch|gobuster|ffuf|feroxbuster)\b/i },
  { category: 'Vulnerability Assessment', pattern: /\b(vulnerability assessment|nikto|nuclei|cve-|cvss|searchsploit|nessus)\b/i },
  { category: 'Web Application Testing', pattern: /\b(sqlmap|sqli|xss|ssrf|idor|csrf|burp|http|web application|cookie|jwt)\b/i },
  { category: 'Authentication Testing', pattern: /\b(authentication|session|mfa|oauth|jwt|login bypass|kerberos|as-rep)\b/i },
  { category: 'Password Security Assessment', pattern: /\b(hydra|john|hashcat|brute force|password spray|wordlist|ntlm hash)\b/i },
  { category: 'Exploitation', pattern: /\b(exploit|msfconsole|msfvenom|reverse shell|payload|rce|buffer overflow)\b/i },
  { category: 'Post-Exploitation', pattern: /\b(post-exploitation|pivoting|tunneling|chisel|ligolo|credential dump|secretsdump)\b/i },
  { category: 'Privilege Escalation', pattern: /\b(privilege escalation|privesc|suid|sudo -l|linpeas|winpeas|token impersonation|uac)\b/i },
  { category: 'Windows Security Testing', pattern: /\b(windows|powershell|registry|winrm|evil-winrm|lsass|sam|mimikatz)\b/i },
  { category: 'Linux Security Testing', pattern: /\b(linux|\/etc\/passwd|cron|systemd|capabilities|suid|bash)\b/i },
  { category: 'Active Directory Security Assessment', pattern: /\b(active directory|bloodhound|kerberoasting|asreproast|domain controller|gpo|dcsync)\b/i },
  { category: 'Network Security Assessment', pattern: /\b(arp|vlan|responder|mitm|tcpdump|wireshark|subnet)\b/i },
  { category: 'Reporting and Documentation', pattern: /\b(reporting|remediation|executive summary|finding|evidence)\b/i },
];

export function detectToolsInText(text: string): string[] {
  const lower = text.toLowerCase();
  const found: string[] = [];
  for (const tool of KNOWN_TOOLS) {
    const escaped = tool.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^a-z0-9_-])${escaped}([^a-z0-9_-]|$)`, 'i');
    if (regex.test(lower)) {
      found.push(tool);
    }
  }
  return Array.from(new Set(found));
}

export function detectCategoriesInText(text: string): string[] {
  const categories: string[] = [];
  for (const item of WORKFLOW_CATEGORY_PATTERNS) {
    if (item.pattern.test(text)) {
      categories.push(item.category);
    }
  }
  return categories;
}

function matchToolForCommand(cmd: string): string {
  const firstToken = cmd
    .trim()
    .replace(/^(sudo|proxychains|proxychains4)\s+/i, '')
    .split(/\s+/)[0]
    ?.replace(/^.*\//, '')
    .toLowerCase();

  for (const tool of KNOWN_TOOLS) {
    if (firstToken === tool.toLowerCase()) {
      return tool;
    }
  }
  return firstToken || 'shell';
}

export function extractCommandsFromPages(params: {
  resourceId: string;
  filename: string;
  pages: ExtractedPageContent[];
}): EcCouncilCommandRecord[] {
  const commands: EcCouncilCommandRecord[] = [];
  const seen = new Set<string>();
  const toolPrefixPattern = new RegExp(
    `^(?:sudo\\s+|proxychains4?\\s+)?(${KNOWN_TOOLS.map((t) =>
      t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    ).join('|')})(?:\\s+.+)?$`,
    'i',
  );

  for (const page of params.pages) {
    const lines = page.text.split('\n');
    let insideFence = false;

    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('```')) {
        insideFence = !insideFence;
        continue;
      }

      let candidate = '';
      if (/^[$#>]\s+\S/.test(trimmed)) {
        candidate = trimmed.replace(/^[$#>]\s+/, '').trim();
      } else if (toolPrefixPattern.test(trimmed)) {
        candidate = trimmed;
      } else if (insideFence && trimmed.length >= 4 && trimmed.length <= 240 && toolPrefixPattern.test(trimmed)) {
        candidate = trimmed;
      }

      if (!candidate || candidate.length > 260) {
        continue;
      }
      const key = `${page.pageNumber}:${candidate}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);

      const prevLine = i > 0 ? lines[i - 1].trim() : '';
      const description =
        prevLine && !prevLine.startsWith('```') && prevLine.length < 140
          ? prevLine.replace(/^#+\s*/, '')
          : `Documented command in ${page.sectionHeading}`;

      commands.push({
        id: `cmd-${crypto.randomUUID().slice(0, 8)}`,
        command: candidate,
        tool: matchToolForCommand(candidate),
        description,
        resourceId: params.resourceId,
        filename: params.filename,
        pageNumber: page.pageNumber,
        sectionHeading: page.sectionHeading,
      });
    }
  }

  return commands;
}

function extractBulletsByHeader(text: string, headerRegex: RegExp): string[] {
  const lines = text.split('\n');
  const results: string[] = [];
  let capturing = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (capturing && results.length > 0) {
        break;
      }
      continue;
    }
    if (headerRegex.test(line)) {
      capturing = true;
      const inline = line.replace(headerRegex, '').replace(/^[:\-\s]+/, '').trim();
      if (inline) {
        results.push(inline);
      }
      continue;
    }
    if (capturing) {
      if (/^(#{1,4}\s|[A-Z][A-Za-z\s]{2,32}:)/.test(line) && !/^[-*\d.]/.test(line)) {
        break;
      }
      results.push(line.replace(/^[-*\d.)]+\s*/, '').trim());
      if (results.length >= 8) {
        break;
      }
    }
  }
  return results.filter(Boolean);
}

export function extractMethodologiesFromResource(params: {
  resourceId: string;
  filename: string;
  pages: ExtractedPageContent[];
  commands: EcCouncilCommandRecord[];
  scriptsIncluded: string[];
}): EcCouncilMethodology[] {
  const methodologies: EcCouncilMethodology[] = [];

  for (const page of params.pages) {
    const lines = page.text.split('\n');
    const stepLines = lines
      .map((l) => l.trim())
      .filter((l) => /^(?:Step\s*\d+[:.)]?|\d+\.)\s+\S/i.test(l))
      .map((l) => l.replace(/^(?:Step\s*\d+[:.)]?|\d+\.)\s+/i, '').trim());

    const hasMethodologySignal =
      /methodology|procedure|workflow|enumeration|walkthrough|privilege escalation|exploitation|phase\s+\d|objective/i.test(
        page.text,
      ) || stepLines.length >= 2;

    if (!hasMethodologySignal) {
      continue;
    }

    const pageTools = detectToolsInText(page.text);
    const pageCategories = detectCategoriesInText(page.text);
    const pageCmds = params.commands
      .filter((c) => c.pageNumber === page.pageNumber)
      .map((c) => c.command);

    const objectives = extractBulletsByHeader(page.text, /^(Objective|Goal|Purpose)\b/i);
    const prerequisites = extractBulletsByHeader(
      page.text,
      /^(Prerequisites|Requirements|Before You Begin)\b/i,
    );
    const expectedObs = extractBulletsByHeader(
      page.text,
      /^(Expected Output|Expected Observations?|Verification|Interpretation)\b/i,
    );
    const troubleshooting = extractBulletsByHeader(
      page.text,
      /^(Troubleshooting|Common Mistakes?|Errors?|If It Fails)\b/i,
    );
    const nextSteps = extractBulletsByHeader(page.text, /^(Next Steps?|Follow-up)\b/i);

    const name =
      page.sectionHeading && !/^Page \d+$/i.test(page.sectionHeading)
        ? page.sectionHeading
        : `${pageCategories[0] || 'Penetration Testing'} Procedure (${params.filename} p.${page.pageNumber})`;

    methodologies.push({
      id: `meth-${crypto.randomUUID().slice(0, 8)}`,
      name,
      category: pageCategories[0] || 'General Penetration Testing',
      purpose:
        objectives[0] ||
        `Documented procedure extracted from ${params.filename} (Page ${page.pageNumber}).`,
      applicableSituation:
        pageCategories.length > 0
          ? `Applicable during ${pageCategories.join(', ')} tasks.`
          : `Applicable to tasks referencing ${pageTools.join(', ') || params.filename}.`,
      objective:
        objectives[0] ||
        stepLines[0] ||
        `Execute documented workflow from ${page.sectionHeading}.`,
      prerequisites:
        prerequisites.length > 0
          ? prerequisites
          : ['Authorized lab target scope and connectivity verified'],
      requiredTools: pageTools,
      requiredCommands: pageCmds.slice(0, 10),
      scriptsInvolved: params.scriptsIncluded,
      expectedObservations:
        expectedObs.length > 0
          ? expectedObs
          : ['Observe tool output and record service/host evidence before proceeding'],
      steps:
        stepLines.length > 0
          ? stepLines.slice(0, 12)
          : pageCmds.length > 0
            ? pageCmds.slice(0, 8).map((c) => `Run documented command: ${c}`)
            : [page.text.slice(0, 260)],
      expectedOutput:
        expectedObs[0] || 'Structured command or tool output confirming target state.',
      interpretation:
        expectedObs[1] ||
        'Confirm whether discovered ports, credentials, or paths match the stated objective.',
      commonMistakes:
        troubleshooting.length > 0
          ? troubleshooting
          : ['Skipping target validation or running unverified flags against out-of-scope hosts.'],
      troubleshooting:
        troubleshooting.length > 0
          ? troubleshooting
          : ['Inspect raw stderr/exit codes and re-verify target reachability and permissions.'],
      nextSteps:
        nextSteps.length > 0
          ? nextSteps
          : ['Document verified evidence and proceed to the next workflow phase.'],
      sourceResourceId: params.resourceId,
      sourceFilename: params.filename,
      pageReference: `Page ${page.pageNumber} (${page.sectionHeading})`,
      createdAt: new Date().toISOString(),
    });
  }

  // Merge/limit runaway per-page noise if a huge PDF generates many sections, keeping up to 25 distinct methodologies per file
  return methodologies.slice(0, 25);
}

export function extractScriptIntelligence(params: {
  resourceId: string;
  filename: string;
  language: string;
  content: string;
  pages: ExtractedPageContent[];
}): EcCouncilScript {
  const lines = params.content.split('\n');

  // Purpose from top comments/docstring
  const commentLines: string[] = [];
  for (const raw of lines.slice(0, 25)) {
    const line = raw.trim();
    if (line.startsWith('#!') || !line) {
      continue;
    }
    if (/^(#|\/\/|"""|'''|\/\*\*?)/.test(line)) {
      const cleaned = line.replace(/^(#|\/\/|"""|'''|\/\*+|\*+\/?)/g, '').trim();
      if (cleaned) {
        commentLines.push(cleaned);
      }
    } else if (commentLines.length > 0) {
      break;
    }
  }

  // Dependencies
  const deps = new Set<string>();
  for (const line of lines) {
    const pyImport = line.match(/^\s*(?:import|from)\s+([a-zA-Z0-9_]+)/);
    if (pyImport) {
      deps.add(pyImport[1]);
    }
    const jsImport = line.match(/require\(['"]([^'"]+)['"]\)|from\s+['"]([^'"]+)['"]/);
    if (jsImport) {
      deps.add(jsImport[1] || jsImport[2]);
    }
  }
  for (const tool of detectToolsInText(params.content)) {
    deps.add(tool);
  }

  // Input parameters
  const inputParams = new Set<string>();
  for (const line of lines) {
    const argParse = line.match(/add_argument\(\s*['"]([^'"]+)['"]/);
    if (argParse) {
      inputParams.add(argParse[1]);
    }
    const psParam = line.match(/\[Parameter[^\]]*\]\s*\$?([a-zA-Z0-9_]+)|param\s*\(([^)]+)\)/i);
    if (psParam) {
      inputParams.add(psParam[1] || psParam[2]);
    }
    const bashArg = line.match(/\$([1-9]|@[a-zA-Z0-9_]+)|getopts\s+["']([^"']+)["']/);
    if (bashArg) {
      inputParams.add(bashArg[2] ? `flags: -${bashArg[2]}` : `$${bashArg[1]}`);
    }
    if (/sys\.argv\[(\d+)\]/.test(line)) {
      const m = line.match(/([a-zA-Z0-9_]+)\s*=\s*sys\.argv\[(\d+)\]/);
      inputParams.add(m ? `${m[1]} (argv[${m[2]}])` : 'CLI positional arguments (sys.argv)');
    }
  }

  // Important functions
  const functions = new Set<string>();
  for (const line of lines) {
    const pyDef = line.match(/^\s*(?:async\s+)?def\s+([a-zA-Z0-9_]+)\s*\(([^)]*)\)/);
    if (pyDef) {
      functions.add(`${pyDef[1]}(${pyDef[2]})`);
    }
    const jsFn = line.match(/^\s*(?:export\s+)?(?:async\s+)?function\s+([a-zA-Z0-9_]+)\s*\(([^)]*)\)/);
    if (jsFn) {
      functions.add(`${jsFn[1]}(${jsFn[2]})`);
    }
    const bashFn = line.match(/^\s*(?:function\s+)?([a-zA-Z0-9_]+)\s*\(\)\s*\{/);
    if (bashFn) {
      functions.add(`${bashFn[1]}()`);
    }
  }

  // Network interactions
  const networkInteractions = new Set<string>();
  if (/socket\.|connect\(|bind\(|listen\(/i.test(params.content)) {
    networkInteractions.add('Direct TCP/UDP socket connections');
  }
  if (/requests\.|urllib|http\.client|fetch\(|Invoke-WebRequest|curl\s|wget\s/i.test(params.content)) {
    networkInteractions.add('HTTP/HTTPS client requests');
  }
  if (/paramiko|ssh\s|scp\s|smb|ldap|winrm|impacket/i.test(params.content)) {
    networkInteractions.add('Remote protocol authentication / service interaction');
  }

  // Permissions & Risks
  const risks: string[] = [];
  let requiredPermissions = 'Standard unprivileged lab user';
  if (/\bsudo\b|raw_socket|SOCK_RAW|Administrator|RunAs|chmod\s+\+s|\/etc\/shadow/i.test(params.content)) {
    requiredPermissions = 'Elevated / root or Administrator privileges may be required';
    risks.push('Contains privileged operations or raw socket access');
  }
  if (/rm\s+-rf|Delete|Remove-Item|DROP\s+TABLE|unlink\(/i.test(params.content)) {
    risks.push('Contains destructive file or data deletion primitives');
  }
  if (/subprocess|os\.system|eval\(|exec\(|Invoke-Expression|iex\b/i.test(params.content)) {
    risks.push('Invokes dynamic command or subprocess execution');
  }
  if (networkInteractions.size > 0) {
    risks.push('Generates active network traffic to specified target endpoints');
  }
  if (risks.length === 0) {
    risks.push('Review target parameters and environment scope before manual execution');
  }

  const purpose =
    commentLines[0] ||
    `Uploaded ${params.language} script (${params.filename}) for penetration-testing lab tasks.`;

  const potentialErrors: string[] = [];
  if (deps.size > 0) {
    potentialErrors.push(`Missing runtime dependencies or modules (${Array.from(deps).slice(0, 5).join(', ')})`);
  }
  if (networkInteractions.size > 0) {
    potentialErrors.push('Connection timeout, target unreachable, firewall filtering, or authentication failure');
  }
  if (inputParams.size > 0) {
    potentialErrors.push('Missing or malformed CLI arguments / target placeholders');
  }

  const categories = detectCategoriesInText(params.content);

  return {
    id: `script-${crypto.randomUUID().slice(0, 8)}`,
    filename: params.filename,
    language: params.language,
    purpose,
    whatItDoes:
      commentLines.slice(0, 3).join(' ') ||
      `Implements ${functions.size > 0 ? Array.from(functions).slice(0, 4).join(', ') : 'automated routine'} in ${params.language} (${lines.length} lines).`,
    dependencies: Array.from(deps).slice(0, 15),
    requiredPermissions,
    inputParameters:
      inputParams.size > 0
        ? Array.from(inputParams)
        : ['Inspect script source for hardcoded or environment configuration variables'],
    expectedOutput:
      /print\(|console\.log|Write-Host|echo\s/i.test(params.content)
        ? 'Prints structured findings, status lines, or target responses to stdout.'
        : 'Produces execution exit status or output file as coded.',
    importantFunctions: Array.from(functions).slice(0, 15),
    networkInteractions:
      networkInteractions.size > 0
        ? Array.from(networkInteractions)
        : ['No direct network API calls detected in static scan'],
    potentialErrors,
    limitations: [
      'Requires explicit human review and target parameter verification before execution.',
      'Designed strictly for authorized lab targets; does not auto-execute.',
    ],
    potentialImpact:
      networkInteractions.size > 0
        ? 'Active target probing or service interaction on the specified lab host.'
        : 'Local file inspection or data processing within the operator environment.',
    potentialRisks: risks,
    labContext:
      categories.length > 0
        ? categories.join(', ')
        : 'Authorized CPPTA Lab Practice',
    sourceResourceId: params.resourceId,
    sourceFilename: params.filename,
    pageReference: `Lines 1-${lines.length}`,
    originalContent: params.content,
    requiresApproval: true,
    createdAt: new Date().toISOString(),
  };
}

export function buildResourceRecord(params: {
  resourceId: string;
  parsed: ParsedResourceResult;
  sizeBytes: number;
  mimeType: string;
  description?: string;
}): {
  resource: EcCouncilResource;
  methodologies: EcCouncilMethodology[];
  scripts: EcCouncilScript[];
  commands: EcCouncilCommandRecord[];
} {
  const now = new Date().toISOString();

  if (!params.parsed.success) {
    const failedResource: EcCouncilResource = {
      id: params.resourceId,
      filename: params.parsed.filename,
      fileType: params.parsed.fileType,
      mimeType: params.mimeType,
      sizeBytes: params.sizeBytes,
      description: params.description || 'Resource processing failed.',
      topics: [],
      categories: [],
      toolsCovered: [],
      scriptsIncluded: [],
      commandsIncluded: [],
      methodologiesCovered: [],
      prerequisites: [],
      labEnvironmentNotes: [],
      pagesAndSections: [],
      pages: [],
      processingStatus: 'failed',
      indexingStatus: 'failed',
      processingError: params.parsed.error || 'Extraction failed.',
      uploadedAt: now,
    };
    return {
      resource: failedResource,
      methodologies: [],
      scripts: [],
      commands: [],
    };
  }

  const tools = detectToolsInText(params.parsed.rawText);
  const categories = detectCategoriesInText(params.parsed.rawText);
  const commands = extractCommandsFromPages({
    resourceId: params.resourceId,
    filename: params.parsed.filename,
    pages: params.parsed.pages,
  });

  const scripts: EcCouncilScript[] = [];
  if (params.parsed.isScript) {
    scripts.push(
      extractScriptIntelligence({
        resourceId: params.resourceId,
        filename: params.parsed.filename,
        language: params.parsed.language || params.parsed.fileType,
        content: params.parsed.rawText,
        pages: params.parsed.pages,
      }),
    );
  }

  const scriptsIncluded = scripts.map((s) => s.filename);
  const methodologies = extractMethodologiesFromResource({
    resourceId: params.resourceId,
    filename: params.parsed.filename,
    pages: params.parsed.pages,
    commands,
    scriptsIncluded,
  });

  const prerequisites = Array.from(
    new Set(methodologies.flatMap((m) => m.prerequisites)),
  ).slice(0, 8);

  const labEnvMatches = params.parsed.rawText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /\b(subnet|vlan|target|lab\s+env|workstation|domain\s+controller|kali)\b/i.test(l))
    .slice(0, 5);

  const headings = Array.from(
    new Set(
      params.parsed.pages
        .map((p) => p.sectionHeading)
        .filter((h) => !/^Page \d+$/i.test(h)),
    ),
  );

  const resource: EcCouncilResource = {
    id: params.resourceId,
    filename: params.parsed.filename,
    fileType: params.parsed.fileType,
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
    description:
      params.description?.trim() ||
      `${params.parsed.fileType} (${params.parsed.pages.length} ${
        params.parsed.pages.length === 1 ? 'page/section' : 'pages/sections'
      })${tools.length > 0 ? ` covering ${tools.slice(0, 5).join(', ')}` : ''}.`,
    topics: headings.slice(0, 12),
    categories,
    toolsCovered: tools,
    scriptsIncluded,
    commandsIncluded: commands.map((c) => c.command).slice(0, 20),
    methodologiesCovered: methodologies.map((m) => m.name),
    prerequisites,
    labEnvironmentNotes: labEnvMatches,
    pagesAndSections: params.parsed.pages.map((p) => ({
      pageNumber: p.pageNumber,
      sectionHeading: p.sectionHeading,
    })),
    pages: params.parsed.pages,
    processingStatus: 'processed',
    indexingStatus: 'indexed',
    uploadedAt: now,
    processedAt: now,
  };

  return { resource, methodologies, scripts, commands };
}
