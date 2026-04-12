#!/usr/bin/env node

const fs = require('fs');
const { execSync } = require('child_process');

const IGNORE_FILE_PATTERNS = [
  /^node_modules\//,
  /^dist\//,
  /^build\//,
  /^coverage\//,
  /^playwright-report\//,
  /^test-results\//,
  /^\.mastra\//,
  /^prisma\/migrations\//,
];

const SAFE_FILE_PATTERNS = [/\.example$/i, /README\.md$/i];

const SECRET_PATTERNS = [
  { name: 'Google API key', regex: /AIza[0-9A-Za-z\-_]{35}/ },
  {
    name: 'OpenAI API key',
    regex: /sk-(?:proj|live|test)-[A-Za-z0-9_\-]{20,}/,
  },
  { name: 'Anthropic API key', regex: /sk-ant-[A-Za-z0-9_\-]{20,}/ },
  { name: 'Clerk secret key', regex: /sk_(?:live|test)_[A-Za-z0-9]{20,}/ },
  { name: 'Google OAuth client secret', regex: /GOCSPX-[A-Za-z0-9\-_]{10,}/ },
  {
    name: 'Database URL with inline credentials',
    regex: /postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@/i,
  },
];

const SAFE_LINE_HINTS = [
  'xxxx',
  'example',
  'changeme',
  'user:password@',
  'localhost',
  'postgres-app',
  '${var.',
  'your_',
  'placeholder',
  'dummy',
  'test_key',
];

function getTrackedFiles() {
  const output = execSync('git ls-files', { encoding: 'utf8' });
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((file) => !IGNORE_FILE_PATTERNS.some((p) => p.test(file)));
}

function lineLooksSafe(line) {
  const lower = line.toLowerCase();
  return SAFE_LINE_HINTS.some((hint) => lower.includes(hint));
}

function scanFile(filePath) {
  const findings = [];
  let content = '';

  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch {
    return findings;
  }

  if (content.includes('\u0000')) {
    return findings;
  }

  const safeFile = SAFE_FILE_PATTERNS.some((p) => p.test(filePath));
  const lines = content.split('\n');

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      return;
    }

    if (safeFile && lineLooksSafe(trimmed)) {
      return;
    }

    for (const pattern of SECRET_PATTERNS) {
      if (pattern.regex.test(trimmed) && !lineLooksSafe(trimmed)) {
        findings.push({
          filePath,
          line: index + 1,
          type: pattern.name,
          sample: trimmed.slice(0, 200),
        });
      }
    }
  });

  return findings;
}

function main() {
  const files = getTrackedFiles();
  const findings = files.flatMap((file) => scanFile(file));

  if (findings.length === 0) {
    console.log(
      'security-scan-secrets: no obvious secrets found in tracked files.',
    );
    return;
  }

  console.error('security-scan-secrets: possible secrets found.');
  findings.forEach((f) => {
    console.error(`- ${f.type} at ${f.filePath}:${f.line}`);
    console.error(`  ${f.sample}`);
  });

  process.exit(1);
}

main();
