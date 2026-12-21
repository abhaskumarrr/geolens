interface RobotsRule {
  allow: boolean;
  pattern: string;
  line: number;
  raw: string;
}

interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
}

function uppercasePercentEncoding(value: string): string {
  return value.replace(/%[0-9a-fA-F]{2}/g, (match) => match.toUpperCase());
}

function encodePattern(pattern: string): string {
  let out = '';
  for (const ch of pattern) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && cp <= 0x7f) {
      out += ch;
    } else {
      out += encodeURIComponent(ch);
    }
  }
  return uppercasePercentEncoding(out);
}

function matchesPattern(pattern: string, path: string): boolean {
  const anchoredEnd = pattern.endsWith('$');
  const core = anchoredEnd ? pattern.slice(0, -1) : pattern;
  const parts = core.split('*');

  const first = parts[0] ?? '';
  if (!path.startsWith(first)) {
    return false;
  }
  let pos = first.length;

  if (parts.length === 1) {
    return anchoredEnd ? pos === path.length : true;
  }

  for (let i = 1; i < parts.length - 1; i += 1) {
    const part = parts[i] ?? '';
    if (part === '') {
      continue;
    }
    const found = path.indexOf(part, pos);
    if (found === -1) {
      return false;
    }
    pos = found + part.length;
  }

  const last = parts[parts.length - 1] ?? '';
  if (anchoredEnd) {
    return path.length - last.length >= pos && path.endsWith(last);
  }
  if (last === '') {
    return true;
  }
  return path.indexOf(last, pos) !== -1;
}

export function checkRobots(
  robotsText: string,
  botToken: string,
  path: string,
): { allowed: boolean; line: number | null; rule: string | null } {
  const withoutBom = robotsText.startsWith('\uFEFF') ? robotsText.slice(1) : robotsText;
  const lines = withoutBom.split(/\r\n|\r|\n/);

  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let seenRule = false;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? '';
    const hashIdx = rawLine.indexOf('#');
    const stripped = (hashIdx >= 0 ? rawLine.slice(0, hashIdx) : rawLine).trim();
    if (!stripped) {
      continue;
    }

    const colonIdx = stripped.indexOf(':');
    if (colonIdx === -1) {
      continue;
    }

    const field = stripped.slice(0, colonIdx).trim().toLowerCase();
    const value = stripped.slice(colonIdx + 1).trim();

    if (field === 'user-agent') {
      if (!current || seenRule) {
        current = { agents: [], rules: [] };
        groups.push(current);
        seenRule = false;
      }
      if (value) {
        current.agents.push(value.toLowerCase());
      }
    } else if (field === 'allow' || field === 'disallow') {
      if (!current) {
        continue;
      }
      seenRule = true;
      if (value === '') {
        continue;
      }
      current.rules.push({
        allow: field === 'allow',
        pattern: encodePattern(value),
        line: i + 1,
        raw: stripped,
      });
    }
  }

  const target = botToken.toLowerCase();
  const exactGroups = groups.filter((group) => group.agents.includes(target));
  const selected =
    exactGroups.length > 0 ? exactGroups : groups.filter((group) => group.agents.includes('*'));

  if (selected.length === 0) {
    return { allowed: true, line: null, rule: null };
  }

  const normalizedPath = uppercasePercentEncoding(path);
  let best: RobotsRule | null = null;
  for (const group of selected) {
    for (const rule of group.rules) {
      if (!matchesPattern(rule.pattern, normalizedPath)) {
        continue;
      }
      if (
        best === null ||
        rule.pattern.length > best.pattern.length ||
        (rule.pattern.length === best.pattern.length && rule.allow && !best.allow)
      ) {
        best = rule;
      }
    }
  }

  if (best === null) {
    return { allowed: true, line: null, rule: null };
  }
  return { allowed: best.allow, line: best.line, rule: best.raw };
}
